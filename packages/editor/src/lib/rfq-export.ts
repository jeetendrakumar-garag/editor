import type { TonnageSummary } from '@pascal-app/core'
import * as XLSX from 'xlsx'

export interface RfqProjectInfo {
  projectNo: string
  clientName: string
  siteAddress: string
  state: string
  buildingType: 'STANDARD_PEB' | 'CUSTOM_MSB' | 'HYBRID'
  buildingLength: number
  buildingWidth: number
  clearHeight: number
  noOfFloors: number
  builtUpArea: number
  groundFloorArea: number
  windSpeed: number
  seismicZone: string
  floorLiveLoad: number
  // Cost rates (₹)
  supplyRateKg: number    // Primary steel supply ₹/Kg
  erectionRateKg: number  // Primary steel erection ₹/Kg
  mezzSupplyRateKg: number
  mezzErectionRateKg: number
  gstPercent: number
  transportLumpSum: number
  // Optional engineer estimate for cross-check
  engineerEstimateKg?: number
}

export const RFQ_DEFAULTS: RfqProjectInfo = {
  projectNo: 'ISB-2024-25-XXX-MSB-Client_Name',
  clientName: '',
  siteAddress: '',
  state: '',
  buildingType: 'CUSTOM_MSB',
  buildingLength: 0,
  buildingWidth: 0,
  clearHeight: 0,
  noOfFloors: 1,
  builtUpArea: 0,
  groundFloorArea: 0,
  windSpeed: 47,
  seismicZone: 'III',
  floorLiveLoad: 300,
  supplyRateKg: 125,
  erectionRateKg: 21,
  mezzSupplyRateKg: 125,
  mezzErectionRateKg: 21,
  gstPercent: 18,
  transportLumpSum: 0,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function bold(v: string | number): XLSX.CellObject {
  return { v, t: typeof v === 'number' ? 'n' : 's', s: { font: { bold: true } } }
}
function header(v: string): XLSX.CellObject {
  return { v, t: 's', s: { font: { bold: true }, fill: { fgColor: { rgb: 'D9E1F2' } } } }
}
function num(v: number, dp = 2): XLSX.CellObject {
  return { v: +v.toFixed(dp), t: 'n' }
}
function str(v: string | number | null | undefined): XLSX.CellObject {
  return { v: v ?? '', t: 's' }
}

// ── Sheet 1: Project Setup (mirrors 1_Setup) ──────────────────────────────────

function makeSetupSheet(info: RfqProjectInfo, summary: TonnageSummary): XLSX.WorkSheet {
  const footprint = info.buildingLength * info.buildingWidth || 0
  const steelPerSqm = footprint > 0 ? summary.totalKg / footprint : 0

  const rows: (XLSX.CellObject | string | number | null)[][] = [
    [bold('ISB INFRASTRUCTURE — RFQ INTAKE')],
    [],
    [bold('PROJECT HEADER')],
    [null, 'Project No.',        info.projectNo],
    [null, 'Client Name',        info.clientName],
    [null, 'Site Address',       info.siteAddress],
    [null, 'State',              info.state],
    [null, 'Building Type',      info.buildingType],
    [null, 'CEO Sign-off',       'Pending'],
    [],
    [bold('(I) BUILDING DIMENSIONS')],
    [null, 'SL', 'Description',                               'Value', 'Unit'],
    [null, 1,    'Building Length (Outer-Outer steel line)',   info.buildingLength, 'Mt'],
    [null, 2,    'Building Width (Outer-Outer steel line)',    info.buildingWidth,  'Mt'],
    [null, 3,    'Clear Height',                              info.clearHeight,    'Mt'],
    [null, 4,    'Footprint Area (L × W)',                    footprint,           'SQM'],
    [],
    [bold('(II) FLOORS / MEZZANINES')],
    [null, 'SL', 'Description',                  'Value', 'Unit'],
    [null, 1,    'No. of Floors / Levels',        info.noOfFloors,       'No.'],
    [null, 2,    'Total Built-up Area (SQM)',      info.builtUpArea,      'SQM'],
    [null, 3,    'Ground Floor Area (SQM)',        info.groundFloorArea,  'SQM'],
    [null, 4,    'Mezzanine Area',  Math.max(0, info.builtUpArea - info.groundFloorArea), 'SQM'],
    [null, 5,    'Floor Live Load', info.floorLiveLoad, 'Kg/SQM'],
    [],
    [bold('(IV) DESIGN CONSIDERATIONS')],
    [null, 'SL', 'Description',   'Value', 'Unit'],
    [null, 1,    'Floor LL',      info.floorLiveLoad, 'Kg/SQM'],
    [null, 2,    'Wind Speed',    info.windSpeed,     'm/s'],
    [null, 3,    'Seismic Zone',  info.seismicZone,   '—'],
    [],
    [bold('MODEL-DERIVED STEEL DATA')],
    [null, 'Total Steel (Kg)',    num(summary.totalKg)],
    [null, 'Total Steel (Tonnes)',num(summary.totalTonnes)],
    [null, 'Steel / SQM',        num(steelPerSqm), '(Sanity: 65–110 for MSB)'],
  ]

  const ws: XLSX.WorkSheet = {}
  let r = 0
  for (const row of rows) {
    let c = 0
    for (const cell of row) {
      if (cell !== null && cell !== undefined) {
        const addr = XLSX.utils.encode_cell({ r, c })
        ws[addr] = typeof cell === 'object' && 'v' in cell
          ? cell
          : { v: cell, t: typeof cell === 'number' ? 'n' : 's' }
      }
      c++
    }
    r++
  }
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r - 1, c: 5 } })
  ws['!cols'] = [{ wch: 4 }, { wch: 4 }, { wch: 45 }, { wch: 20 }, { wch: 10 }]
  return ws
}

// ── Sheet 2: Steel Member Schedule ───────────────────────────────────────────

function makeScheduleSheet(summary: TonnageSummary): XLSX.WorkSheet {
  const headers = ['#', 'Label', 'Type', 'Section', 'Length (m)', 'Weight (kg)']
  const data: (string | number)[][] = [headers]

  summary.rows.forEach((row, i) => {
    data.push([
      i + 1,
      row.label,
      row.beamType,
      row.sectionHint,
      +row.lengthM.toFixed(3),
      +row.weightKg.toFixed(2),
    ])
  })

  // Totals row
  data.push([
    '',
    'TOTAL',
    '',
    '',
    +summary.rows.reduce((s, r) => s + r.lengthM, 0).toFixed(3),
    +summary.totalKg.toFixed(2),
  ])

  const ws = XLSX.utils.aoa_to_sheet(data)
  ws['!cols'] = [
    { wch: 5 }, { wch: 30 }, { wch: 14 }, { wch: 28 }, { wch: 12 }, { wch: 14 },
  ]
  return ws
}

// ── Sheet 3: Tonnage Summary (mirrors 3_Quantities key rows) ─────────────────

function makeTonnageSheet(info: RfqProjectInfo, summary: TonnageSummary): XLSX.WorkSheet {
  const footprint = info.buildingLength * info.buildingWidth || 0
  const mezzArea = Math.max(0, info.builtUpArea - info.groundFloorArea)
  const steelPerSqm = footprint > 0 ? summary.totalKg / footprint : 0

  // By-type breakdown
  const typeRows: (string | number)[][] = []
  for (const [type, data] of Object.entries(summary.byType)) {
    typeRows.push([type, data.count, +data.weightKg.toFixed(2)])
  }

  const aoa: (string | number | null)[][] = [
    ['TONNAGE SUMMARY — ISB Infrastructure RFQ v3'],
    [],
    ['GEOMETRY'],
    ['Building Length (m)', info.buildingLength, 'Building Width (m)', info.buildingWidth],
    ['Footprint (SQM)',     footprint,            'Mezzanine Area (SQM)', mezzArea],
    [],
    ['STEEL SCHEDULE — BY TYPE'],
    ['Beam Type', 'Count', 'Weight (Kg)'],
    ...typeRows,
    [],
    ['TOTAL STEEL (Kg)',    +summary.totalKg.toFixed(2)],
    ['TOTAL STEEL (Tonnes)',+summary.totalTonnes.toFixed(3)],
    ['Steel / SQM',         footprint > 0 ? +steelPerSqm.toFixed(1) : 0,
     'Sanity: 65–110 for MSB, 55–85 for PEB'],
    [],
    ['25-LINE ITEM QUANTITIES (matches 3_Quantities)'],
    ['#', 'Item', 'Scope', 'Qty Source', 'Quantity', 'Unit', 'Notes'],
    [1,  '1. STRUCTURAL STEEL (Primary)',      'INCLUDED', 'MODEL', +summary.totalKg.toFixed(2), 'Kg', 'From 3D model'],
    [4,  '4. MEZZANINE / FLOOR STEEL',         'INCLUDED', 'MODEL', +summary.totalKg.toFixed(2), 'Kg', 'Review if levels differ'],
    [6,  '6. ANCHOR BOLTS / HW',               'INCLUDED', 'FORMULA', +(mezzArea * 1.5).toFixed(2), 'Kg', '1.5 Kg/SQM × mezz area'],
    [8,  '8. DECKING SHEETS (mezzanine)',       'INCLUDED', 'FORMULA', +(mezzArea * 1.1).toFixed(2), 'SQM', 'Mezz × 1.10 overlap'],
    ['', 'TOTAL STEEL TONNAGE (Kg)',            '', '', +summary.totalKg.toFixed(2), 'Kg', ''],
    ['', 'Steel / SQM',                         '', '', +steelPerSqm.toFixed(1), 'Kg/SQM', 'Sanity range 65–110'],
  ]

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [
    { wch: 5 }, { wch: 38 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 8 }, { wch: 35 },
  ]
  return ws
}

// ── Sheet 4: Cost Estimate (mirrors 4_Cost) ───────────────────────────────────

function makeCostSheet(info: RfqProjectInfo, summary: TonnageSummary): XLSX.WorkSheet {
  const mezzArea = Math.max(0, info.builtUpArea - info.groundFloorArea)
  const anchorKg = mezzArea * 1.5
  const deckSqm = mezzArea * 1.1

  const primaryKg = summary.totalKg
  const mezzKg = summary.totalKg // Use full tonnage as conservative estimate

  const rows = [
    { item: 'Primary Structural Steel', qty: primaryKg, unit: 'Kg', supplyR: info.supplyRateKg,     erR: info.erectionRateKg },
    { item: 'Mezzanine Floor Steel',    qty: mezzKg,    unit: 'Kg', supplyR: info.mezzSupplyRateKg, erR: info.mezzErectionRateKg },
    { item: 'Anchor Bolts / HW',        qty: anchorKg,  unit: 'Kg', supplyR: 450,                   erR: 21 },
    { item: 'Decking Sheets',           qty: deckSqm,   unit: 'SQM',supplyR: 1000,                  erR: 300 },
  ]

  const aoa: (string | number)[][] = [
    ['COST ESTIMATE — ISB Infrastructure RFQ v3'],
    [],
    ['A · UNIT RATES'],
    ['#', 'Item', 'Supply ₹', 'Unit', 'Erection ₹', 'Unit'],
    [1,   'Primary Structural Steel',  info.supplyRateKg,    'Kg', info.erectionRateKg,    'Kg'],
    [4,   'Mezzanine Floor Steel',     info.mezzSupplyRateKg,'Kg', info.mezzErectionRateKg,'Kg'],
    [6,   'Anchor Bolts / HW',         450, 'Kg', 21, 'Kg'],
    [8,   'Decking Sheets',            1000,'SQM',300,'SQM'],
    [],
    ['B · COST BUILD-UP'],
    ['#', 'Item', 'Qty', 'Unit', 'Supply ₹', 'Erection ₹', 'Total ₹'],
  ]

  let subtotal = 0
  rows.forEach((row, i) => {
    const supplyAmt = row.qty * row.supplyR
    const erAmt = row.qty * row.erR
    const total = supplyAmt + erAmt
    subtotal += total
    aoa.push([
      i + 1,
      row.item,
      +row.qty.toFixed(2),
      row.unit,
      +supplyAmt.toFixed(0),
      +erAmt.toFixed(0),
      +total.toFixed(0),
    ])
  })

  const transport = info.transportLumpSum
  const totalExGst = subtotal + transport
  const gst = totalExGst * (info.gstPercent / 100)
  const grandTotal = totalExGst + gst

  aoa.push(
    [],
    ['', 'SUBTOTAL (A)',                 '', '', '', '', +subtotal.toFixed(0)],
    ['', 'Outward Transportation',       '', '', '', '', +transport.toFixed(0)],
    ['', `TOTAL (Excl. GST)`,            '', '', '', '', +totalExGst.toFixed(0)],
    ['', `GST @ ${info.gstPercent}%`,    '', '', '', '', +gst.toFixed(0)],
    ['', 'GRAND TOTAL (Incl. GST)',      '', '', '', '', +grandTotal.toFixed(0)],
  )

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [
    { wch: 5 }, { wch: 30 }, { wch: 14 }, { wch: 8 }, { wch: 14 }, { wch: 14 }, { wch: 16 },
  ]
  return ws
}

// ── Public export function ────────────────────────────────────────────────────

export function generateRfqXlsx(info: RfqProjectInfo, summary: TonnageSummary): void {
  const wb = XLSX.utils.book_new()

  XLSX.utils.book_append_sheet(wb, makeSetupSheet(info, summary),     '1_Setup')
  XLSX.utils.book_append_sheet(wb, makeScheduleSheet(summary),        '2_SteelSchedule')
  XLSX.utils.book_append_sheet(wb, makeTonnageSheet(info, summary),   '3_Quantities')
  XLSX.utils.book_append_sheet(wb, makeCostSheet(info, summary),      '4_Cost')

  const date = new Date().toISOString().slice(0, 10)
  const clientSlug = info.clientName.replace(/\s+/g, '_') || 'Client'
  const filename = `RFQ_${clientSlug}_${date}.xlsx`

  XLSX.writeFile(wb, filename)
}
