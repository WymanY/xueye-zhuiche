import {
  ANG_DAMP_HOLD,
  ANG_DAMP_SLIDE,
  ANG_MAX,
  AXLE_OFFSET,
  AXLE_RADIUS,
  BODY_RADIUS,
  CAR_RESTITUTION,
  DRAG_SLIDE,
  DRAG_STRAIGHT,
  ENGINE,
  GRIP_SLIDE,
  GRIP_STRAIGHT,
  MAX_SPEED,
  STEER_ACCEL,
  STEER_KICK,
  WALL_RESTITUTION,
} from './constants'
import type { Rect } from './layout'
import { clamp } from './math'

/**
 * Arcade ice drift.
 * Heading yaws fast around the car's center. Velocity keeps its momentum
 * and only bends when the engine (always on) shoves along the new nose.
 * Releasing the wheel raises grip so the slide can be caught.
 */
export interface Vehicle {
  x: number
  z: number
  heading: number
  vx: number
  vz: number
  angVel: number
  prevSteer: number
  steer: number
  throttle: number
  accelScale: number
  maxSpeedScale: number
  gripScale: number
  radius: number
  speed: number
  lateral: number
  skidOn: boolean
  skidX: number
  skidZ: number
  skidLX: number
  skidLZ: number
  skidRX: number
  skidRZ: number
  sparkCd: number
  frameImpact: number
  hitX: number
  hitZ: number
  hitNx: number
  hitNz: number
}

export function createVehicle(): Vehicle {
  return {
    x: 0,
    z: 0,
    heading: -Math.PI / 2,
    vx: 0,
    vz: 0,
    angVel: 0,
    prevSteer: 0,
    steer: 0,
    throttle: 1,
    accelScale: 1,
    maxSpeedScale: 1,
    gripScale: 1,
    radius: BODY_RADIUS,
    speed: 0,
    lateral: 0,
    skidOn: false,
    skidX: 0,
    skidZ: 0,
    skidLX: 0,
    skidLZ: 0,
    skidRX: 0,
    skidRZ: 0,
    sparkCd: 0,
    frameImpact: 0,
    hitX: 0,
    hitZ: 0,
    hitNx: 1,
    hitNz: 0,
  }
}

export function stepVehicle(v: Vehicle, dt: number, gripMul: number): void {
  const steer = clamp(v.steer, -1, 1)
  const steerAbs = Math.abs(steer)

  if (steer !== 0 && Math.sign(steer) !== Math.sign(v.prevSteer)) {
    v.angVel += steer * STEER_KICK
  }
  v.prevSteer = steer

  v.angVel += steer * STEER_ACCEL * dt
  const angDamp = steerAbs > 0.12 ? ANG_DAMP_SLIDE : ANG_DAMP_HOLD
  v.angVel *= Math.exp(-angDamp * dt)
  v.angVel = clamp(v.angVel, -ANG_MAX, ANG_MAX)
  v.heading += v.angVel * dt

  const c = Math.cos(v.heading)
  const s = Math.sin(v.heading)
  let forward = v.vx * c + v.vz * s
  let lateral = v.vx * -s + v.vz * c

  if (v.throttle > 0) forward += ENGINE * v.accelScale * v.throttle * dt
  const drag = steerAbs > 0.12 ? DRAG_SLIDE : DRAG_STRAIGHT
  const extraDrag = v.throttle > 0 ? 0 : 1.8
  forward *= Math.exp(-(drag + extraDrag) * dt)

  const grip = (steerAbs > 0.12 ? GRIP_SLIDE : GRIP_STRAIGHT) * gripMul * v.gripScale
  lateral *= Math.exp(-grip * dt)

  v.vx = c * forward - s * lateral
  v.vz = s * forward + c * lateral

  const maxSp = MAX_SPEED * v.maxSpeedScale
  const sp = Math.hypot(v.vx, v.vz)
  if (sp > maxSp) {
    const k = maxSp / sp
    v.vx *= k
    v.vz *= k
  }

  v.x += v.vx * dt
  v.z += v.vz * dt
  v.speed = Math.hypot(v.vx, v.vz)
  const fc = Math.cos(v.heading)
  const fs = Math.sin(v.heading)
  v.lateral = v.vx * -fs + v.vz * fc
}

interface CircleHit {
  corrX: number
  corrZ: number
  vx: number
  vz: number
  impact: number
  nx: number
  nz: number
  hx: number
  hz: number
}

function resolveCircleRect(
  x: number,
  z: number,
  r: number,
  rect: Rect,
  vx: number,
  vz: number,
): CircleHit | null {
  const qx = x < rect.minX ? rect.minX : x > rect.maxX ? rect.maxX : x
  const qz = z < rect.minZ ? rect.minZ : z > rect.maxZ ? rect.maxZ : z
  let dx = x - qx
  let dz = z - qz
  const inside = dx === 0 && dz === 0
  if (inside) {
    const left = x - rect.minX
    const right = rect.maxX - x
    const down = z - rect.minZ
    const up = rect.maxZ - z
    const m = Math.min(left, right, down, up)
    if (m === left) {
      dx = -1
      dz = 0
    } else if (m === right) {
      dx = 1
      dz = 0
    } else if (m === down) {
      dx = 0
      dz = -1
    } else {
      dx = 0
      dz = 1
    }
  }
  const dist = inside ? 0 : Math.hypot(dx, dz)
  if (!inside && dist >= r) return null
  const nx = inside ? dx : dx / dist
  const nz = inside ? dz : dz / dist
  const pen = inside ? r + Math.min(x - rect.minX, rect.maxX - x, z - rect.minZ, rect.maxZ - z) : r - dist
  let nvx = vx
  let nvz = vz
  let impact = 0
  const vn = vx * nx + vz * nz
  if (vn < 0) {
    impact = -vn
    const bounce = 1 + WALL_RESTITUTION
    nvx = vx - nx * vn * bounce
    nvz = vz - nz * vn * bounce
  }
  return {
    corrX: nx * pen,
    corrZ: nz * pen,
    vx: nvx,
    vz: nvz,
    impact,
    nx,
    nz,
    hx: qx,
    hz: qz,
  }
}

function noteImpact(v: Vehicle, impact: number, hx: number, hz: number, nx: number, nz: number) {
  if (impact < v.frameImpact) return
  v.frameImpact = impact
  v.hitX = hx
  v.hitZ = hz
  v.hitNx = nx
  v.hitNz = nz
}

export function collideBuildings(v: Vehicle, rects: Rect[]): void {
  const c = Math.cos(v.heading)
  const s = Math.sin(v.heading)
  for (const offset of [-AXLE_OFFSET, AXLE_OFFSET]) {
    const ax = v.x + c * offset
    const az = v.z + s * offset
    for (const rect of rects) {
      const hit = resolveCircleRect(ax, az, AXLE_RADIUS, rect, v.vx, v.vz)
      if (!hit) continue
      v.x += hit.corrX
      v.z += hit.corrZ
      if (hit.impact > 0) {
        v.vx = hit.vx
        v.vz = hit.vz
        const ox = ax - v.x
        const oz = az - v.z
        v.angVel += (ox * hit.nz - oz * hit.nx) * hit.impact * 0.22
        noteImpact(v, hit.impact, hit.hx, hit.hz, hit.nx, hit.nz)
      }
    }
  }
}

export function collideVehicles(a: Vehicle, b: Vehicle): void {
  let dx = b.x - a.x
  let dz = b.z - a.z
  let dist = Math.hypot(dx, dz)
  const minDist = a.radius + b.radius
  if (dist >= minDist) return
  if (dist < 1e-5) {
    dx = 1
    dz = 0
    dist = 1
  }
  const nx = dx / dist
  const nz = dz / dist
  const pen = (minDist - dist) * 0.75
  a.x -= nx * pen * 0.5
  a.z -= nz * pen * 0.5
  b.x += nx * pen * 0.5
  b.z += nz * pen * 0.5
  const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz
  if (rv >= 0) return
  const impact = -rv
  const j = impact * (1 + CAR_RESTITUTION) * 0.5
  a.vx -= nx * j
  a.vz -= nz * j
  b.vx += nx * j
  b.vz += nz * j
  const spin = impact * 0.18
  a.angVel += (Math.random() - 0.45) * spin
  b.angVel -= (Math.random() - 0.45) * spin
  const mx = (a.x + b.x) * 0.5
  const mz = (a.z + b.z) * 0.5
  noteImpact(a, impact, mx, mz, -nx, -nz)
  noteImpact(b, impact, mx, mz, nx, nz)
}

export interface ConeBody {
  x: number
  z: number
  solid: boolean
  sliding: boolean
  vx: number
  vz: number
  rot: number
  spin: number
}

export function collideCone(v: Vehicle, cone: ConeBody): boolean {
  if (!cone.solid) return false
  const dx = v.x - cone.x
  const dz = v.z - cone.z
  const dist = Math.hypot(dx, dz)
  const minDist = v.radius * 0.72 + 0.34
  if (dist >= minDist) return false
  const nx = dist < 1e-4 ? 1 : dx / dist
  const nz = dist < 1e-4 ? 0 : dz / dist
  const speed = v.speed
  v.x += nx * (minDist - dist)
  v.z += nz * (minDist - dist)
  v.vx *= 0.9
  v.vz *= 0.9
  v.angVel += (Math.random() - 0.5) * Math.min(2, speed * 0.15)
  cone.solid = false
  cone.sliding = true
  cone.vx = v.vx * 0.35 + nx * (2 + speed * 0.45)
  cone.vz = v.vz * 0.35 + nz * (2 + speed * 0.45)
  cone.spin = (Math.random() - 0.5) * 14
  if (speed > 4) noteImpact(v, speed * 0.45, cone.x, cone.z, nx, nz)
  return true
}

