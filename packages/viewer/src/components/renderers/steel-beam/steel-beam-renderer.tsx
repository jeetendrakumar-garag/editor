'use client'

import { type AnyNodeId, type SteelBeamNode, useRegistry, useScene } from '@pascal-app/core'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useNodeEvents } from '../../../hooks/use-node-events'

export const SteelBeamRenderer = ({ node }: { node: SteelBeamNode }) => {
  const ref = useRef<THREE.Mesh>(null!)

  useRegistry(node.id, 'steel-beam', ref)

  // Mark dirty on mount and whenever geometry-relevant node properties change.
  // Using a string key avoids re-running on every unrelated re-render while
  // still catching dimension, position, and rotation edits from the panel.
  const geometryKey = `${node.beamType}|${node.length}|${node.flangeWidth}|${node.webHeight}|${node.flangeThickness}|${node.webThickness}|${node.legA}|${node.legB}|${node.legThickness}|${node.wallThickness}|${node.diameter}|${node.hssWidth}|${node.hssHeight}|${node.position[0]}|${node.position[1]}|${node.position[2]}|${node.rotationY}`

  useLayoutEffect(() => {
    useScene.getState().markDirty(node.id as AnyNodeId)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometryKey])

  const handlers = useNodeEvents(node, 'steel-beam')

  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: node.color,
        roughness: 0.4,
        metalness: 0.7,
        side: THREE.DoubleSide,
      }),
    [node.color],
  )

  const placeholderGeometry = useMemo(() => new THREE.BufferGeometry(), [])

  return (
    <mesh
      geometry={placeholderGeometry}
      material={material}
      position={node.position}
      rotation={[node.rotationX, node.rotationY, node.rotationZ]}
      ref={ref}
      visible={node.visible}
      {...handlers}
    />
  )
}
