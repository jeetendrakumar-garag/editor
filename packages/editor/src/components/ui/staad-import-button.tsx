'use client'

import {
  generateId,
  parseStaadFile,
  type SteelBeamNode,
  SteelBeamNode as SteelBeamNodeSchema,
  useScene,
  type AnyNodeId,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { Upload } from 'lucide-react'
import { useRef } from 'react'
import { sfxEmitter } from '../../lib/sfx-bus'
import { Tooltip, TooltipContent, TooltipTrigger } from './primitives/tooltip'

// ── 3D endpoint → SteelBeamNode transform fields ─────────────────────────────

function beamTransformFrom3D(
  start: [number, number, number],
  end: [number, number, number],
): Pick<SteelBeamNode, 'position' | 'rotationX' | 'rotationY' | 'length'> {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const dz = end[2] - start[2]
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const hd = Math.sqrt(dx * dx + dz * dz) // horizontal distance

  return {
    position: [
      (start[0] + end[0]) / 2,
      (start[1] + end[1]) / 2,
      (start[2] + end[2]) / 2,
    ],
    rotationY: Math.atan2(dx, dz),
    // tilt away from horizontal (negative because beam extrudes along +Z,
    // and we need to pitch up when dy > 0)
    rotationX: Math.atan2(-dy, hd),
    length,
  }
}

// ── Component ─────────────────────────────────────────────────────────────────

const TOOLBAR_BTN =
  'flex items-center justify-center w-8 text-muted-foreground/80 transition-colors hover:bg-white/8 hover:text-foreground/90'

export function StaadImportButton() {
  const inputRef = useRef<HTMLInputElement>(null)

  const handleClick = () => {
    inputRef.current?.click()
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!inputRef.current) return
    // Reset so the same file can be re-selected
    inputRef.current.value = ''
    if (!file) return

    const levelId = useViewer.getState().selection.levelId
    if (!levelId) {
      alert('Select a floor level before importing STAAD data.')
      return
    }

    let content: string
    try {
      content = await file.text()
    } catch {
      alert('Could not read the file.')
      return
    }

    const { beams, totalMembers, warnings } = parseStaadFile(content)

    if (totalMembers === 0) {
      alert('No members found in the STAAD file. Make sure it contains MEMBER INCIDENCES and JOINT COORDINATES sections.')
      return
    }

    if (warnings.length > 0) {
      console.warn('[STAAD import] Warnings:', warnings)
    }

    const { createNode, nodes } = useScene.getState()
    const existingBeamCount = Object.values(nodes).filter((n) => n?.type === 'steel-beam').length

    let created = 0
    for (const b of beams) {
      const dx = b.end[0] - b.start[0]
      const dy = b.end[1] - b.start[1]
      const dz = b.end[2] - b.start[2]
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (length < 0.01) continue // skip zero-length members

      const transform = beamTransformFrom3D(b.start, b.end)

      try {
        const beam = SteelBeamNodeSchema.parse({
          id: generateId('steel-beam'),
          type: 'steel-beam',
          parentId: levelId,
          label: `${b.sectionName} (${b.memberId})`,
          beamType: b.beamType,
          length: transform.length,
          position: transform.position,
          rotationX: transform.rotationX,
          rotationY: transform.rotationY,
          rotationZ: 0,
          // Cross-section dimensions from the section name
          ...(b.dims.flangeWidth !== undefined && { flangeWidth: b.dims.flangeWidth }),
          ...(b.dims.webHeight !== undefined && { webHeight: b.dims.webHeight }),
          ...(b.dims.flangeThickness !== undefined && { flangeThickness: b.dims.flangeThickness }),
          ...(b.dims.webThickness !== undefined && { webThickness: b.dims.webThickness }),
          ...(b.dims.hssWidth !== undefined && { hssWidth: b.dims.hssWidth }),
          ...(b.dims.hssHeight !== undefined && { hssHeight: b.dims.hssHeight }),
          ...(b.dims.wallThickness !== undefined && { wallThickness: b.dims.wallThickness }),
          ...(b.dims.diameter !== undefined && { diameter: b.dims.diameter }),
          ...(b.dims.legA !== undefined && { legA: b.dims.legA }),
          ...(b.dims.legB !== undefined && { legB: b.dims.legB }),
          ...(b.dims.legThickness !== undefined && { legThickness: b.dims.legThickness }),
          color: '#8a9ba8',
        })
        createNode(beam, levelId as AnyNodeId)
        created++
      } catch (err) {
        console.warn(`[STAAD import] Failed to create member ${b.memberId}:`, err)
      }
    }

    if (created > 0) {
      sfxEmitter.emit('sfx:structure-build')
      console.info(`[STAAD import] Created ${created} of ${totalMembers} members.`)
    } else {
      alert('No valid members could be imported.')
    }
  }

  return (
    <>
      <input
        accept=".std,.STD,.gta,.GTA"
        onChange={handleFileChange}
        ref={inputRef}
        style={{ display: 'none' }}
        type="file"
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className={TOOLBAR_BTN}
            onClick={handleClick}
            title="Import STAAD.Pro file"
            type="button"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">Import STAAD.Pro (.std)</TooltipContent>
      </Tooltip>
    </>
  )
}
