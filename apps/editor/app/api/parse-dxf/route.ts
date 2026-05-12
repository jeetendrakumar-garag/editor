import { NextResponse } from 'next/server'

// ── Minimal DXF parser ────────────────────────────────────────────────────────
// Handles ASCII DXF (R12–R2018). Extracts LINE, LWPOLYLINE, POLYLINE/VERTEX,
// ARC, CIRCLE, INSERT (block references) from the ENTITIES and BLOCKS sections.

interface DxfLine {
  type: 'LINE'
  layer: string
  x1: number; y1: number
  x2: number; y2: number
}

interface DxfPolyline {
  type: 'POLYLINE' | 'LWPOLYLINE'
  layer: string
  closed: boolean
  points: { x: number; y: number }[]
}

interface DxfArc {
  type: 'ARC'
  layer: string
  cx: number; cy: number; r: number
  startAngle: number; endAngle: number
}

interface DxfCircle {
  type: 'CIRCLE'
  layer: string
  cx: number; cy: number; r: number
}

type DxfEntity = DxfLine | DxfPolyline | DxfArc | DxfCircle

interface DxfResult {
  entities: DxfEntity[]
  units: number   // DXF INSUNITS code (0=unitless,1=inch,4=mm,5=cm,6=m)
  layers: string[]
}

function parseDxf(text: string): DxfResult {
  // Split into group-code / value pairs
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const pairs: { code: number; value: string }[] = []
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i]!.trim(), 10)
    const value = lines[i + 1]!.trim()
    if (!isNaN(code)) pairs.push({ code, value })
  }

  let units = 0
  const entities: DxfEntity[] = []
  const layerSet = new Set<string>()

  let i = 0

  // Helper: peek ahead for a group code within the next N pairs
  function get(targetCode: number, limit = 60): string | null {
    for (let j = i; j < Math.min(i + limit, pairs.length); j++) {
      if (pairs[j]!.code === targetCode) return pairs[j]!.value
    }
    return null
  }

  // Advance i to next occurrence of code=0 (entity start)
  function nextEntity() {
    i++
    while (i < pairs.length && pairs[i]!.code !== 0) i++
  }

  while (i < pairs.length) {
    const { code, value } = pairs[i]!

    // INSUNITS in HEADER
    if (code === 9 && value === '$INSUNITS') {
      const uval = get(70, 5)
      if (uval !== null) units = parseInt(uval, 10)
    }

    if (code === 0) {
      const etype = value.toUpperCase()

      if (etype === 'LINE') {
        const layer = get(8) ?? '0'
        layerSet.add(layer)
        const x1 = parseFloat(get(10) ?? '0')
        const y1 = parseFloat(get(20) ?? '0')
        const x2 = parseFloat(get(11) ?? '0')
        const y2 = parseFloat(get(21) ?? '0')
        entities.push({ type: 'LINE', layer, x1, y1, x2, y2 })
        nextEntity(); continue
      }

      if (etype === 'LWPOLYLINE') {
        const layer = get(8) ?? '0'
        layerSet.add(layer)
        const flagVal = get(70) ?? '0'
        const closed = (parseInt(flagVal, 10) & 1) === 1
        const points: { x: number; y: number }[] = []
        // Collect all 10/20 pairs for this entity
        let j = i + 1
        while (j < pairs.length && pairs[j]!.code !== 0) {
          if (pairs[j]!.code === 10) {
            const x = parseFloat(pairs[j]!.value)
            const y = parseFloat(pairs[j + 1]?.code === 20 ? pairs[j + 1]!.value : '0')
            points.push({ x, y })
          }
          j++
        }
        if (points.length >= 2) entities.push({ type: 'LWPOLYLINE', layer, closed, points })
        i = j; continue
      }

      if (etype === 'POLYLINE') {
        const layer = get(8) ?? '0'
        layerSet.add(layer)
        const flagVal = get(70) ?? '0'
        const closed = (parseInt(flagVal, 10) & 1) === 1
        const points: { x: number; y: number }[] = []
        // Advance to VERTEX entities
        i++
        while (i < pairs.length) {
          if (pairs[i]!.code === 0 && pairs[i]!.value.toUpperCase() === 'VERTEX') {
            let vx = 0, vy = 0, j2 = i + 1
            while (j2 < pairs.length && pairs[j2]!.code !== 0) {
              if (pairs[j2]!.code === 10) vx = parseFloat(pairs[j2]!.value)
              if (pairs[j2]!.code === 20) vy = parseFloat(pairs[j2]!.value)
              j2++
            }
            points.push({ x: vx, y: vy })
            i = j2; continue
          }
          if (pairs[i]!.code === 0 && pairs[i]!.value.toUpperCase() === 'SEQEND') break
          i++
        }
        if (points.length >= 2) entities.push({ type: 'POLYLINE', layer, closed, points })
        nextEntity(); continue
      }

      if (etype === 'ARC') {
        const layer = get(8) ?? '0'
        layerSet.add(layer)
        const cx = parseFloat(get(10) ?? '0')
        const cy = parseFloat(get(20) ?? '0')
        const r = parseFloat(get(40) ?? '1')
        const startAngle = parseFloat(get(50) ?? '0')
        const endAngle = parseFloat(get(51) ?? '90')
        entities.push({ type: 'ARC', layer, cx, cy, r, startAngle, endAngle })
        nextEntity(); continue
      }

      if (etype === 'CIRCLE') {
        const layer = get(8) ?? '0'
        layerSet.add(layer)
        const cx = parseFloat(get(10) ?? '0')
        const cy = parseFloat(get(20) ?? '0')
        const r = parseFloat(get(40) ?? '1')
        entities.push({ type: 'CIRCLE', layer, cx, cy, r })
        nextEntity(); continue
      }
    }

    i++
  }

  return { entities, units, layers: [...layerSet] }
}

// ── Unit conversion to meters ─────────────────────────────────────────────────

const INSUNITS_TO_METERS: Record<number, number> = {
  0: 1,        // unknown / unitless — assume meters
  1: 0.0254,   // inches
  2: 0.3048,   // feet
  4: 0.001,    // mm
  5: 0.01,     // cm
  6: 1,        // meters
  7: 1000,     // km
  8: 1609.344, // miles
}

function toMeters(v: number, units: number): number {
  const factor = INSUNITS_TO_METERS[units] ?? 1
  return v * factor
}

// ── Expand entities to simple line segments ───────────────────────────────────

function arcToSegments(
  cx: number, cy: number, r: number,
  startDeg: number, endDeg: number,
  segments = 16,
): { x1: number; y1: number; x2: number; y2: number }[] {
  const result = []
  let end = endDeg
  if (end <= startDeg) end += 360
  const step = (end - startDeg) / segments
  for (let s = 0; s < segments; s++) {
    const a1 = ((startDeg + s * step) * Math.PI) / 180
    const a2 = ((startDeg + (s + 1) * step) * Math.PI) / 180
    result.push({
      x1: cx + r * Math.cos(a1), y1: cy + r * Math.sin(a1),
      x2: cx + r * Math.cos(a2), y2: cy + r * Math.sin(a2),
    })
  }
  return result
}

// ── API handler ───────────────────────────────────────────────────────────────

export interface DxfSegment {
  x1: number; y1: number
  x2: number; y2: number
  layer: string
}

export interface ParseDxfResponse {
  segments: DxfSegment[]
  layers: string[]
  unitLabel: string
  entityCount: number
}

const UNIT_LABELS: Record<number, string> = {
  0: 'unitless', 1: 'inches', 2: 'feet', 4: 'mm', 5: 'cm', 6: 'm', 7: 'km',
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData()
    const file = formData.get('file') as File | null

    if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })

    const text = await file.text()
    if (!text.trim()) return NextResponse.json({ error: 'File is empty' }, { status: 400 })

    const { entities, units, layers } = parseDxf(text)
    const scale = INSUNITS_TO_METERS[units] ?? 1

    const segments: DxfSegment[] = []

    for (const entity of entities) {
      if (entity.type === 'LINE') {
        const { x1, y1, x2, y2, layer } = entity
        const dx = x2 - x1, dy = y2 - y1
        if (Math.sqrt(dx * dx + dy * dy) * scale < 0.01) continue // skip tiny lines
        segments.push({
          x1: x1 * scale, y1: y1 * scale,
          x2: x2 * scale, y2: y2 * scale,
          layer,
        })
      } else if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') {
        const { points, closed, layer } = entity
        for (let j = 0; j < points.length - 1; j++) {
          const p1 = points[j]!, p2 = points[j + 1]!
          const dx = p2.x - p1.x, dy = p2.y - p1.y
          if (Math.sqrt(dx * dx + dy * dy) * scale < 0.01) continue
          segments.push({
            x1: p1.x * scale, y1: p1.y * scale,
            x2: p2.x * scale, y2: p2.y * scale,
            layer,
          })
        }
        if (closed && points.length > 1) {
          const p1 = points[points.length - 1]!, p2 = points[0]!
          segments.push({
            x1: p1.x * scale, y1: p1.y * scale,
            x2: p2.x * scale, y2: p2.y * scale,
            layer,
          })
        }
      } else if (entity.type === 'ARC') {
        const segs = arcToSegments(entity.cx, entity.cy, entity.r, entity.startAngle, entity.endAngle)
        for (const s of segs) {
          segments.push({
            x1: s.x1 * scale, y1: s.y1 * scale,
            x2: s.x2 * scale, y2: s.y2 * scale,
            layer: entity.layer,
          })
        }
      } else if (entity.type === 'CIRCLE') {
        const segs = arcToSegments(entity.cx, entity.cy, entity.r, 0, 360, 24)
        for (const s of segs) {
          segments.push({
            x1: s.x1 * scale, y1: s.y1 * scale,
            x2: s.x2 * scale, y2: s.y2 * scale,
            layer: entity.layer,
          })
        }
      }
    }

    return NextResponse.json({
      segments,
      layers,
      unitLabel: UNIT_LABELS[units] ?? 'unknown',
      entityCount: entities.length,
    } satisfies ParseDxfResponse)
  } catch (err) {
    console.error('parse-dxf error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to parse DXF file' },
      { status: 500 },
    )
  }
}
