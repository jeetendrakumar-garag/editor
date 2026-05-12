import { useFrame } from '@react-three/fiber'
import { useEffect } from 'react'
import * as THREE from 'three'
import { sceneRegistry } from '../../hooks/scene-registry/scene-registry'
import type { AnyNodeId, SteelBeamNode } from '../../schema'
import useScene from '../../store/use-scene'

// ============================================================================
// STEEL BEAM SYSTEM
// ============================================================================

export const SteelBeamSystem = () => {
  // On mount (new canvas / preview mode), mark every steel-beam node dirty so
  // geometry gets rebuilt from current scene state regardless of prior dirty state.
  useEffect(() => {
    const nodes = useScene.getState().nodes
    for (const [id, node] of Object.entries(nodes)) {
      if (node?.type === 'steel-beam') {
        useScene.getState().markDirty(id as AnyNodeId)
      }
    }
  }, [])

  useFrame(() => {
    const dirtyNodes = useScene.getState().dirtyNodes
    if (dirtyNodes.size === 0) return

    const nodes = useScene.getState().nodes
    dirtyNodes.forEach((id) => {
      const node = nodes[id]
      if (!node || node.type !== 'steel-beam') return

      const mesh = sceneRegistry.nodes.get(id) as THREE.Mesh
      if (mesh) {
        updateSteelBeamGeometry(node as SteelBeamNode, mesh)
        useScene.getState().clearDirty(id as AnyNodeId)
      }
    })
  })

  return null
}

// ============================================================================
// GEOMETRY UPDATE
// ============================================================================

function updateSteelBeamGeometry(node: SteelBeamNode, mesh: THREE.Mesh) {
  const newGeo = generateSteelBeamGeometry(node)
  mesh.geometry.dispose()
  mesh.geometry = newGeo
  mesh.position.set(...node.position)
  mesh.rotation.set(node.rotationX, node.rotationY, node.rotationZ)
}

export function generateSteelBeamGeometry(node: SteelBeamNode): THREE.BufferGeometry {
  const shape = buildCrossSection(node)
  if (!shape) return new THREE.BufferGeometry()

  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth: node.length,
    bevelEnabled: false,
  })

  // Center the geometry on the local origin
  geo.translate(-getCrossSectionCenterX(node), -getCrossSectionCenterY(node), -node.length / 2)
  geo.computeVertexNormals()
  return geo
}

// ============================================================================
// CROSS-SECTION PROFILES
// All shapes are drawn in the XY plane; ExtrudeGeometry extrudes along +Z.
// ============================================================================

function buildCrossSection(node: SteelBeamNode): THREE.Shape | null {
  const { flangeWidth: fw, webHeight: H, flangeThickness: ft, webThickness: wt } = node

  switch (node.beamType) {
    case 'I-beam':
    case 'H-beam': {
      // Double-T profile, symmetric about X axis
      const hw = wt / 2
      const hf = fw / 2
      const s = new THREE.Shape()
      s.moveTo(-hf, 0)
      s.lineTo(hf, 0)
      s.lineTo(hf, ft)
      s.lineTo(hw, ft)
      s.lineTo(hw, H - ft)
      s.lineTo(hf, H - ft)
      s.lineTo(hf, H)
      s.lineTo(-hf, H)
      s.lineTo(-hf, H - ft)
      s.lineTo(-hw, H - ft)
      s.lineTo(-hw, ft)
      s.lineTo(-hf, ft)
      s.closePath()
      return s
    }

    case 'C-channel': {
      // Web on left, flanges extend right
      const s = new THREE.Shape()
      s.moveTo(0, 0)
      s.lineTo(fw, 0)
      s.lineTo(fw, ft)
      s.lineTo(wt, ft)
      s.lineTo(wt, H - ft)
      s.lineTo(fw, H - ft)
      s.lineTo(fw, H)
      s.lineTo(0, H)
      s.closePath()
      return s
    }

    case 'T-section': {
      // Stem down, flange on top
      const hw = wt / 2
      const hf = fw / 2
      const s = new THREE.Shape()
      s.moveTo(-hw, 0)
      s.lineTo(hw, 0)
      s.lineTo(hw, H - ft)
      s.lineTo(hf, H - ft)
      s.lineTo(hf, H)
      s.lineTo(-hf, H)
      s.lineTo(-hf, H - ft)
      s.lineTo(-hw, H - ft)
      s.closePath()
      return s
    }

    case 'L-angle': {
      // Vertical leg A, horizontal leg B, uniform thickness
      const { legA, legB, legThickness: t } = node
      const s = new THREE.Shape()
      s.moveTo(0, 0)
      s.lineTo(legB, 0)
      s.lineTo(legB, t)
      s.lineTo(t, t)
      s.lineTo(t, legA)
      s.lineTo(0, legA)
      s.closePath()
      return s
    }

    case 'HSS-rect': {
      const { hssWidth: w, hssHeight: h, wallThickness: t } = node
      const outer = new THREE.Shape()
      outer.moveTo(0, 0)
      outer.lineTo(w, 0)
      outer.lineTo(w, h)
      outer.lineTo(0, h)
      outer.closePath()
      const inner = new THREE.Path()
      inner.moveTo(t, t)
      inner.lineTo(w - t, t)
      inner.lineTo(w - t, h - t)
      inner.lineTo(t, h - t)
      inner.closePath()
      outer.holes.push(inner)
      return outer
    }

    case 'HSS-square': {
      const { hssWidth: w, wallThickness: t } = node
      const outer = new THREE.Shape()
      outer.moveTo(0, 0)
      outer.lineTo(w, 0)
      outer.lineTo(w, w)
      outer.lineTo(0, w)
      outer.closePath()
      const inner = new THREE.Path()
      inner.moveTo(t, t)
      inner.lineTo(w - t, t)
      inner.lineTo(w - t, w - t)
      inner.lineTo(t, w - t)
      inner.closePath()
      outer.holes.push(inner)
      return outer
    }

    case 'HSS-round': {
      const r = node.diameter / 2
      const ri = Math.max(r - node.wallThickness, 0.001)
      const outer = new THREE.Shape()
      outer.absarc(0, 0, r, 0, Math.PI * 2, false)
      const inner = new THREE.Path()
      inner.absarc(0, 0, ri, 0, Math.PI * 2, true)
      outer.holes.push(inner)
      return outer
    }

    case 'Z-purlin': {
      // Z-section: bottom flange goes left, top flange goes right
      const hw = wt / 2
      const s = new THREE.Shape()
      s.moveTo(-fw, 0)          // bottom flange outer left
      s.lineTo(hw, 0)           // web bottom outer
      s.lineTo(hw, H)           // web top outer
      s.lineTo(fw + hw, H)      // top flange outer right
      s.lineTo(fw + hw, H - ft) // top flange inner
      s.lineTo(hw + wt, H - ft) // web-flange junction
      s.lineTo(hw + wt, ft)     // web bottom inner right
      s.lineTo(-fw + wt, ft)    // bottom flange inner
      s.lineTo(-fw + wt, 0)     // hmmm — close to start
      s.closePath()
      return s
    }

    case 'C-purlin': {
      // Lipped C-section: C-channel with short inward lips at flange tips
      const lipLen = Math.min(ft * 2, fw * 0.3)
      const s = new THREE.Shape()
      s.moveTo(0, 0)               // web bottom outer
      s.lineTo(fw, 0)              // bottom flange outer tip
      s.lineTo(fw, lipLen)         // bottom lip up
      s.lineTo(fw - lipLen, lipLen)// bottom lip inward end — actually go back
      s.lineTo(wt + lipLen, ft)    // inner bottom flange
      s.lineTo(wt, ft)             // web-flange junction bottom inner
      s.lineTo(wt, H - ft)         // web top inner
      s.lineTo(wt + lipLen, H - ft)// top flange inner
      s.lineTo(fw - lipLen, H - lipLen) // top lip inward
      s.lineTo(fw, H - lipLen)     // top lip outer
      s.lineTo(fw, H)              // top flange outer tip
      s.lineTo(0, H)               // web top outer
      s.closePath()
      return s
    }

    default:
      return null
  }
}

function getCrossSectionCenterX(node: SteelBeamNode): number {
  switch (node.beamType) {
    case 'L-angle':
      return node.legB / 2
    case 'HSS-rect':
      return node.hssWidth / 2
    case 'HSS-square':
      return node.hssWidth / 2
    case 'C-channel':
    case 'Z-purlin':
    case 'C-purlin':
      return node.flangeWidth / 2
    default:
      return 0
  }
}

function getCrossSectionCenterY(node: SteelBeamNode): number {
  switch (node.beamType) {
    case 'I-beam':
    case 'H-beam':
    case 'C-channel':
    case 'T-section':
    case 'Z-purlin':
    case 'C-purlin':
      return node.webHeight / 2
    case 'L-angle':
      return node.legA / 2
    case 'HSS-rect':
      return node.hssHeight / 2
    case 'HSS-square':
      return node.hssWidth / 2
    case 'HSS-round':
      return 0
    default:
      return 0
  }
}
