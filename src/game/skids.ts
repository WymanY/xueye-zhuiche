import * as THREE from 'three'
import { SKID_MAX } from './constants'

/** Persistent dark ribbons. The buffer is a ring; marks survive until overwritten. */
export class SkidMarks {
  readonly mesh: THREE.Mesh
  private readonly positions: Float32Array
  private readonly attr: THREE.BufferAttribute
  private cursor = 0
  private filled = 0
  private dirty = false

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(SKID_MAX * 4 * 3)
    this.attr = new THREE.BufferAttribute(this.positions, 3)
    this.attr.setUsage(THREE.DynamicDrawUsage)
    const indices = new Uint16Array(SKID_MAX * 6)
    for (let i = 0; i < SKID_MAX; i++) {
      const b = i * 4
      const o = i * 6
      indices[o] = b
      indices[o + 1] = b + 1
      indices[o + 2] = b + 2
      indices[o + 3] = b
      indices[o + 4] = b + 2
      indices[o + 5] = b + 3
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', this.attr)
    geo.setIndex(new THREE.BufferAttribute(indices, 1))
    geo.setDrawRange(0, 0)
    const mat = new THREE.MeshBasicMaterial({
      color: 0x04050a,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
    scene.add(this.mesh)
  }

  /** A quad whose first edge is shared with the previous sample, so curves stay smooth. */
  span(lx0: number, lz0: number, rx0: number, rz0: number, rx1: number, rz1: number, lx1: number, lz1: number): void {
    const y = 0.14
    const o = this.cursor * 12
    const p = this.positions
    p[o] = lx0
    p[o + 1] = y
    p[o + 2] = lz0
    p[o + 3] = rx0
    p[o + 4] = y
    p[o + 5] = rz0
    p[o + 6] = rx1
    p[o + 7] = y
    p[o + 8] = rz1
    p[o + 9] = lx1
    p[o + 10] = y
    p[o + 11] = lz1
    this.cursor = (this.cursor + 1) % SKID_MAX
    if (this.filled < SKID_MAX) this.filled++
    this.dirty = true
  }

  flush(): void {
    if (!this.dirty) return
    this.attr.needsUpdate = true
    this.mesh.geometry.setDrawRange(0, this.filled * 6)
    this.dirty = false
  }

  get count(): number {
    return this.filled
  }

  clear(): void {
    this.cursor = 0
    this.filled = 0
    this.dirty = false
    this.mesh.geometry.setDrawRange(0, 0)
  }
}
