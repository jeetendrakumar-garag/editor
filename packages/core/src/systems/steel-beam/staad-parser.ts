import type { SteelBeamType } from '../../schema/nodes/steel-beam'

// ── Unit conversion to meters ─────────────────────────────────────────────────

const UNIT_FACTORS: Record<string, number> = {
  METER: 1, METERS: 1, M: 1,
  MM: 0.001, MMS: 0.001, MILLIMETER: 0.001, MILLIMETERS: 0.001,
  CM: 0.01, CMS: 0.01, CENTIMETER: 0.01, CENTIMETERS: 0.01,
  FEET: 0.3048, FOOT: 0.3048, FT: 0.3048,
  INCHES: 0.0254, INCH: 0.0254, IN: 0.0254,
}

// ── Section name → beam type ──────────────────────────────────────────────────

export function sectionToBeamType(name: string): SteelBeamType {
  const u = name.toUpperCase()
  if (/^W\d/.test(u)) return 'I-beam'
  if (/^S\d/.test(u)) return 'I-beam'
  if (/^M\d/.test(u)) return 'I-beam'
  if (/^HP\d/.test(u)) return 'H-beam'
  if (/^M?C\d/.test(u)) return 'C-channel'
  if (/^L\d/.test(u)) return 'L-angle'
  if (/^(WT|ST|MT)\d/.test(u)) return 'T-section'
  if (/^PIPE/.test(u) || /^CHS/.test(u)) return 'HSS-round'
  if (/^(HSS|RHS|SHS|TUB)\d/.test(u)) {
    const rest = u.replace(/^(HSS|RHS|SHS|TUB)/, '')
    const parts = rest.split('X').filter(Boolean)
    if (parts.length >= 3) {
      const w = parseFloat(parts[0] ?? '0')
      const h = parseFloat(parts[1] ?? '0')
      return Math.abs(w - h) < 0.01 * w ? 'HSS-square' : 'HSS-rect'
    }
    return 'HSS-rect'
  }
  return 'I-beam'
}

// ── Approximate cross-section dimensions from AISC section name ───────────────

export interface SectionDims {
  flangeWidth?: number
  webHeight?: number
  flangeThickness?: number
  webThickness?: number
  hssWidth?: number
  hssHeight?: number
  wallThickness?: number
  diameter?: number
  legA?: number
  legB?: number
  legThickness?: number
}

/** Returns approximate dimensions in meters parsed from the AISC section name.
 *  Falls back to sensible defaults when the name cannot be parsed. */
export function parseSectionDims(name: string): SectionDims {
  const u = name.toUpperCase()
  const IN = 0.0254

  // W / S / M shapes: W{depth}X{weight} — estimate flange width from depth
  let m = u.match(/^[WSM](\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)/)
  if (m) {
    const d = parseFloat(m[1]!) * IN
    return { webHeight: d, flangeWidth: d * 0.65, flangeThickness: d * 0.05, webThickness: d * 0.03 }
  }

  // HP shapes: HP{depth}X{weight} — nearly square section
  m = u.match(/^HP(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)/)
  if (m) {
    const d = parseFloat(m[1]!) * IN
    return { webHeight: d, flangeWidth: d, flangeThickness: d * 0.065, webThickness: d * 0.055 }
  }

  // C / MC channels: C{depth}X{weight}
  m = u.match(/^M?C(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)/)
  if (m) {
    const d = parseFloat(m[1]!) * IN
    return { webHeight: d, flangeWidth: d * 0.4, flangeThickness: d * 0.065, webThickness: d * 0.04 }
  }

  // L angles: L{A}X{B}X{t}
  m = u.match(/^L(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)/)
  if (m) {
    return {
      legA: parseFloat(m[1]!) * IN,
      legB: parseFloat(m[2]!) * IN,
      legThickness: parseFloat(m[3]!) * IN,
    }
  }

  // HSS rect / square: HSS{w}X{h}X{t}
  m = u.match(/^(?:HSS|RHS|SHS|TUB)(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)/)
  if (m) {
    return {
      hssWidth: parseFloat(m[1]!) * IN,
      hssHeight: parseFloat(m[2]!) * IN,
      wallThickness: parseFloat(m[3]!) * IN,
    }
  }

  // Round pipe / CHS: PIPE{OD}X{t} or PIPE{od}
  m = u.match(/^(?:PIPE|CHS)(\d+(?:\.\d+)?)(?:X(\d+(?:\.\d+)?))?/)
  if (m) {
    const od = parseFloat(m[1]!) * IN
    const t = m[2] ? parseFloat(m[2]) * IN : od * 0.1
    return { diameter: od, wallThickness: t }
  }

  return {}
}

// ── Line pre-processing ───────────────────────────────────────────────────────

function preprocessLines(content: string): string[] {
  const result: string[] = []
  let carry = ''

  for (const raw of content.split(/\r?\n/)) {
    // Strip inline $ comments, trim
    const line = raw.replace(/\$.*$/, '').trim()
    if (!line || line.startsWith('*')) continue

    // Line continuation: trailing '-'
    if (line.endsWith('-')) {
      carry += line.slice(0, -1).trimEnd() + ' '
      continue
    }

    const full = carry + line
    carry = ''

    for (const part of full.split(';')) {
      const t = part.trim()
      if (t) result.push(t)
    }
  }

  if (carry.trim()) result.push(carry.trim())
  return result
}

// ── Member list expansion ("1 TO 5 BY 2") ────────────────────────────────────

function expandIds(tokens: string[]): number[] {
  const ids: number[] = []
  let i = 0
  while (i < tokens.length) {
    const tok = tokens[i]
    if (!tok || !/^\d/.test(tok)) break
    const id = parseInt(tok, 10)
    if (isNaN(id)) break
    if (tokens[i + 1]?.toUpperCase() === 'TO') {
      const end = parseInt(tokens[i + 2] ?? '0', 10)
      if (tokens[i + 3]?.toUpperCase() === 'BY') {
        const step = Math.max(1, parseInt(tokens[i + 4] ?? '1', 10))
        for (let j = id; j <= end; j += step) ids.push(j)
        i += 5
      } else {
        for (let j = id; j <= end; j++) ids.push(j)
        i += 3
      }
    } else {
      ids.push(id)
      i++
    }
  }
  return ids
}

// ── Per-section line parsers ──────────────────────────────────────────────────

function parseJointLine(
  line: string,
  joints: Map<number, [number, number, number]>,
  unitFactor: number,
): void {
  const tokens = line.trim().split(/\s+/)
  if (!tokens[0] || !/^\d/.test(tokens[0])) return
  const id = parseInt(tokens[0], 10)
  if (isNaN(id)) return
  const x = parseFloat(tokens[1] ?? '0') * unitFactor
  const y = parseFloat(tokens[2] ?? '0') * unitFactor
  const z = parseFloat(tokens[3] ?? '0') * unitFactor
  joints.set(id, [x, y, z])
}

function parseMemberIncidenceLine(
  line: string,
  members: Map<number, [number, number]>,
): void {
  const tokens = line.trim().split(/\s+/)
  if (!tokens[0] || !/^\d/.test(tokens[0])) return
  const id = parseInt(tokens[0], 10)
  if (isNaN(id)) return
  const j1 = parseInt(tokens[1] ?? '0', 10)
  const j2 = parseInt(tokens[2] ?? '0', 10)
  if (!isNaN(j1) && !isNaN(j2)) members.set(id, [j1, j2])
}

/** Parse "1 TO 4 TABLE ST W8X31" style member property lines. */
function parseMemberPropertyLine(
  line: string,
  sections: Map<number, string>,
): void {
  const tokens = line.trim().split(/\s+/)
  const upper = tokens.map((t) => t.toUpperCase())

  const tableIdx = upper.indexOf('TABLE')
  if (tableIdx === -1) return

  const ids = expandIds(tokens.slice(0, tableIdx))

  // TABLE [ST|LD|SD|...] SECTION_NAME  — qualifier is optional
  const QUALIFIERS = new Set(['ST', 'LD', 'SD', 'D', 'RA', 'L', 'T', 'TC', 'BC'])
  const afterTable = tokens.slice(tableIdx + 1).filter(Boolean)
  let sectionName: string | undefined
  if (afterTable.length >= 2 && QUALIFIERS.has(afterTable[0]?.toUpperCase() ?? '')) {
    sectionName = afterTable[1]
  } else if (afterTable.length >= 1) {
    sectionName = afterTable[0]
  }

  if (sectionName) {
    for (const id of ids) sections.set(id, sectionName)
  }
}

// ── Major keyword set (signal end of data sections) ──────────────────────────

const MAJOR_KEYWORDS = new Set([
  'SUPPORTS', 'LOADING', 'LOAD', 'ANALYSIS', 'PERFORM',
  'PRINT', 'FINISH', 'END', 'DEFINE', 'START',
  'ELEMENT', 'SURFACE', 'CONSTANTS', 'MATERIAL',
  'SECTION', 'GEOMETRY', 'FLOOR', 'SPRING',
])

function isMajorKeyword(upper: string): boolean {
  return MAJOR_KEYWORDS.has(upper.split(/\s+/)[0] ?? '')
}

// ── Public types ──────────────────────────────────────────────────────────────

export interface StaadBeam {
  memberId: number
  /** 3D world start position in meters (X, Y, Z) */
  start: [number, number, number]
  /** 3D world end position in meters (X, Y, Z) */
  end: [number, number, number]
  beamType: SteelBeamType
  sectionName: string
  dims: SectionDims
}

export interface StaadParseResult {
  beams: StaadBeam[]
  totalMembers: number
  warnings: string[]
}

// ── Main parser ───────────────────────────────────────────────────────────────

export function parseStaadFile(content: string): StaadParseResult {
  const warnings: string[] = []
  const lines = preprocessLines(content)

  let unitFactor = 0.3048 // default: FEET
  const joints = new Map<number, [number, number, number]>()
  const memberIncidences = new Map<number, [number, number]>()
  const memberSections = new Map<number, string>()

  let section = ''

  for (const line of lines) {
    const upper = line.toUpperCase()

    // Unit declaration
    if (/^UNIT\s/.test(upper)) {
      for (const part of upper.split(/\s+/).slice(1)) {
        if (UNIT_FACTORS[part] !== undefined) {
          unitFactor = UNIT_FACTORS[part]!
          break
        }
      }
      section = ''
      continue
    }

    // Section headers
    if (/^JOINT\s+COORD/.test(upper)) { section = 'JOINTS'; continue }
    if (/^MEMBER\s+INCID/.test(upper)) { section = 'MEMBERS'; continue }
    if (/^MEMBER\s+PROP/.test(upper)) { section = 'PROPERTIES'; continue }
    if (isMajorKeyword(upper) && section) { section = ''; continue }

    switch (section) {
      case 'JOINTS': parseJointLine(line, joints, unitFactor); break
      case 'MEMBERS': parseMemberIncidenceLine(line, memberIncidences); break
      case 'PROPERTIES': parseMemberPropertyLine(line, memberSections); break
    }
  }

  const beams: StaadBeam[] = []

  for (const [memberId, [j1Id, j2Id]] of memberIncidences) {
    const j1 = joints.get(j1Id)
    const j2 = joints.get(j2Id)

    if (!j1 || !j2) {
      warnings.push(`Member ${memberId}: joint ${!j1 ? j1Id : j2Id} not found`)
      continue
    }

    const sectionName = memberSections.get(memberId) ?? 'W8X31'

    beams.push({
      memberId,
      start: j1,
      end: j2,
      beamType: sectionToBeamType(sectionName),
      sectionName,
      dims: parseSectionDims(sectionName),
    })
  }

  return { beams, totalMembers: memberIncidences.size, warnings }
}
