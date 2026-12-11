import { Prisma } from '@prisma/client'
import type {
  Payment,
  PaymentMethod,
  PaymentType,
} from '@prisma/client'
import { formatMonthYear } from '@/lib/utils'

export interface WritePaymentInput {
  church_id: string
  transaction_id: string
  payment_type: PaymentType
  amount_paid: number | Prisma.Decimal
  payment_date: Date
  payment_method: PaymentMethod
  source: 'Webhook' | 'Manual' | 'Resolved'
  billing_year: number
  month_covered?: string
}

export interface WritePaymentAllocationInput {
  allocation_type: PaymentType
  billing_year: number
  billing_month: number | null
  amount: number | Prisma.Decimal
}

export type WritePaymentResult =
  | { status: 'created'; payment: Payment }
  | { status: 'duplicate' }

function isP2002(err: unknown): err is Prisma.PrismaClientKnownRequestError {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  )
}

function isTransactionIdConflict(err: Prisma.PrismaClientKnownRequestError): boolean {
  const target = err.meta?.target
  if (Array.isArray(target)) return target.includes('transaction_id')
  if (typeof target === 'string') return target.includes('transaction_id')
  return false
}

export async function writePaymentTx(
  tx: Prisma.TransactionClient,
  input: WritePaymentInput,
  allocations: WritePaymentAllocationInput[]
): Promise<WritePaymentResult> {
  const monthCovered = input.month_covered ?? formatMonthYear(input.payment_date)

  try {
    const payment = await tx.payment.create({
      data: {
        church_id: input.church_id,
        transaction_id: input.transaction_id,
        payment_type: input.payment_type,
        amount_paid: input.amount_paid,
        payment_date: input.payment_date,
        payment_method: input.payment_method,
        status: 'Paid',
        source: input.source,
        month_covered: monthCovered,
        billing_year: input.billing_year,
      },
    })

    if (allocations.length > 0) {
      await tx.paymentAllocation.createMany({
        data: allocations.map((a) => ({
          payment_id: payment.id,
          allocation_type: a.allocation_type,
          billing_year: a.billing_year,
          billing_month: a.billing_month,
          amount: a.amount,
        })),
      })
    }

    return { status: 'created', payment }
  } catch (err) {
    if (isP2002(err) && isTransactionIdConflict(err)) {
      try {
        const existing = await tx.payment.findUnique({
          where: { transaction_id: input.transaction_id },
          select: { amount_paid: true, church_id: true },
        })
        if (
          existing &&
          (!existing.amount_paid.equals(input.amount_paid) ||
            existing.church_id !== input.church_id)
        ) {
          console.error('PAYMENT_DUPLICATE_CONFLICT', {
            transaction_id: input.transaction_id,
            incoming_amount: String(input.amount_paid),
            existing_amount: String(existing.amount_paid),
            incoming_church_id: input.church_id,
            existing_church_id: existing.church_id,
          })
        }
      } catch (lookupErr) {
        console.error('PAYMENT_DUPLICATE_CONFLICT_LOOKUP_FAILED', lookupErr)
      }
      return { status: 'duplicate' }
    }
    throw err
  }
}