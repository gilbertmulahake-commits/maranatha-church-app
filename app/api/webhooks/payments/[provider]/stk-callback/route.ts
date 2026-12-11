import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { ProviderAdapter } from '@/lib/payments/providers/types'

const rawBodySchema = z.record(z.string(), z.unknown())

// Populated in Unit 19c.2 — kcb and equity adapters register here.
const PROVIDERS: Record<string, ProviderAdapter> = {}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params

  // Reject unknown providers before JSON parsing — an unconfigured route
  // must not consume parser time on attacker traffic.
  const adapter = PROVIDERS[provider]
  if (!adapter) {
    return NextResponse.json(
      { error: 'Unknown provider' },
      { status: 404 }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON' },
      { status: 400 }
    )
  }

  const parsed = rawBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Payload must be a JSON object' },
      { status: 400 }
    )
  }

  // Unit 19c.2 sequence (not implemented in 19c.1):
  //   1. adapter.verifySignature(rawBody, request.headers) — reject 401 on false
  //   2. adapter.normalizeCallback(parsed.data) — capture raw_callback on all paths
  //   3. Lookup PaymentIntent by (channel, provider_request_id)
  //   4. On is_settled: writePaymentTx in a $transaction, link matched_payment_id
  //   5. On is_failed: mark provider_result_code, no Payment write
  //   6. Return 200 on success/duplicate; 4xx only for signature/payload failures
  void adapter
  return NextResponse.json(
    { error: 'STK callback provider not implemented' },
    { status: 501 }
  )
}