import { generateId, SteelBeamNode, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { sfxEmitter } from '../../../lib/sfx-bus'
import useEditor from '../../../store/use-editor'

export type BeamPlanPoint = [number, number] // XZ

const BEAM_MIN_LENGTH = 0.1
const DEFAULT_BEAM_Y = 0 // placed on the floor by default

// ── Geometry helpers ──────────────────────────────────────────────────────────

export function beamEndpoints(beam: SteelBeamNode): {
  start: [number, number, number]
  end: [number, number, number]
} {
  const [cx, cy, cz] = beam.position
  const half = beam.length / 2
  const dx = Math.sin(beam.rotationY) * half
  const dz = Math.cos(beam.rotationY) * half
  return {
    start: [cx - dx, cy, cz - dz],
    end: [cx + dx, cy, cz + dz],
  }
}

export function beamFromEndpoints(
  start: BeamPlanPoint,
  end: BeamPlanPoint,
  y = DEFAULT_BEAM_Y,
): Pick<SteelBeamNode, 'position' | 'rotationY' | 'length'> {
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.sqrt(dx * dx + dz * dz)
  return {
    position: [(start[0] + end[0]) / 2, y, (start[1] + end[1]) / 2],
    rotationY: Math.atan2(dx, dz),
    length,
  }
}

// ── Snapping ──────────────────────────────────────────────────────────────────

function snapToGrid(value: number, step: number): number {
  return Math.round(value / step) * step
}

export function snapBeamPoint(
  point: BeamPlanPoint,
  angleSnapStart?: BeamPlanPoint,
  angleSnap = true,
): BeamPlanPoint {
  const step = useEditor.getState().gridSnapStep
  let snapped: BeamPlanPoint = [snapToGrid(point[0], step), snapToGrid(point[1], step)]

  if (angleSnapStart && angleSnap) {
    const dx = snapped[0] - angleSnapStart[0]
    const dz = snapped[1] - angleSnapStart[1]
    const angle = Math.atan2(dx, dz)
    const snap = Math.PI / 4 // 45°
    const snappedAngle = Math.round(angle / snap) * snap
    const dist = Math.sqrt(dx * dx + dz * dz)
    snapped = [
      angleSnapStart[0] + Math.sin(snappedAngle) * dist,
      angleSnapStart[1] + Math.cos(snappedAngle) * dist,
    ]
    // Re-apply grid snap to the angle-snapped point
    snapped = [snapToGrid(snapped[0], step), snapToGrid(snapped[1], step)]
  }

  return snapped
}

// ── Node creation ─────────────────────────────────────────────────────────────

export function createBeamOnCurrentLevel(
  start: BeamPlanPoint,
  end: BeamPlanPoint,
): SteelBeamNode | null {
  const currentLevelId = useViewer.getState().selection.levelId
  const { createNode, nodes } = useScene.getState()

  if (!currentLevelId) return null

  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  if (dx * dx + dz * dz < BEAM_MIN_LENGTH * BEAM_MIN_LENGTH) return null

  const beamCount = Object.values(nodes).filter((n) => n?.type === 'steel-beam').length

  const { position, rotationY, length } = beamFromEndpoints(start, end)

  const beam = SteelBeamNode.parse({
    id: generateId('steel-beam'),
    type: 'steel-beam',
    parentId: currentLevelId,
    label: `Beam ${beamCount + 1}`,
    beamType: 'I-beam',
    length,
    position,
    rotationY,
    color: '#8a9ba8',
  })

  createNode(beam, currentLevelId as SteelBeamNode['id'])
  sfxEmitter.emit('sfx:structure-build')

  return beam
}
