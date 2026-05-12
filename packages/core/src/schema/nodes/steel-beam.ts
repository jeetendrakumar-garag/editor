import { z } from 'zod'
import { BaseNode, nodeType, objectId } from '../base'

export const SteelBeamType = z.enum([
  'I-beam',
  'H-beam',
  'C-channel',
  'T-section',
  'L-angle',
  'HSS-rect',
  'HSS-square',
  'HSS-round',
  'Z-purlin',
  'C-purlin',
])

export type SteelBeamType = z.infer<typeof SteelBeamType>

export const SteelBeamNode = BaseNode.extend({
  id: objectId('steel-beam'),
  type: nodeType('steel-beam'),
  label: z.string().optional(),
  beamType: SteelBeamType.default('I-beam'),

  // Length along local Z axis (meters)
  length: z.number().default(6),

  // I / H / C / T / Z / C-purlin dimensions
  flangeWidth: z.number().default(0.2),
  webHeight: z.number().default(0.3),
  flangeThickness: z.number().default(0.015),
  webThickness: z.number().default(0.010),

  // L-angle legs (legA = vertical, legB = horizontal)
  legA: z.number().default(0.1),
  legB: z.number().default(0.1),
  legThickness: z.number().default(0.010),

  // HSS (hollow sections)
  wallThickness: z.number().default(0.006),
  diameter: z.number().default(0.1),   // HSS-round only
  hssWidth: z.number().default(0.15),  // HSS-rect width
  hssHeight: z.number().default(0.1),  // HSS-rect height

  // Transform
  position: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  // Full XYZ rotation (radians) — beams need all three axes
  rotationX: z.number().default(0),
  rotationY: z.number().default(0),
  rotationZ: z.number().default(0),

  // Visual
  color: z.string().default('#8a9ba8'),
})

export type SteelBeamNode = z.infer<typeof SteelBeamNode>
