'use client'

import {
  type AnyNode,
  type AnyNodeId,
  type SteelBeamNode,
  type SteelBeamTypeValue as SteelBeamType,
  useScene,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { Move } from 'lucide-react'
import { useCallback } from 'react'
import { sfxEmitter } from '../../../lib/sfx-bus'
import useEditor from '../../../store/use-editor'
import { beamFromEndpoints, beamEndpoints } from '../../tools/beam/beam-drafting'
import { ActionButton, ActionGroup } from '../controls/action-button'
import { PanelSection } from '../controls/panel-section'
import { SegmentedControl } from '../controls/segmented-control'
import { SliderControl } from '../controls/slider-control'
import { PanelWrapper } from './panel-wrapper'

const BEAM_TYPE_OPTIONS: { label: string; value: SteelBeamType }[] = [
  { label: 'I', value: 'I-beam' },
  { label: 'H', value: 'H-beam' },
  { label: 'C', value: 'C-channel' },
  { label: 'T', value: 'T-section' },
  { label: 'L', value: 'L-angle' },
  { label: 'HSS□', value: 'HSS-rect' },
  { label: 'HSS■', value: 'HSS-square' },
  { label: 'HSS○', value: 'HSS-round' },
]

const FLANGE_TYPES = new Set<SteelBeamType>(['I-beam', 'H-beam', 'T-section'])
const CHANNEL_TYPES = new Set<SteelBeamType>(['C-channel', 'Z-purlin', 'C-purlin'])
const ANGLE_TYPES = new Set<SteelBeamType>(['L-angle'])
const HSS_RECT_TYPES = new Set<SteelBeamType>(['HSS-rect', 'HSS-square'])
const HSS_ROUND_TYPES = new Set<SteelBeamType>(['HSS-round'])

export function SteelBeamPanel() {
  const selectedId = useViewer((s) => s.selection.selectedIds[0])
  const selectedCount = useViewer((s) => s.selection.selectedIds.length)
  const setSelection = useViewer((s) => s.setSelection)
  const updateNode = useScene((s) => s.updateNode)
  const setMovingNode = useEditor((s) => s.setMovingNode)

  const node = useScene((s) =>
    selectedId ? (s.nodes[selectedId as AnyNode['id']] as SteelBeamNode | undefined) : undefined,
  )

  const handleUpdate = useCallback(
    (updates: Partial<SteelBeamNode>) => {
      if (!selectedId) return
      updateNode(selectedId as AnyNodeId, updates)
      useScene.getState().dirtyNodes.add(selectedId as AnyNodeId)
    },
    [selectedId, updateNode],
  )

  const handleUpdateLength = useCallback(
    (newLength: number) => {
      if (!node || newLength <= 0.1) return
      const eps = beamEndpoints(node)
      const start: [number, number] = [eps.start[0], eps.start[2]]
      const end: [number, number] = [eps.end[0], eps.end[2]]
      const dx = end[0] - start[0]
      const dz = end[1] - start[1]
      const cur = Math.sqrt(dx * dx + dz * dz)
      if (cur === 0) {
        handleUpdate({ length: newLength })
        return
      }
      const scale = newLength / cur
      const newEnd: [number, number] = [
        start[0] + dx * scale,
        start[1] + dz * scale,
      ]
      const { position, rotationY, length } = beamFromEndpoints(start, newEnd, node.position[1])
      handleUpdate({ position, rotationY, length })
    },
    [node, handleUpdate],
  )

  const handleClose = useCallback(() => {
    setSelection({ selectedIds: [] })
  }, [setSelection])

  const handleMove = useCallback(() => {
    if (!node) return
    sfxEmitter.emit('sfx:item-pick')
    setMovingNode(node)
    setSelection({ selectedIds: [] })
  }, [node, setMovingNode, setSelection])

  if (!(node && node.type === 'steel-beam' && selectedId && selectedCount === 1)) return null

  const beamType = node.beamType
  const showFlange = FLANGE_TYPES.has(beamType)
  const showChannel = CHANNEL_TYPES.has(beamType)
  const showAngle = ANGLE_TYPES.has(beamType)
  const showHssRect = HSS_RECT_TYPES.has(beamType)
  const showHssRound = HSS_ROUND_TYPES.has(beamType)
  const showWallThickness = showHssRect || showHssRound || showChannel

  return (
    <PanelWrapper
      icon="/icons/build.png"
      onClose={handleClose}
      title={node.label || 'Steel Beam'}
      width={300}
    >
      <PanelSection title="Type">
        <SegmentedControl
          onChange={(value) => handleUpdate({ beamType: value as SteelBeamType })}
          options={BEAM_TYPE_OPTIONS}
          value={node.beamType}
        />
      </PanelSection>

      <PanelSection title="Dimensions">
        <SliderControl
          label="Length"
          max={30}
          min={0.1}
          onChange={handleUpdateLength}
          precision={2}
          step={0.05}
          unit="m"
          value={Math.round(node.length * 100) / 100}
        />
        <SliderControl
          label="Elevation"
          max={20}
          min={-5}
          onChange={(v) =>
            handleUpdate({ position: [node.position[0], v, node.position[2]] })
          }
          precision={2}
          step={0.05}
          unit="m"
          value={node.position[1]}
        />

        {showFlange && (
          <>
            <SliderControl
              label="Flange W"
              max={0.5}
              min={0.05}
              onChange={(v) => handleUpdate({ flangeWidth: v })}
              precision={3}
              step={0.005}
              unit="m"
              value={node.flangeWidth}
            />
            <SliderControl
              label="Web H"
              max={0.8}
              min={0.05}
              onChange={(v) => handleUpdate({ webHeight: v })}
              precision={3}
              step={0.005}
              unit="m"
              value={node.webHeight}
            />
            <SliderControl
              label="Flange T"
              max={0.05}
              min={0.005}
              onChange={(v) => handleUpdate({ flangeThickness: v })}
              precision={4}
              step={0.001}
              unit="m"
              value={node.flangeThickness}
            />
            <SliderControl
              label="Web T"
              max={0.03}
              min={0.003}
              onChange={(v) => handleUpdate({ webThickness: v })}
              precision={4}
              step={0.001}
              unit="m"
              value={node.webThickness}
            />
          </>
        )}

        {showAngle && (
          <>
            <SliderControl
              label="Leg A"
              max={0.3}
              min={0.02}
              onChange={(v) => handleUpdate({ legA: v })}
              precision={3}
              step={0.005}
              unit="m"
              value={node.legA}
            />
            <SliderControl
              label="Leg B"
              max={0.3}
              min={0.02}
              onChange={(v) => handleUpdate({ legB: v })}
              precision={3}
              step={0.005}
              unit="m"
              value={node.legB}
            />
            <SliderControl
              label="Thickness"
              max={0.03}
              min={0.003}
              onChange={(v) => handleUpdate({ legThickness: v })}
              precision={4}
              step={0.001}
              unit="m"
              value={node.legThickness}
            />
          </>
        )}

        {showHssRect && (
          <>
            <SliderControl
              label="Width"
              max={0.4}
              min={0.03}
              onChange={(v) => handleUpdate({ hssWidth: v })}
              precision={3}
              step={0.005}
              unit="m"
              value={node.hssWidth}
            />
            <SliderControl
              label="Height"
              max={0.4}
              min={0.03}
              onChange={(v) => handleUpdate({ hssHeight: v })}
              precision={3}
              step={0.005}
              unit="m"
              value={node.hssHeight}
            />
          </>
        )}

        {showHssRound && (
          <SliderControl
            label="Diameter"
            max={0.4}
            min={0.02}
            onChange={(v) => handleUpdate({ diameter: v })}
            precision={3}
            step={0.005}
            unit="m"
            value={node.diameter}
          />
        )}

        {showWallThickness && (
          <SliderControl
            label="Wall T"
            max={0.02}
            min={0.002}
            onChange={(v) => handleUpdate({ wallThickness: v })}
            precision={4}
            step={0.001}
            unit="m"
            value={node.wallThickness}
          />
        )}
      </PanelSection>

      <PanelSection title="Appearance">
        <div className="flex items-center gap-2 text-sm">
          <label className="min-w-[80px] text-muted-foreground">Color</label>
          <input
            className="h-8 w-12 cursor-pointer rounded border border-border bg-transparent"
            onChange={(e) => handleUpdate({ color: e.target.value })}
            type="color"
            value={node.color}
          />
          <span className="font-mono text-xs text-muted-foreground">{node.color}</span>
        </div>
      </PanelSection>

      <PanelSection title="Actions">
        <ActionGroup>
          <ActionButton icon={<Move className="h-3.5 w-3.5" />} label="Move" onClick={handleMove} />
        </ActionGroup>
      </PanelSection>
    </PanelWrapper>
  )
}
