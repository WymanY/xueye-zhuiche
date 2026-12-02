import { CELL, STREET } from './constants'
import { hash } from './math'

export interface Rect {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface ConeSpec {
  id: string
  x: number
  z: number
}

export interface LampSpec {
  id: string
  x: number
  z: number
}

export interface PatchSpec {
  x: number
  z: number
  r: number
  kind: 0 | 1
  rot: number
}

/** Building footprint for one grid cell, or null for an open plaza. Pure. */
export function buildingRect(cx: number, cz: number): Rect | null {
  if (hash(cx, cz) < 0.055) return null
  const shrinkW = hash(cx + 17, cz) * 2.2
  const shrinkN = hash(cx, cz + 29) * 2.2
  const shrinkE = hash(cx - 3, cz + 8) * 1.5
  const shrinkS = hash(cx + 11, cz - 5) * 1.5
  const margin = STREET / 2
  const minX = cx * CELL + margin + shrinkW
  const minZ = cz * CELL + margin + shrinkN
  const maxX = (cx + 1) * CELL - margin - shrinkE
  const maxZ = (cz + 1) * CELL - margin - shrinkS
  if (maxX - minX < 9.5 || maxZ - minZ < 9.5) return null
  return { minX, maxX, minZ, maxZ }
}

export function circleHitsRect(x: number, z: number, r: number, rect: Rect): boolean {
  const cx = x < rect.minX ? rect.minX : x > rect.maxX ? rect.maxX : x
  const cz = z < rect.minZ ? rect.minZ : z > rect.maxZ ? rect.maxZ : z
  const dx = x - cx
  const dz = z - cz
  if (dx === 0 && dz === 0) return true
  return dx * dx + dz * dz < r * r
}

export function isBlocked(x: number, z: number, radius: number): boolean {
  const cx0 = Math.floor((x - radius) / CELL)
  const cx1 = Math.floor((x + radius) / CELL)
  const cz0 = Math.floor((z - radius) / CELL)
  const cz1 = Math.floor((z + radius) / CELL)
  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const rect = buildingRect(cx, cz)
      if (rect && circleHitsRect(x, z, radius, rect)) return true
    }
  }
  return false
}

function pushCone(out: ConeSpec[], cx: number, cz: number, edge: number, i: number, x: number, z: number) {
  if (isBlocked(x, z, 0.28)) return
  out.push({ id: `${cx},${cz},${edge},${i}`, x, z })
}

export function cellCones(cx: number, cz: number): ConeSpec[] {
  const rect = buildingRect(cx, cz)
  if (!rect) return []
  const out: ConeSpec[] = []
  const gap = 3.4
  const step = 2.55
  const curb = 0.95
  const edges: Array<[number, number, number, number, number]> = [
    [rect.minX + gap, rect.maxX - gap, rect.minZ - curb, 0, 0],
    [rect.minX + gap, rect.maxX - gap, rect.maxZ + curb, 0, 1],
    [rect.minZ + gap, rect.maxZ - gap, rect.minX - curb, 1, 2],
    [rect.minZ + gap, rect.maxZ - gap, rect.maxX + curb, 1, 3],
  ]
  for (const [a0, a1, fixed, axis, edge] of edges) {
    if (hash(cx + edge * 5, cz - edge) < 0.22) continue
    let i = 0
    for (let a = a0; a <= a1; a += step) {
      if (hash(cx + i * 3 + edge, cz + i + edge * 9) < 0.28) {
        i++
        continue
      }
      const x = axis === 0 ? a : fixed
      const z = axis === 0 ? fixed : a
      pushCone(out, cx, cz, edge, i, x, z)
      i++
    }
  }
  const corners: Array<[number, number, number, number]> = [
    [rect.minX, rect.minZ, -1, -1],
    [rect.maxX, rect.minZ, 1, -1],
    [rect.minX, rect.maxZ, -1, 1],
    [rect.maxX, rect.maxZ, 1, 1],
  ]
  corners.forEach(([x, z, ox, oz], k) => {
    if (hash(cx + 40 + k, cz - 12) < 0.45) return
    for (let i = 0; i < 3; i++) {
      pushCone(
        out,
        cx,
        cz,
        10 + k,
        i,
        x + ox * (0.9 + i * 0.72),
        z + oz * (0.9 + (i === 2 ? 0.15 : i * 0.35)),
      )
    }
  })
  return out
}

export function cellLamps(cx: number, cz: number): LampSpec[] {
  const rect = buildingRect(cx, cz)
  const out: LampSpec[] = []
  const corners = rect
    ? [
        [rect.minX, rect.minZ, -1, -1],
        [rect.maxX, rect.minZ, 1, -1],
        [rect.minX, rect.maxZ, -1, 1],
        [rect.maxX, rect.maxZ, 1, 1],
      ]
    : [
        [cx * CELL + 2.2, cz * CELL + 2.2, 1, 1],
        [(cx + 1) * CELL - 2.2, (cz + 1) * CELL - 2.2, -1, -1],
      ]
  corners.forEach(([x, z, ox, oz], k) => {
    const h = hash(cx + 80 + k, cz + 15)
    if (rect && h < 0.62) return
    if (!rect && h < 0.4) return
    const lx = x + ox * 1.35
    const lz = z + oz * 1.35
    if (isBlocked(lx, lz, 0.2)) return
    out.push({ id: `${cx},${cz},L${k}`, x: lx, z: lz })
  })
  return out
}

export function cellPatches(cx: number, cz: number): PatchSpec[] {
  const out: PatchSpec[] = []
  const count = 5 + Math.floor(hash(cx + 4, cz + 4) * 4)
  for (let i = 0; i < count; i++) {
    const x = cx * CELL + 1.5 + hash(cx + i * 7, cz) * (CELL - 3)
    const z = cz * CELL + 1.5 + hash(cx, cz + i * 11) * (CELL - 3)
    if (isBlocked(x, z, 0.4)) continue
    const kind: 0 | 1 = hash(cx + i, cz - i) > 0.45 ? 0 : 1
    const r = 2.4 + hash(cx - i, cz + 3) * 3.4
    const rot = hash(cx + 2, cz + i) * Math.PI
    out.push({ x, z, r, kind, rot })
  }
  return out
}

/** Street intersections in a ring around a point. These are always drivable. */
export function intersectionsInRing(
  x: number,
  z: number,
  minDist: number,
  maxDist: number,
): Array<{ x: number; z: number }> {
  const ccx = Math.round(x / CELL)
  const ccz = Math.round(z / CELL)
  const span = Math.ceil(maxDist / CELL) + 1
  const out: Array<{ x: number; z: number }> = []
  for (let iz = ccz - span; iz <= ccz + span; iz++) {
    for (let ix = ccx - span; ix <= ccx + span; ix++) {
      const px = ix * CELL
      const pz = iz * CELL
      const d = Math.hypot(px - x, pz - z)
      if (d < minDist || d > maxDist) continue
      if (isBlocked(px, pz, 1.3)) continue
      out.push({ x: px, z: pz })
    }
  }
  return out
}
