import type { ReactNode } from 'react'

const COLORS = {
  navy: '#0f172a',
  slate600: '#475569',
  slate400: '#94a3b8',
  slate200: '#e2e8f0',
  slate50: '#f8fafc',
  white: '#ffffff',
}

export function EmailLayout({
  title,
  preheader,
  children,
}: {
  title: string
  preheader?: string
  children: ReactNode
}) {
  return (
    <html>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
      </head>
      <body
        style={{
          margin: 0,
          padding: 0,
          backgroundColor: COLORS.slate50,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        }}
      >
        {preheader && (
          <div
            style={{
              display: 'none',
              maxHeight: 0,
              overflow: 'hidden',
              opacity: 0,
            }}
          >
            {preheader}
          </div>
        )}
        <table
          role="presentation"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          width="100%"
          style={{ backgroundColor: COLORS.slate50, padding: '40px 20px' }}
        >
          <tr>
            <td align="center">
              <table
                role="presentation"
                cellPadding={0}
                cellSpacing={0}
                border={0}
                width="100%"
                style={{
                  maxWidth: '600px',
                  backgroundColor: COLORS.white,
                  borderRadius: '12px',
                  border: `1px solid ${COLORS.slate200}`,
                }}
              >
                <tr>
                  <td
                    style={{
                      padding: '24px 32px',
                      borderBottom: `1px solid ${COLORS.slate200}`,
                    }}
                  >
                    <div
                      style={{
                        fontSize: '18px',
                        fontWeight: 'bold',
                        color: COLORS.navy,
                        letterSpacing: '-0.01em',
                      }}
                    >
                      Maranatha Faith Assemblies
                    </div>
                    <div
                      style={{
                        fontSize: '12px',
                        color: COLORS.slate400,
                        marginTop: '4px',
                      }}
                    >
                      Kenya Collection System
                    </div>
                  </td>
                </tr>

                <tr>
                  <td style={{ padding: '32px' }}>{children}</td>
                </tr>

                <tr>
                  <td
                    style={{
                      padding: '24px 32px',
                      borderTop: `1px solid ${COLORS.slate200}`,
                      backgroundColor: COLORS.slate50,
                      borderRadius: '0 0 12px 12px',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '11px',
                        color: COLORS.slate400,
                        lineHeight: '1.6',
                      }}
                    >
                      This is a system-generated email. Please do not reply.
                      <br />
                      For support, contact the National HQ Finance Office.
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  )
}