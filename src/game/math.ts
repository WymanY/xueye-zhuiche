/** Integer hash in [0, 1). Stable for negative cell coordinates. */
export function hash(x: number, z: number): number {
  let n = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  n = (n ^ (n >>> 16)) >>> 0
  return n / 4294967296
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v
}

export function wrapAngle(a: number): number {
  const t = Math.PI * 2
  a = a % t
  if (a > Math.PI) a -= t
  if (a < -Math.PI) a += t
  return a
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}
