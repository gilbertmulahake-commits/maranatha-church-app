import { EmailLayout } from './layout'

const COLORS = {
  navy: '#0f172a',
  slate600: '#475569',
  slate400: '#94a3b8',
  slate200: '#e2e8f0',
  slate50: '#f8fafc',
  emerald: '#059669',
  amber: '#d97706',
}

export interface StatementPayload {
  to: string
  churchName: string
  churchCode: string
  period: string
  totalCollected: number
  outstandingAnnual: number
  outstandingMonthly: number
  netOutstanding: number
  totalWrittenOff: number
  annualStatus: string
  monthlyStatus: string
  pdfBase64?: string
}

function formatKes(amount: number) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0,
  }).format(amount)
}

function StatusBadge({ status }: { status: string }) {
  const colorMap: Record<string, { bg: string; fg: string }> = {
    Paid: { bg: '#ecfdf5', fg: COLORS.emerald },
    Partial: { bg: '#fef3c7', fg: COLORS.amber },
    Overdue: { bg: '#fee2e2', fg: '#dc2626' },
    'N/A': { bg: COLORS.slate50, fg: COLORS.slate400 },
  }
  const colors = colorMap[status] || colorMap['N/A']
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '4px 10px',
        borderRadius: '9999px',
        fontSize: '11px',
        fontWeight: '600',
        backgroundColor: colors.bg,
        color: colors.fg,
      }}
    >
      {status}
    </span>
  )
}

export function StatementEmail(payload: StatementPayload) {
  return (
    <EmailLayout
      title={`Monthly Statement — ${payload.period}`}
      preheader={`${payload.period} statement for ${payload.churchName}. PDF attached.`}
    >
      <h1
        style={{
          fontSize: '22px',
          fontWeight: 'bold',
          color: COLORS.navy,
          margin: '0 0 4px 0',
        }}
      >
        Monthly Statement
      </h1>
      <p style={{ fontSize: '14px', color: COLORS.slate600, margin: '0 0 24px 0' }}>
        {payload.period} — {payload.churchName} ({payload.churchCode})
      </p>

      <p
        style={{
          fontSize: '14px',
          color: COLORS.slate600,
          lineHeight: '1.6',
          margin: '0 0 24px 0',
        }}
      >
        Your detailed statement is attached to this email as a PDF. Below is a
        summary of your account.
      </p>

      <table
        role="presentation"
        cellPadding={0}
        cellSpacing={0}
        border={0}
        width="100%"
        style={{ marginBottom: '24px' }}
      >
        <tbody>
          <tr>
            <td
              style={{
                padding: '16px',
                backgroundColor: COLORS.slate50,
                border: `1px solid ${COLORS.slate200}`,
                borderRadius: '8px',
                textAlign: 'center',
                width: '50%',
              }}
            >
              <div style={{ fontSize: '11px', color: COLORS.slate400, marginBottom: '4px' }}>
                Collected
              </div>
              <div
                style={{
                  fontSize: '18px',
                  fontWeight: 'bold',
                  color: COLORS.navy,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatKes(payload.totalCollected)}
              </div>
            </td>
            <td style={{ width: '8px' }} />
            <td
              style={{
                padding: '16px',
                backgroundColor: COLORS.slate50,
                border: `1px solid ${COLORS.slate200}`,
                borderRadius: '8px',
                textAlign: 'center',
                width: '50%',
              }}
            >
              <div style={{ fontSize: '11px', color: COLORS.slate400, marginBottom: '4px' }}>
                Outstanding
              </div>
              <div
                style={{
                  fontSize: '18px',
                  fontWeight: 'bold',
                  color: COLORS.navy,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatKes(payload.netOutstanding)}
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <table
        role="presentation"
        cellPadding={0}
        cellSpacing={0}
        border={0}
        width="100%"
        style={{ fontSize: '13px', marginBottom: '24px' }}
      >
        <tbody>
          <tr>
            <td style={{ padding: '8px 0', color: COLORS.slate400, width: '40%' }}>
              Annual Bucket
            </td>
            <td style={{ padding: '8px 0', color: COLORS.navy }}>
              <StatusBadge status={payload.annualStatus} />
              <span
                style={{
                  marginLeft: '8px',
                  color: COLORS.slate600,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatKes(payload.outstandingAnnual)} owed
              </span>
            </td>
          </tr>
          <tr>
            <td style={{ padding: '8px 0', color: COLORS.slate400 }}>Monthly Bucket</td>
            <td style={{ padding: '8px 0', color: COLORS.navy }}>
              <StatusBadge status={payload.monthlyStatus} />
              <span
                style={{
                  marginLeft: '8px',
                  color: COLORS.slate600,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatKes(payload.outstandingMonthly)} owed
              </span>
            </td>
          </tr>
          {payload.totalWrittenOff > 0 && (
            <tr>
              <td style={{ padding: '8px 0', color: COLORS.slate400 }}>
                Less Written Off
              </td>
              <td
                style={{
                  padding: '8px 0',
                  color: COLORS.slate600,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatKes(payload.totalWrittenOff)}
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <div
        style={{
          padding: '16px',
          backgroundColor: COLORS.slate50,
          borderLeft: `3px solid ${COLORS.navy}`,
          fontSize: '12px',
          color: COLORS.slate600,
          lineHeight: '1.6',
        }}
      >
        Please review the attached PDF for the full ledger, allocation breakdown,
        and historical trends. Contact the National HQ Finance Office if you
        notice any discrepancy.
      </div>
    </EmailLayout>
  )
}