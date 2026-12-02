import * as THREE from 'three'
import { getArt } from './textures'

interface Flake {
  x: number
  z: number
  speed: number
  drift: number
  layer: number
}

interface Spark {
  x: number
  z: number
  vx: number
  vz: number
  life: number
  max: number
  layer: number
  color: THREE.Color
}

const SNOW_COUNTS = [150, 90, 42]
const SNOW_SIZES = [2.2, 3.6, 5.4]
const SPARK_SIZES = [3.4, 6.2]
const SPARK_CAP = [280, 140]

const SPARK_COLORS = [0xffffff, 0xd6ecff, 0xffc0d8, 0xf4f8ff, 0xffd0e4, 0xbfe6ff]

/**
 * Snow is a screen-locked overlay (world up never rolls, so flakes fall toward +Z).
 * Sparks are a pooled burst of hard squares in white, ice blue, and pink.
 */
export class Particles {
  private readonly flakes: Flake[] = []
  private readonly snow: THREE.Points[] = []
  private readonly snowPos: Float32Array[] = []
  private sparks: Spark[] = []
  private readonly sparkPoints: THREE.Points[] = []
  private readonly sparkPos: Float32Array[] = []
  private readonly sparkCol: Float32Array[] = []
  constructor(scene: THREE.Scene) {
    const art = getArt()
    for (let layer = 0; layer < 3; layer++) {
      const count = SNOW_COUNTS[layer]
      const positions = new Float32Array(count * 3)
      for (let i = 0; i < count; i++) {
        const flake: Flake = {
          x: (Math.random() - 0.5) * 40,
          z: (Math.random() - 0.5) * 70,
          speed: 8 + Math.random() * 22 + layer * 4,
          drift: (Math.random() - 0.5) * 3.5,
          layer,
        }
        this.flakes.push(flake)
        positions[i * 3] = flake.x
        positions[i * 3 + 1] = 1.2 + layer * 0.35
        positions[i * 3 + 2] = flake.z
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      const mat = new THREE.PointsMaterial({
        color: 0xf4f7ff,
        size: SNOW_SIZES[layer],
        map: art.square,
        transparent: true,
        opacity: 0.55 + layer * 0.15,
        depthTest: false,
        depthWrite: false,
        sizeAttenuation: false,
        toneMapped: false,
      })
      const points = new THREE.Points(geo, mat)
      points.frustumCulled = false
      points.renderOrder = 20
      scene.add(points)
      this.snow.push(points)
      this.snowPos.push(positions)
    }

    for (let layer = 0; layer < 2; layer++) {
      const cap = SPARK_CAP[layer]
      const positions = new Float32Array(cap * 3)
      const colors = new Float32Array(cap * 3)
      positions.fill(99999)
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
      const mat = new THREE.PointsMaterial({
        size: SPARK_SIZES[layer],
        map: art.square,
        vertexColors: true,
        transparent: true,
        opacity: 1,
        depthTest: false,
        depthWrite: false,
        sizeAttenuation: false,
        toneMapped: false,
      })
      const points = new THREE.Points(geo, mat)
      points.frustumCulled = false
      points.renderOrder = 21
      scene.add(points)
      this.sparkPoints.push(points)
      this.sparkPos.push(positions)
      this.sparkCol.push(colors)
    }
  }

  update(dt: number, focusX: number, focusZ: number, halfW: number, halfH: number): void {
    const layers: number[] = [0, 0, 0]
    for (const flake of this.flakes) {
      flake.z += flake.speed * dt
      flake.x += flake.drift * dt
      const far =
        Math.abs(flake.x - focusX) > halfW * 1.15 || Math.abs(flake.z - focusZ) > halfH * 1.15
      if (far || flake.z > focusZ + halfH) {
        flake.z = focusZ - halfH * (0.85 + Math.random() * 0.15)
        flake.x = focusX + (Math.random() - 0.5) * halfW * 2
      } else if (flake.x > focusX + halfW) {
        flake.x = focusX - halfW + Math.random()
      } else if (flake.x < focusX - halfW) {
        flake.x = focusX + halfW - Math.random()
      }
      const i = layers[flake.layer]++
      const pos = this.snowPos[flake.layer]
      pos[i * 3] = flake.x
      pos[i * 3 + 1] = 1.2 + flake.layer * 0.35
      pos[i * 3 + 2] = flake.z
    }
    for (let layer = 0; layer < 3; layer++) {
      const attr = this.snow[layer].geometry.getAttribute('position') as THREE.BufferAttribute
      attr.needsUpdate = true
    }

    const alive: Spark[] = []
    for (const spark of this.sparks) {
      spark.life -= dt
      if (spark.life <= 0) continue
      spark.x += spark.vx * dt
      spark.z += spark.vz * dt
      const drag = Math.exp(-3.2 * dt)
      spark.vx *= drag
      spark.vz *= drag
      alive.push(spark)
    }
    this.sparks = alive
    const buckets: Spark[][] = [[], []]
    for (const spark of this.sparks) buckets[spark.layer].push(spark)
    for (let layer = 0; layer < 2; layer++) {
      const pos = this.sparkPos[layer]
      const col = this.sparkCol[layer]
      for (let i = 0; i < SPARK_CAP[layer]; i++) {
        pos[i * 3] = 99999
        pos[i * 3 + 1] = 0
        pos[i * 3 + 2] = 99999
        col[i * 3] = 0
        col[i * 3 + 1] = 0
        col[i * 3 + 2] = 0
      }
      const list = buckets[layer]
      const start = Math.max(0, list.length - SPARK_CAP[layer])
      for (let n = start; n < list.length; n++) {
        const spark = list[n]
        const i = n - start
        const fade = spark.life / spark.max
        pos[i * 3] = spark.x
        pos[i * 3 + 1] = 0.45 + fade * 0.7
        pos[i * 3 + 2] = spark.z
        col[i * 3] = spark.color.r
        col[i * 3 + 1] = spark.color.g
        col[i * 3 + 2] = spark.color.b
      }
    }
    for (let layer = 0; layer < 2; layer++) {
      const geo = this.sparkPoints[layer].geometry
      ;(geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
      ;(geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true
    }
  }

  burst(x: number, z: number, nx: number, nz: number, impact: number): void {
    const count = Math.min(96, Math.floor(16 + impact * 4.5))
    const base = Math.atan2(nz, nx)
    for (let i = 0; i < count; i++) {
      const layer = Math.random() < 0.72 ? 0 : 1
      const spread = (Math.random() - 0.5) * (i % 5 === 0 ? 6.2 : 2.3)
      const ang = base + spread
      const sp = 4 + Math.random() * (7 + impact * 0.85)
      const color = new THREE.Color(SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)])
      const max = 0.22 + Math.random() * 0.42
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 0.4,
        z: z + (Math.random() - 0.5) * 0.4,
        vx: Math.cos(ang) * sp,
        vz: Math.sin(ang) * sp,
        life: max,
        max,
        layer,
        color,
      })
    }
    if (this.sparks.length > 460) this.sparks.splice(0, this.sparks.length - 460)
  }

  clear(): void {
    this.sparks = []
  }

  setPixelRatio(dpr: number): void {
    const ratio = Math.min(2, Math.max(1, dpr))
    for (let i = 0; i < 3; i++) {
      const mat = this.snow[i].material as THREE.PointsMaterial
      mat.size = SNOW_SIZES[i] * ratio
    }
    for (let i = 0; i < 2; i++) {
      const mat = this.sparkPoints[i].material as THREE.PointsMaterial
      mat.size = SPARK_SIZES[i] * ratio
    }
  }
}
