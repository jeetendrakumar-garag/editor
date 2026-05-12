import type { SteelBeamNode } from '../../schema/nodes/steel-beam'

// Steel density kg/m³ (IS 2062 structural steel)
export const STEEL_DENSITY_KG_M3 = 7850

// ── Cross-section area (m²) ───────────────────────────────────────────────────

export function computeCrossSectionArea(node: SteelBeamNode): number {
  const { beamType, flangeWidth: fw, webHeight: H, flangeThickness: ft, webThickness: wt } = node

  switch (beamType) {
    case 'I-beam':
    case 'H-beam':
      // Two flanges + web
      return 2 * fw * ft + (H - 2 * ft) * wt

    case 'C-channel':
      return 2 * fw * ft + (H - 2 * ft) * wt

    case 'T-section':
      return fw * ft + (H - ft) * wt

    case 'L-angle': {
      const { legA, legB, legThickness: t } = node
      // Vertical leg + horizontal leg (subtract corner overlap)
      return legA * t + (legB - t) * t
    }

    case 'HSS-rect': {
      const { hssWidth: w, hssHeight: h, wallThickness: t } = node
      return w * h - Math.max(0, w - 2 * t) * Math.max(0, h - 2 * t)
    }

    case 'HSS-square': {
      const { hssWidth: w, wallThickness: t } = node
      return w * w - Math.max(0, w - 2 * t) ** 2
    }

    case 'HSS-round': {
      const r = node.diameter / 2
      const ri = Math.max(0, r - node.wallThickness)
      return Math.PI * (r * r - ri * ri)
    }

    case 'Z-purlin':
      // Same material as C-channel (two flanges offset + web)
      return 2 * fw * ft + (H - 2 * ft) * wt

    case 'C-purlin': {
      // C-channel + two inward lips
      const lip = Math.min(ft * 2, fw * 0.3)
      return 2 * fw * ft + (H - 2 * ft) * wt + 2 * lip * ft
    }

    default:
      return 0
  }
}

/** Weight of a single beam in kg */
export function computeBeamWeightKg(node: SteelBeamNode): number {
  return computeCrossSectionArea(node) * node.length * STEEL_DENSITY_KG_M3
}

// ── Summary types ─────────────────────────────────────────────────────────────

export interface BeamTonnageRow {
  id: string
  label: string
  beamType: string
  sectionHint: string   // e.g. "300×200 flange/web"
  lengthM: number
  weightKg: number
}

export interface TonnageSummary {
  rows: BeamTonnageRow[]
  totalKg: number
  totalTonnes: number
  byType: Record<string, { count: number; weightKg: number }>
}

function sectionHint(node: SteelBeamNode): string {
  switch (node.beamType) {
    case 'I-beam':
    case 'H-beam':
    case 'C-channel':
    case 'T-section':
    case 'Z-purlin':
    case 'C-purlin':
      return `${Math.round(node.webHeight * 1000)}×${Math.round(node.flangeWidth * 1000)} (h×w mm)`
    case 'L-angle':
      return `L ${Math.round(node.legA * 1000)}×${Math.round(node.legB * 1000)}×${Math.round(node.legThickness * 1000)}`
    case 'HSS-rect':
      return `${Math.round(node.hssWidth * 1000)}×${Math.round(node.hssHeight * 1000)}×${Math.round(node.wallThickness * 1000)}`
    case 'HSS-square':
      return `${Math.round(node.hssWidth * 1000)}×${Math.round(node.hssWidth * 1000)}×${Math.round(node.wallThickness * 1000)}`
    case 'HSS-round':
      return `⌀${Math.round(node.diameter * 1000)}×${Math.round(node.wallThickness * 1000)}`
    default:
      return ''
  }
}

export function computeTonnageSummary(
  nodes: Record<string, { type: string } | null | undefined>,
): TonnageSummary {
  const rows: BeamTonnageRow[] = []
  const byType: Record<string, { count: number; weightKg: number }> = {}

  for (const node of Object.values(nodes)) {
    if (!node || node.type !== 'steel-beam') continue
    const beam = node as SteelBeamNode
    const weightKg = computeBeamWeightKg(beam)

    rows.push({
      id: beam.id,
      label: beam.label ?? beam.id,
      beamType: beam.beamType,
      sectionHint: sectionHint(beam),
      lengthM: beam.length,
      weightKg,
    })

    if (!byType[beam.beamType]) byType[beam.beamType] = { count: 0, weightKg: 0 }
    byType[beam.beamType]!.count++
    byType[beam.beamType]!.weightKg += weightKg
  }

  const totalKg = rows.reduce((s, r) => s + r.weightKg, 0)

  return { rows, totalKg, totalTonnes: totalKg / 1000, byType }
}
