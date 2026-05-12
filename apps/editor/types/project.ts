export type BuildingType = 'STANDARD_PEB' | 'CUSTOM_MSB' | 'HYBRID'
export type ProjectStatus = 'active' | 'completed' | 'on-hold' | 'cancelled'

// ── ISB 4-stage process steps ─────────────────────────────────────────────────

export const STAGE_DEFINITIONS = [
  {
    id: 1 as const,
    name: 'Sales & Quotation',
    short: 'Sales',
    color: 'blue',
    steps: [
      'RFQ Captured',
      'BOQ & Proposal Drawing Prepared',
      'Quotation Sent to Customer',
      'Customer Accepted / RevQ Complete',
      'WO / PO Received',
      'Advance Received',
    ],
  },
  {
    id: 2 as const,
    name: 'Design & Planning',
    short: 'Design',
    color: 'violet',
    steps: [
      'Final GA Drawing Prepared',
      'Final BOQ Approved',
      'Tekla Model Prepared',
      'Tekla Approved by Customer',
      'Fabrication Drawings Released',
      'MSL Approved',
    ],
  },
  {
    id: 3 as const,
    name: 'Procurement & Production',
    short: 'Production',
    color: 'amber',
    steps: [
      'PO / WO Issued to Vendors',
      'Raw Material Received (GRIN)',
      'Cutting & Splicing',
      'H-Beam Fitment & Fabrication',
      'Welding, Grinding & Finishing',
      'Primer & Painting',
      'PDI Completed',
      'Dispatched from Factory',
    ],
  },
  {
    id: 4 as const,
    name: 'Site Erection & Handover',
    short: 'Erection',
    color: 'emerald',
    steps: [
      'Material Received at Site',
      'Foundation Inspection',
      'Templates & Foundation Bolts Fixed',
      'Structure Erection',
      'Sheeting & Accessories Installed',
      'Final Inspection',
      'Handover & Completion Certificate',
    ],
  },
] as const

export type StageId = 1 | 2 | 3 | 4

export interface StageProgress {
  completedSteps: number[]   // indices of completed step
  startedAt?: string         // ISO date
  completedAt?: string       // ISO date
  notes?: string
}

export interface Project {
  id: string
  // From RFQ header
  projectNo: string
  clientName: string
  location: string
  state: string
  buildingType: BuildingType
  buildingUsage: string
  // Dimensions
  buildingLength: number
  buildingWidth: number
  clearHeight: number
  noOfFloors: number
  builtUpArea: number
  // Steel
  steelTonnageKg: number
  // Financials (₹)
  grandTotal: number
  // Dates
  rfqDate: string            // ISO date string
  createdAt: string
  updatedAt: string
  // Status
  currentStage: StageId
  status: ProjectStatus
  stageProgress: Partial<Record<StageId, StageProgress>>
  // Meta
  notes: string
  rfqFileName?: string
  // Parsed RFQ snapshot (key fields for display)
  rfqSnapshot?: RfqSnapshot
}

export interface RfqSnapshot {
  sections: RfqSection[]
}

export interface RfqSection {
  title: string
  rows: { label: string; value: string }[]
}
