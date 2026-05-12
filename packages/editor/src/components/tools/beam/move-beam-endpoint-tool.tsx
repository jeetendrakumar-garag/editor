'use client'

import {
  type AnyNodeId,
  emitter,
  type GridEvent,
  pauseSceneHistory,
  resumeSceneHistory,
  useScene,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { useCallback, useEffect, useRef, useState } from 'react'
import { markToolCancelConsumed } from '../../../hooks/use-keyboard'
import { sfxEmitter } from '../../../lib/sfx-bus'
import useEditor, { type MovingBeamEndpoint } from '../../../store/use-editor'
import { CursorSphere } from '../shared/cursor-sphere'
import { beamEndpoints, beamFromEndpoints, snapBeamPoint, type BeamPlanPoint } from './beam-drafting'

export const MoveBeamEndpointTool: React.FC<{ target: MovingBeamEndpoint }> = ({ target }) => {
  const activatedAtRef = useRef<number>(Date.now())
  const shiftPressedRef = useRef(false)
  const nodeIdRef = useRef(target.beam.id)

  const endpoints = beamEndpoints(target.beam)
  const fixedPoint = useRef<BeamPlanPoint>(
    target.endpoint === 'start'
      ? [endpoints.end[0], endpoints.end[2]]
      : [endpoints.start[0], endpoints.start[2]],
  )
  const originalBeam = useRef({ ...target.beam })
  const previewRef = useRef<{ start: BeamPlanPoint; end: BeamPlanPoint } | null>(null)

  const [cursorLocalPos, setCursorLocalPos] = useState<[number, number, number]>(() => {
    const pt = target.endpoint === 'start' ? endpoints.start : endpoints.end
    return [pt[0], pt[1], pt[2]]
  })

  const exitMoveMode = useCallback(() => {
    useEditor.getState().setMovingBeamEndpoint(null)
  }, [])

  useEffect(() => {
    const nodeId = nodeIdRef.current
    const fixed = fixedPoint.current
    const orig = originalBeam.current

    pauseSceneHistory(useScene)
    let wasCommitted = false

    const applyPreview = (moving: BeamPlanPoint) => {
      const start = target.endpoint === 'start' ? moving : fixed
      const end = target.endpoint === 'end' ? moving : fixed
      previewRef.current = { start, end }
      setCursorLocalPos([moving[0], orig.position[1], moving[1]])

      const { position, rotationY, length } = beamFromEndpoints(start, end, orig.position[1])
      useScene.getState().updateNode(nodeId as AnyNodeId, { position, rotationY, length })
      useScene.getState().markDirty(nodeId as AnyNodeId)
    }

    const restoreOriginal = () => {
      useScene.getState().updateNode(nodeId as AnyNodeId, {
        position: orig.position,
        rotationY: orig.rotationY,
        length: orig.length,
      })
      useScene.getState().markDirty(nodeId as AnyNodeId)
    }

    const onGridMove = (event: GridEvent) => {
      const raw: BeamPlanPoint = [event.localPosition[0], event.localPosition[2]]
      const snapped = snapBeamPoint(raw, fixed, !shiftPressedRef.current)
      applyPreview(snapped)
    }

    const onGridClick = (event: GridEvent) => {
      if (Date.now() - activatedAtRef.current < 150) {
        event.nativeEvent?.stopPropagation?.()
        return
      }

      const preview = previewRef.current
      if (preview) {
        const dx = preview.end[0] - preview.start[0]
        const dz = preview.end[1] - preview.start[1]
        const lengthSq = dx * dx + dz * dz
        if (lengthSq > 0.01) {
          wasCommitted = true
          const { position, rotationY, length } = beamFromEndpoints(
            preview.start,
            preview.end,
            orig.position[1],
          )
          restoreOriginal()
          resumeSceneHistory(useScene)
          useScene.getState().updateNode(nodeId as AnyNodeId, { position, rotationY, length })
          useScene.getState().markDirty(nodeId as AnyNodeId)
          pauseSceneHistory(useScene)
          sfxEmitter.emit('sfx:item-place')
        }
      }

      useViewer.getState().setSelection({ selectedIds: [nodeId] })
      exitMoveMode()
      event.nativeEvent?.stopPropagation?.()
    }

    const onCancel = () => {
      restoreOriginal()
      useViewer.getState().setSelection({ selectedIds: [nodeId] })
      resumeSceneHistory(useScene)
      markToolCancelConsumed()
      exitMoveMode()
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftPressedRef.current = true
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftPressedRef.current = false
    }
    const onBlur = () => { shiftPressedRef.current = false }

    emitter.on('grid:move', onGridMove)
    emitter.on('grid:click', onGridClick)
    emitter.on('tool:cancel', onCancel)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)

    return () => {
      if (!wasCommitted) restoreOriginal()
      resumeSceneHistory(useScene)
      emitter.off('grid:move', onGridMove)
      emitter.off('grid:click', onGridClick)
      emitter.off('tool:cancel', onCancel)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [exitMoveMode, target])

  return <CursorSphere position={cursorLocalPos} showTooltip={false} />
}
