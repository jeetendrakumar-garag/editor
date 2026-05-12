import * as XLSX from 'xlsx'
import { NextResponse } from 'next/server'
import { parseRfqSheet, parseCalSheet, parseCostSheet } from '../../../lib/parse-rfq-excel'

export async function POST(request: Request) {
  try {
    const formData = await request.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true })

    const sheetRows = (name: string): unknown[][] => {
      const ws = wb.Sheets[name]
      if (!ws) return []
      return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: null }) as unknown[][]
    }

    // Find RFQ sheet — try common names, fall back to first sheet
    const rfqSheetName =
      wb.SheetNames.find((n) => /^(rfq|1_setup|setup|quotation|proposal)$/i.test(n.trim())) ??
      wb.SheetNames[0] ??
      ''

    const calSheetName = wb.SheetNames.find((n) => /^(cal|calculation|tonnage)/i.test(n.trim())) ?? ''
    const costSheetName = wb.SheetNames.find((n) => /cost\s*sheet/i.test(n.trim())) ?? ''

    const rfqData = parseRfqSheet(sheetRows(rfqSheetName))
    const calData = parseCalSheet(calSheetName ? sheetRows(calSheetName) : [])
    const costData = parseCostSheet(costSheetName ? sheetRows(costSheetName) : [])

    const steelTonnageKg = calData.steelTonnageKg ?? rfqData.steelTonnageKg ?? 0

    return NextResponse.json({
      ...rfqData,
      steelTonnageKg,
      grandTotal: costData.grandTotal ?? 0,
      rfqFileName: file.name,
    })
  } catch (err) {
    console.error('parse-rfq error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to parse Excel file' },
      { status: 500 },
    )
  }
}
