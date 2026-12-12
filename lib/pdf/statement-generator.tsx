import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  renderToBuffer,
} from '@react-pdf/renderer'

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: 'Helvetica' },
  header: { fontSize: 18, marginBottom: 4, fontWeight: 'bold' },
  subheader: { fontSize: 10, color: '#666', marginBottom: 20 },
  section: { marginBottom: 12 },
  label: { fontSize: 8, color: '#666', marginBottom: 2 },
  value: { fontSize: 12, fontWeight: 'bold' },
  row: { flexDirection: 'row', marginBottom: 8 },
  col: { flex: 1 },
})

export interface StatementPdfInput {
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
}

function formatKes(amount: number) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0,
  }).format(amount)
}

/**
 * Generates a minimal statement PDF and returns it as a base64 string.
 * Used by the monthly statement cron (Phase B.2). The worker in Phase B.1
 * only sends emails with the pre-rendered HTML — it does not call this.
 */
export async function generateStatementPdf(
  input: StatementPdfInput
): Promise<string> {
  const doc = (
    <Document>
      <Page size="A4" style={styles.page}>
        <Text style={styles.header}>Maranatha Faith Assemblies</Text>
        <Text style={styles.subheader}>Monthly Statement — {input.period}</Text>

        <View style={styles.section}>
          <Text style={styles.label}>CHURCH</Text>
          <Text style={styles.value}>
            {input.churchName} ({input.churchCode})
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>SUMMARY</Text>
          <View style={styles.row}>
            <View style={styles.col}>
              <Text style={styles.label}>Collected</Text>
              <Text style={styles.value}>{formatKes(input.totalCollected)}</Text>
            </View>
            <View style={styles.col}>
              <Text style={styles.label}>Outstanding</Text>
              <Text style={styles.value}>{formatKes(input.netOutstanding)}</Text>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.label}>BUCKET STATUS</Text>
          <View style={styles.row}>
            <View style={styles.col}>
              <Text style={styles.label}>Annual ({input.annualStatus})</Text>
              <Text style={styles.value}>{formatKes(input.outstandingAnnual)}</Text>
            </View>
            <View style={styles.col}>
              <Text style={styles.label}>Monthly ({input.monthlyStatus})</Text>
              <Text style={styles.value}>{formatKes(input.outstandingMonthly)}</Text>
            </View>
          </View>
        </View>

        {input.totalWrittenOff > 0 && (
          <View style={styles.section}>
            <Text style={styles.label}>LESS WRITTEN OFF</Text>
            <Text style={styles.value}>{formatKes(input.totalWrittenOff)}</Text>
          </View>
        )}
      </Page>
    </Document>
  )

  const buffer = await renderToBuffer(doc)
  return buffer.toString('base64')
}