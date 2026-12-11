export type ProviderName = 'KCB_Buni' | 'Equity_Jenga'

export interface InitiateStkPushInput {
  church_code: string
  amount: number
  phone_number: string
  account_reference: string
  description?: string
  // callback_url is intentionally not a parameter.
  // The adapter derives it from process.env.APP_URL at request time.
  // This prevents callback redirection attacks via a compromised caller.
}

export interface InitiateStkPushResult {
  provider_request_id: string
  raw_response: unknown
}

export interface NormalizeCallbackResult {
  provider_receipt: string | null
  provider_result_code: string | null
  transaction_id: string | null
  amount: number | null
  church_code: string | null
  is_settled: boolean
  is_failed: boolean
}

export interface QueryStatusResult {
  state: 'paid' | 'pending' | 'failed' | 'unknown'
  provider_receipt: string | null
  raw_response: unknown
}

export interface ProviderAdapter {
  name: ProviderName
  /**
   * Verifies the provider's request signature over the raw request body.
   *
   * MUST receive the raw body string, not the parsed JSON — signatures are
   * computed over the exact byte stream the provider sent. JSON.parse/stringify
   * round-tripping changes byte layout and would fail verification.
   *
   * KCB Buni: HMAC-based signature (implementation in 19c.2).
   * Equity Jenga: RSA signature (JENGA_PUBLIC_KEY_PEM to verify).
   */
  verifySignature(rawBody: string, headers: Headers): boolean
  initiateStkPush(input: InitiateStkPushInput): Promise<InitiateStkPushResult>
  normalizeCallback(payload: unknown): NormalizeCallbackResult
  queryStatus(provider_request_id: string): Promise<QueryStatusResult>
}