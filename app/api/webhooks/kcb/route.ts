import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import { computeExpectedPeriods, calculateAllocations } from '@/lib/utils/allocation'
import { logAudit } from '@/lib/actions/audit-actions'
import { suggestMatches } from '@/lib/utils/matching'
import { writePaymentTx } from '@/lib/payments/ledger-writer'
import { PRISMA_TRANSACTION_TIMEOUT } from '@/lib/constants'
import { queueReceiptNotifications } from '@/lib/actions/notification-actions'

const kcbWebhookSchema = z.object({
  TransID: z.string(),
  TransAmount: z.coerce.number(),
  BillRefNumber: z.string(),
  MSISDN: z.string(),
  TransTime: z.string(),
  FirstName: z.string().optional(),
  payment_type: z.enum(['Monthly', 'Annual', 'Auto']).default('Auto'),
  billing_year: z.coerce.number().optional(),
})

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const validatedData = kcbWebhookSchema.safeParse(body)

    if (!validatedData.success) {
      return NextResponse.json(
        { error: 'Invalid webhook payload', details: validatedData.error.issues },
        { status: 400 }
      )
    }

    const { TransID, TransAmount, BillRefNumber, MSISDN, TransTime, payment_type, billing_year } =
      validatedData.data

    const church = await prisma.church.findFirst({
      where: {
        church_code: BillRefNumber,
        deleted_at: null,
      },
      include: {
        payments: {
          include: { allocations: true },
        },
      },
    })

    if (!church) {
      const existingPayment = await prisma.payment.findUnique({
        where: { transaction_id: TransID },
        select: { id: true },
      })
      if (existingPayment) {
        return NextResponse.json(
          { message: 'Transaction already received (Idempotent)' },
          { status: 200 }
        )
      }

      const suggestions = await suggestMatches(BillRefNumber, 3)
      const topSuggestion = suggestions[0]

      let unmatched
      try {
        unmatched = await prisma.unmatchedPayment.create({
          data: {
            bank_reference: TransID,
            bank_name: 'KCB',
            raw_bill_ref: BillRefNumber,
            amount: TransAmount,
            payer_phone: MSISDN,
            raw_payload: body,
            status: 'Pending',
            suggested_church_id: topSuggestion?.church_id ?? null,
            confidence_score: topSuggestion?.confidence ?? null,
          },
        })
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          return NextResponse.json(
            { message: 'Transaction already received (Idempotent)' },
            { status: 200 }
          )
        }
        throw err
      }

      await logAudit({
        action: 'UNMATCHED_PAYMENT_CAPTURED',
        entity: 'UnmatchedPayment',
        entityId: unmatched.id,
        beforeData: null,
        afterData: {
          bank_reference: TransID,
          raw_bill_ref: BillRefNumber,
          amount: TransAmount,
          suggested_church_code: topSuggestion?.church_code ?? null,
          confidence_score: topSuggestion?.confidence ?? null,
        },
      })

      return NextResponse.json(
        {
          message: 'Payment captured as unmatched — pending manual reconciliation',
          unmatched_id: unmatched.id,
          suggested_church: topSuggestion?.church_code ?? null,
        },
        { status: 200 }
      )
    }

    const transDate = new Date(TransTime)

    const existingAllocations = church.payments.flatMap((p) =>
      p.allocations.map((a) => ({
        allocation_type: a.allocation_type,
        billing_year: a.billing_year,
        billing_month: a.billing_month,
        amount: Number(a.amount),
      }))
    )

    let allocations: ReturnType<typeof calculateAllocations>

    if (payment_type === 'Auto') {
      const { expectedAnnuals, expectedMonthlies } = computeExpectedPeriods(
        church.created_at,
        existingAllocations,
        transDate
      )
      allocations = calculateAllocations(TransAmount, expectedAnnuals, expectedMonthlies, transDate)
    } else {
      const targetYear = billing_year || transDate.getFullYear()
      const targetMonth = transDate.getMonth() + 1
      allocations = [
        {
          allocation_type: payment_type,
          billing_year: targetYear,
          billing_month: payment_type === 'Monthly' ? targetMonth : null,
          amount: TransAmount,
        },
      ]
    }

    const storedPaymentType = payment_type === 'Auto' ? 'Annual' : payment_type

    const result = await prisma.$transaction(
      async (tx) => {
        const writeResult = await writePaymentTx(
          tx,
          {
            church_id: church.id,
            transaction_id: TransID,
            payment_type: storedPaymentType,
            amount_paid: TransAmount,
            payment_date: transDate,
            payment_method: 'M_Pesa',
            source: 'Webhook',
            billing_year: billing_year || transDate.getFullYear(),
          },
          allocations.map((a) => ({
            allocation_type: a.allocation_type,
            billing_year: a.billing_year,
            billing_month: a.billing_month,
            amount: a.amount,
          }))
        )

        // On successful write, queue SMS + EMAIL notifications inside the
        // same transaction so they are guaranteed to be persisted.
        if (writeResult.status === 'created') {
          await queueReceiptNotifications(tx, {
            church_id: church.id,
            church_name: church.church_name,
            church_code: church.church_code,
            amount: TransAmount,
            transaction_id: TransID,
            payment_date: transDate,
            sms_to: MSISDN,
          })
        }

        return writeResult
      },
      { timeout: PRISMA_TRANSACTION_TIMEOUT, maxWait: 10000 }
    )

    if (result.status === 'duplicate') {
      return NextResponse.json(
        { message: 'Transaction already received (Idempotent)' },
        { status: 200 }
      )
    }

    const newPayment = result.payment

    await logAudit({
      action: 'PAYMENT_RECEIVED',
      entity: 'Payment',
      entityId: newPayment.id,
      beforeData: null,
      afterData: {
        transaction_id: TransID,
        church_code: BillRefNumber,
        amount: TransAmount,
        payment_method: 'M_Pesa',
        payment_type: storedPaymentType,
        allocations: allocations.map((a) => ({
          allocation_type: a.allocation_type,
          amount: a.amount,
          billing_year: a.billing_year,
          billing_month: a.billing_month,
        })),
      },
    })

    return NextResponse.json(
      {
        message: 'Payment successfully reconciled',
        payment_id: newPayment.id,
        church_name: church.church_name,
        allocations_count: allocations.length,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Webhook processing error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}