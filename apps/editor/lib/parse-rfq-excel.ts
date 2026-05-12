import * as XLSX from 'xlsx'
import type { BuildingType, Project, RfqSection, RfqSnapshot } from '../types/project'

// ── Helpers ───────────────────────────────────────────────────────────────────

function str(v: unknown): string {
  if (v == null) return ''
  return String(v).trim()
}

function num(v: unknown): number {
  if (v == null) return 0
  const n = parseFloat(String(v))
  return isNaN(n) ? 0 : n
}

function findRow(rows: unknown[][], keyword: string): unknown[] | null {
  for (const row of rows) {
    if (row.some((c) => typeof c === 'string' && c.toLowerCase().includes(keyword.toLowerCase()))) {
      return row
    }
  }
  return null
}

function cellContaining(rows: unknown[][], keyword: string): string {
  for (const row of rows) {
    for (const cell of row) {
      if (typeof cell === 'string' && cell.toLowerCase().includes(keyword.toLowerCase())) {
        return str(cell)
      }
    }
  }
  return ''
}

function valueAfterLabel(rows: unknown[][], labelKeyword: string): string {
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) {
      const cell = row[i]
      if (typeof cell === 'string' && cell.toLowerCase().includes(labelKeyword.toLowerCase())) {
        // Return the next non-null cell in the same row
        for (let j = i + 1; j < row.length; j++) {
          if (row[j] != null && row[j] !== '') return str(row[j])
        }
      }
    }
  }
  return ''
}

// ── Parse the actual ISB RFQ sheet ────────────────────────────────────────────

function parseRfqSheet(rows: unknown[][]): Partial<Project> & { rfqSnapshot: RfqSnapshot } {
  const result: Partial<Project> = {}
  const sections: RfqSection[] = []

  // Project number — first row usually contains it
  for (const row of rows.slice(0, 5)) {
    for (const cell of row) {
      if (typeof cell === 'string' && cell.includes('ISB-')) {
        const match = cell.match(/ISB-[\w\-. ()]+/)
        if (match) result.projectNo = match[0].replace(/[():]/g, '').trim()
        break
      }
    }
    if (result.projectNo) break
  }

  // Date
  for (const row of rows.slice(0, 5)) {
    for (const cell of row) {
      if (typeof cell === 'string' && cell.includes('Date')) {
        const dateMatch = cell.match(/(\d{2}[-\/]\d{2}[-\/]\d{4})/)
        if (dateMatch?.[1]) {
          const parts = dateMatch[1].split(/[-\/]/)
          if (parts.length === 3) {
            result.rfqDate = `${parts[2]}-${parts[1]}-${parts[0]}`
          }
        }
      }
    }
  }

  // Client name — row after "To,"
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    if (row.some((c) => typeof c === 'string' && c.trim() === 'To,')) {
      const nextRow = rows[i + 1]
      if (nextRow) {
        const name = nextRow.find((c) => c != null && String(c).trim())
        if (name) result.clientName = str(name).replace(/^(Mr\.|Ms\.|Mrs\.|Dr\.)\s*/i, '').trim()
      }
      break
    }
  }

  // Location — rows after client name
  const locationParts: string[] = []
  let foundTo = false
  let clientFound = false
  for (const row of rows.slice(0, 10)) {
    if (row.some((c) => typeof c === 'string' && c.trim() === 'To,')) { foundTo = true; continue }
    if (foundTo && !clientFound) { clientFound = true; continue }
    if (clientFound && locationParts.length < 2) {
      const loc = row.find((c) => c != null && String(c).trim())
      if (loc) locationParts.push(str(loc))
    }
  }
  result.location = locationParts[0] ?? ''
  result.state = locationParts[1] ?? ''

  // Building usage/type
  const usageStr = cellContaining(rows, 'COMMERCIAL') || cellContaining(rows, 'INDUSTRIAL') ||
    cellContaining(rows, 'WAREHOUSE') || cellContaining(rows, 'RESIDENTIAL')
  result.buildingUsage = usageStr.replace(/[()]/g, '').trim()

  // Building type
  if (result.projectNo?.includes('MSB')) result.buildingType = 'CUSTOM_MSB'
  else if (result.projectNo?.includes('PEB')) result.buildingType = 'STANDARD_PEB'
  else result.buildingType = 'CUSTOM_MSB'

  // Section (I) — Building Dimensions
  const dimSection: RfqSection = { title: 'Building Dimensions', rows: [] }
  let inDimSection = false
  for (const row of rows) {
    const rowStr = row.map(str).join(' ')
    if (rowStr.includes('BUILDING DIMENSIONS')) { inDimSection = true; continue }
    if (inDimSection && rowStr.match(/^\s*(II|III|SL|FLOOR)/i)) break
    if (!inDimSection) continue

    const sl = row[1]
    const desc = str(row[2])
    const val = row[4]

    if (typeof sl === 'number' && desc) {
      dimSection.rows.push({ label: desc.split('\n')[0]!, value: str(val) })

      switch (sl) {
        case 2: result.buildingLength = num(val); break
        case 3: result.buildingWidth = num(val); break
        case 4: result.clearHeight = num(val); break
      }
    }
  }
  if (dimSection.rows.length) sections.push(dimSection)

  // Section (II) — Floors
  const floorSection: RfqSection = { title: 'Floors / Mezzanines', rows: [] }
  let inFloorSection = false
  for (const row of rows) {
    const rowStr = row.map(str).join(' ')
    if (rowStr.includes('FLOORS') && rowStr.includes('MEZZANINE')) { inFloorSection = true; continue }
    if (inFloorSection && rowStr.match(/\(III\)/)) break
    if (!inFloorSection) continue

    const sl = row[1]
    const desc = str(row[2])
    const val = row[4]

    if (typeof sl === 'number' && desc) {
      const shortDesc = desc.split('\n')[0]!.slice(0, 60)
      floorSection.rows.push({ label: shortDesc, value: str(val) })

      switch (sl) {
        case 1: result.noOfFloors = num(val); break
        case 3: result.builtUpArea = num(val); break
      }
    }
  }
  if (floorSection.rows.length) sections.push(floorSection)

  // Steel tonnage from "ESTIMATED STEEL TONNAGE"
  for (const row of rows) {
    if (row.some((c) => typeof c === 'string' && c.includes('ESTIMATED STEEL TONNAGE'))) {
      for (const cell of row) {
        if (typeof cell === 'string') {
          const m = cell.match(/([\d.]+)\s*M\.?Ton/i)
          if (m) {
            result.steelTonnageKg = parseFloat(m[1]!) * 1000
            break
          }
        }
        if (typeof cell === 'number' && cell > 10) {
          result.steelTonnageKg = cell * 1000
          break
        }
      }
    }
  }

  // Section (III) — Accessories summary
  const accSection: RfqSection = { title: 'Building Accessories', rows: [] }
  let inAccSection = false
  let accCount = 0
  for (const row of rows) {
    const rowStr = row.map(str).join(' ')
    if (rowStr.includes('(III)') && rowStr.includes('ACCESSORIES')) { inAccSection = true; continue }
    if (inAccSection && (rowStr.includes('(III)') && rowStr.includes('FEATURES'))) break
    if (!inAccSection) continue

    const sl = row[1]
    const desc = str(row[2])
    const qty = row[4]

    if (typeof sl === 'number' && desc && accCount < 10) {
      accSection.rows.push({ label: desc.slice(0, 50), value: str(qty) || '—' })
      accCount++
    }
  }
  if (accSection.rows.length) sections.push(accSection)

  // Section (IIIb) — Features
  const featSection: RfqSection = { title: 'Material Specifications', rows: [] }
  let inFeatSection = false
  for (const row of rows) {
    const rowStr = row.map(str).join(' ')
    if (rowStr.includes('FEATURES') && rowStr.includes('MATERIAL')) { inFeatSection = true; continue }
    if (inFeatSection && rowStr.includes('(IV)')) break
    if (!inFeatSection) continue

    const sl = row[1]
    const item = str(row[2])
    const detail = str(row[4])

    if (typeof sl === 'number' && item) {
      featSection.rows.push({ label: item.slice(0, 40), value: detail.slice(0, 60) })
    }
  }
  if (featSection.rows.length) sections.push(featSection)

  return { ...result, rfqSnapshot: { sections } }
}

// ── Parse the Cal sheet for actual tonnage ─────────────────────────────────────

function parseCalSheet(rows: unknown[][]): { steelTonnageKg?: number; builtUpArea?: number } {
  const result: { steelTonnageKg?: number; builtUpArea?: number } = {}

  for (const row of rows) {
    if (row.some((c) => typeof c === 'string' && c.includes('TOTAL TONNAGE'))) {
      for (let i = 0; i < row.length; i++) {
        if (typeof row[i] === 'string' && String(row[i]).includes('TOTAL TONNAGE')) {
          const val = row[i + 1]
          if (typeof val === 'number' && val > 1000) {
            result.steelTonnageKg = val
          }
        }
      }
    }
  }

  return result
}

// ── Parse the Cost Sheet for Grand Total ─────────────────────────────────────

function parseCostSheet(rows: unknown[][]): { grandTotal?: number } {
  for (const row of rows) {
    if (row.some((c) => typeof c === 'string' && c.includes('GRAND TOTAL'))) {
      for (const cell of row) {
        if (typeof cell === 'number' && cell > 100000) return { grandTotal: cell }
      }
    }
  }
  return {}
}

// ── Main export ───────────────────────────────────────────────────────────────

export function parseIsbRfqFile(file: File): Promise<Partial<Project> & { rfqSnapshot: RfqSnapshot; rfqFileName: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const data = e.target?.result
        const wb = XLSX.read(data, { type: 'array' })

        const sheetRows = (name: string): unknown[][] => {
          const ws = wb.Sheets[name]
          if (!ws) return []
          return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 }) as unknown[][]
        }

        // Find RFQ sheet (first sheet, or named "RFQ")
        const rfqSheetName = wb.SheetNames.find((n) =>
          n.trim().toLowerCase() === 'rfq' || n.trim().toLowerCase() === '1_setup'
        ) ?? wb.SheetNames[0] ?? ''

        const rfqRows = sheetRows(rfqSheetName)
        const calRows = sheetRows('Cal')
        const costSheetName = wb.SheetNames.find((n) =>
          n.trim().toLowerCase().includes('cost sheet')
        ) ?? ''
        const costRows = costSheetName ? sheetRows(costSheetName) : []

        const rfqData = parseRfqSheet(rfqRows)
        const calData = parseCalSheet(calRows)
        const costData = parseCostSheet(costRows)

        // Actual tonnage from Cal sheet overrides estimated from RFQ
        const steelTonnageKg = calData.steelTonnageKg ?? rfqData.steelTonnageKg ?? 0

        resolve({
          ...rfqData,
          steelTonnageKg,
          grandTotal: costData.grandTotal ?? 0,
          rfqFileName: file.name,
        })
      } catch (err) {
        reject(err)
      }
    }
    reader.onerror = reject
    reader.readAsArrayBuffer(file)
  })
}
