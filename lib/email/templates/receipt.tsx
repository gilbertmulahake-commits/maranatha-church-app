import { EmailLayout } from './layout'

const COLORS = {
  navy: '#0f172a',
  slate600: '#475569',
  slate400: '#94a3b8',
  slate200: '#e2e8f0',
  slate50: '#f8fafc',
  emerald: '#059669',
}

export interface ReceiptPayload {
  to: string
  churchName: string
  churchCode: string
  amount: number
  transactionId: string
  paymentDate: string
}

function formatKes(amount: number) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0,
  }).format(amount)
}

function formatDate(iso: string) {
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(new Date(iso))
}

export function ReceiptEmail(payload: ReceiptPayload) {
  return (
    <EmailLayout
      title="Payment Receipt"
      preheader={`Received ${formatKes(payload.amount)} for ${payload.churchName}`}
    >
      <div style={{ textAlign: 'center', marginBottom: '32px' }}>
        <div
          style={{
            display: 'inline-block',
            width: '56px',
            height: '56px',
            borderRadius: '50%',
            backgroundColor: '#ecfdf5',
            lineHeight: '56px',
            fontSize: '28px',
            color: COLORS.emerald,
            marginBottom: '16px',
          }}
        >
          ✓
        </div>
        <h1
          style={{
            fontSize: '24px',
            fontWeight: 'bold',
            color: COLORS.navy,
            margin: '0 0 8px 0',
          }}
        >
          Payment Received
        </h1>
        <p style={{ fontSize: '14px', color: COLORS.slate600, margin: 0 }}>
          Thank you. Your contribution has been recorded.
        </p>
      </div>

      <div
        style={{
          backgroundColor: COLORS.slate50,
          border: `1px solid ${COLORS.slate200}`,
          borderRadius: '8px',
          padding: '20px',
          marginBottom: '24px',
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: '12px', color: COLORS.slate400, marginBottom: '4px' }}>
          Amount
        </div>
        <div
          style={{
            fontSize: '32px',
            fontWeight: 'bold',
            color: COLORS.navy,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {formatKes(payload.amount)}
        </div>
      </div>

      <table
        role="presentation"
        cellPadding={0}
        cellSpacing={0}
        border={0}
        width="100%"
        style={{ fontSize: '13px' }}
      >
        <tbody>
          <tr>
            <td style={{ padding: '8px 0', color: COLORS.slate400, width: '40%' }}>
              Church
            </td>
            <td style={{ padding: '8px 0', color: COLORS.navy, fontWeight: '500' }}>
              {payload.churchName} ({payload.churchCode})
            </td>
          </tr>
          <tr>
            <td style={{ padding: '8px 0', color: COLORS.slate400 }}>Receipt Code</td>
            <td
              style={{
                padding: '8px 0',
                color: COLORS.navy,
                fontFamily: 'ui-monospace, "SF Mono", Monaco, monospace',
                fontWeight: '500',
              }}
            >
              {payload.transactionId}
            </td>
          </tr>
          <tr>
            <td style={{ padding: '8px 0', color: COLORS.slate400 }}>Date</td>
            <td style={{ padding: '8px 0', color: COLORS.navy }}>
              {formatDate(payload.paymentDate)}
            </td>
          </tr>
        </tbody>
      </table>

      <div
        style={{
          marginTop: '32px',
          padding: '16px',
          backgroundColor: COLORS.slate50,
          borderLeft: `3px solid ${COLORS.emerald}`,
          fontSize: '12px',
          color: COLORS.slate600,
          lineHeight: '1.6',
        }}
      >
        This receipt confirms your contribution was received and allocated.
        You can view the full allocation breakdown in your dashboard.
      </div>
    </EmailLayout>
  )
}