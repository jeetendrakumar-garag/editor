import { emitter, type GridEvent } from '@pascal-app/core'
import { useEffect, useRef } from 'react'
import { BoxGeometry, type Group, type Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { markToolCancelConsumed } from '../../../hooks/use-keyboard'
import { EDITOR_LAYER } from '../../../lib/constants'
import { CursorSphere } from '../shared/cursor-sphere'
import { type BeamPlanPoint, createBeamOnCurrentLevel, snapBeamPoint } from './beam-drafting'

const PREVIEW_COLOR = '#f59e0b'
const PREVIEW_HEIGHT = 0.3
const PREVIEW_WIDTH = 0.2

export const BeamTool: React.FC = () => {
  const cursorRef = useRef<Group>(null)
  const previewRef = useRef<Mesh>(null!)
  const startPoint = useRef(new Vector3())
  const buildingState = useRef(0)
  const shiftPressed = useRef(false)

  useEffect(() => {
    const onGridMove = (event: GridEvent) => {
      if (!(cursorRef.current && previewRef.current)) return
      const raw: BeamPlanPoint = [event.localPosition[0], event.localPosition[2]]
      const snapped = snapBeamPoint(
        raw,
        buildingState.current === 1
          ? [startPoint.current.x, startPoint.current.z]
          : undefined,
        !shiftPressed.current,
      )

      cursorRef.current.position.set(snapped[0], event.localPosition[1], snapped[1])

      if (buildingState.current === 1) {
        const dx = snapped[0] - startPoint.current.x
        const dz = snapped[1] - startPoint.current.z
        const length = Math.sqrt(dx * dx + dz * dz)
        if (length > 0.01) {
          previewRef.current.visible = true
          previewRef.current.scale.set(length, 1, 1)
          const cx = (startPoint.current.x + snapped[0]) / 2
          const cz = (startPoint.current.z + snapped[1]) / 2
          previewRef.current.position.set(cx, event.localPosition[1] + PREVIEW_HEIGHT / 2, cz)
          previewRef.current.rotation.y = -Math.atan2(dz, dx)
        } else {
          previewRef.current.visible = false
        }
      }
    }

    const onGridClick = (event: GridEvent) => {
      const raw: BeamPlanPoint = [event.localPosition[0], event.localPosition[2]]
      const snapped = snapBeamPoint(
        raw,
        buildingState.current === 1
          ? [startPoint.current.x, startPoint.current.z]
          : undefined,
        !shiftPressed.current,
      )

      if (buildingState.current === 0) {
        startPoint.current.set(snapped[0], event.localPosition[1], snapped[1])
        buildingState.current = 1
      } else {
        createBeamOnCurrentLevel(
          [startPoint.current.x, startPoint.current.z],
          snapped,
        )
        previewRef.current.visible = false
        buildingState.current = 0
      }
    }

    const onCancel = () => {
      if (buildingState.current === 1) {
        markToolCancelConsumed()
        buildingState.current = 0
        previewRef.current.visible = false
      }
    }

    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Shift') shiftPressed.current = true }
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === 'Shift') shiftPressed.current = false }

    emitter.on('grid:move', onGridMove)
    emitter.on('grid:click', onGridClick)
    emitter.on('tool:cancel', onCancel)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      emitter.off('grid:move', onGridMove)
      emitter.off('grid:click', onGridClick)
      emitter.off('tool:cancel', onCancel)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  return (
    <group>
      <CursorSphere ref={cursorRef} />
      {/* Preview bar — scaled along X, rotated to match direction */}
      <mesh layers={EDITOR_LAYER} ref={previewRef} renderOrder={1} visible={false}>
        <boxGeometry args={[1, PREVIEW_HEIGHT, PREVIEW_WIDTH]} />
        <meshBasicMaterial color={PREVIEW_COLOR} depthTest={false} opacity={0.55} transparent />
      </mesh>
    </group>
  )
}
