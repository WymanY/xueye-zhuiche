import * as THREE from 'three'
import { CELL, LOAD_RADIUS } from './constants'
import {
  buildingRect,
  cellCones,
  cellLamps,
  cellPatches,
  type Rect,
} from './layout'
import { hash } from './math'
import type { ConeBody } from './sim'
import { getArt } from './textures'

export interface LiveCone extends ConeBody {
  id: string
}

interface SavedCone {
  x: number
  z: number
  rot: number
  vx: number
  vz: number
  sliding: boolean
}

interface CellRecord {
  cx: number
  cz: number
  objects: THREE.Object3D[]
  disposables: Array<{ dispose: () => void }>
}

interface LampPoint {
  x: number
  z: number
  d2: number
}

/**
 * Infinite night grid. Cells stream in around the player; footprints, cones and
 * lamps are pure functions of the cell coordinate so the city is stable.
 */
export class City {
  readonly rects: Rect[] = []
  readonly cones: LiveCone[] = []
  readonly lamps: Array<{ x: number; z: number }> = []
  private readonly patches: Array<{ x: number; z: number; r: number; grip: number }> = []

  private readonly scene: THREE.Scene
  private readonly cells = new Map<string, CellRecord>()
  private readonly knocked = new Map<string, SavedCone>()
  private readonly dummy = new THREE.Object3D()
  private lastCx = 99999
  private lastCz = 99999
  private sliding = false

  private readonly ground: THREE.Mesh
  private readonly coneMesh: THREE.InstancedMesh
  private readonly poleMesh: THREE.InstancedMesh
  private readonly bulbMesh: THREE.InstancedMesh
  private readonly lampGlowMesh: THREE.InstancedMesh
  private readonly snowMesh: THREE.InstancedMesh
  private readonly dirtMesh: THREE.InstancedMesh
  private readonly bottomMat: THREE.MeshLambertMaterial
  private readonly curbMat: THREE.MeshBasicMaterial

  constructor(scene: THREE.Scene) {
    this.scene = scene
    const art = getArt()
    const groundMat = new THREE.MeshLambertMaterial({ map: art.asphalt })
    const groundGeo = new THREE.PlaneGeometry(400, 400)
    groundGeo.rotateX(-Math.PI / 2)
    this.ground = new THREE.Mesh(groundGeo, groundMat)
    this.ground.receiveShadow = false
    scene.add(this.ground)

    this.bottomMat = new THREE.MeshLambertMaterial({ color: 0x12151c })
    this.curbMat = new THREE.MeshBasicMaterial({ color: 0x07090e })

    const coneMat = new THREE.MeshLambertMaterial({
      map: art.cone,
      emissive: new THREE.Color('#ff7428'),
      emissiveMap: art.cone,
      emissiveIntensity: 0.9,
      alphaTest: 0.35,
    })
    this.coneMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), coneMat, 1000)
    this.coneMesh.frustumCulled = false
    this.coneMesh.renderOrder = 5
    scene.add(this.coneMesh)

    const poleMat = new THREE.MeshLambertMaterial({ color: 0x2a3140 })
    this.poleMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 4.2, 0.22), poleMat, 220)
    this.poleMesh.frustumCulled = false
    scene.add(this.poleMesh)

    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd28a, toneMapped: false })
    this.bulbMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.2, 0.34), bulbMat, 220)
    this.bulbMesh.frustumCulled = false
    scene.add(this.bulbMesh)

    const glowMat = new THREE.MeshBasicMaterial({
      map: art.radial,
      color: 0xffb45a,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    })
    this.lampGlowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(11, 11), glowMat, 220)
    this.lampGlowMesh.frustumCulled = false
    this.lampGlowMesh.renderOrder = 3
    scene.add(this.lampGlowMesh)

    const patchMat = (map: THREE.Texture) =>
      new THREE.MeshLambertMaterial({
        map,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    this.snowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), patchMat(art.snowPatch), 520)
    this.dirtMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), patchMat(art.dirtPatch), 520)
    this.snowMesh.frustumCulled = false
    this.dirtMesh.frustumCulled = false
    this.snowMesh.renderOrder = 1
    this.dirtMesh.renderOrder = 1
    this.coneMesh.count = 0
    this.poleMesh.count = 0
    this.bulbMesh.count = 0
    this.lampGlowMesh.count = 0
    this.snowMesh.count = 0
    this.dirtMesh.count = 0
    scene.add(this.snowMesh)
    scene.add(this.dirtMesh)
  }

  update(focusX: number, focusZ: number, dt: number): void {
    this.stepCones(dt)
    const cx = Math.floor(focusX / CELL)
    const cz = Math.floor(focusZ / CELL)
    if (cx !== this.lastCx || cz !== this.lastCz) {
      this.lastCx = cx
      this.lastCz = cz
      this.rebuild(cx, cz)
    } else if (this.sliding) {
      this.syncCones()
    }
    const tile = 8
    const size = 400
    this.ground.position.set(focusX, 0, focusZ)
    const mat = this.ground.material as THREE.MeshLambertMaterial
    if (mat.map) {
      mat.map.offset.set((focusX - size / 2) / tile, (focusZ - size / 2) / tile)
      mat.map.repeat.set(size / tile, size / tile)
    }
  }

  gripAt(x: number, z: number): number {
    let grip = 1
    for (const patch of this.patches) {
      const dx = x - patch.x
      const dz = z - patch.z
      if (dx * dx + dz * dz < patch.r * patch.r) grip = Math.min(grip, patch.grip)
    }
    return grip
  }

  nearestLamps(x: number, z: number, count: number): LampPoint[] {
    const scored: LampPoint[] = this.lamps.map((lamp) => ({
      x: lamp.x,
      z: lamp.z,
      d2: (lamp.x - x) * (lamp.x - x) + (lamp.z - z) * (lamp.z - z),
    }))
    scored.sort((a, b) => a.d2 - b.d2)
    return scored.slice(0, count)
  }

  resetSession(): void {
    this.knocked.clear()
    this.lastCx = 99999
    this.lastCz = 99999
  }

  private stepCones(dt: number): void {
    this.sliding = false
    for (const cone of this.cones) {
      if (!cone.sliding) continue
      this.sliding = true
      cone.x += cone.vx * dt
      cone.z += cone.vz * dt
      cone.rot += cone.spin * dt
      cone.vx *= Math.exp(-2.6 * dt)
      cone.vz *= Math.exp(-2.6 * dt)
      cone.spin *= Math.exp(-1.5 * dt)
      if (cone.vx * cone.vx + cone.vz * cone.vz < 0.18) {
        cone.vx = 0
        cone.vz = 0
        cone.spin = 0
        cone.sliding = false
      }
      this.knocked.set(cone.id, {
        x: cone.x,
        z: cone.z,
        rot: cone.rot,
        vx: cone.vx,
        vz: cone.vz,
        sliding: cone.sliding,
      })
    }
  }

  private rememberKnocked(): void {
    for (const cone of this.cones) {
      if (cone.solid) continue
      this.knocked.set(cone.id, {
        x: cone.x,
        z: cone.z,
        rot: cone.rot,
        vx: cone.vx,
        vz: cone.vz,
        sliding: cone.sliding,
      })
    }
  }

  private rebuild(ccx: number, ccz: number): void {
    this.rememberKnocked()
    const need = new Set<string>()
    for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz++) {
      for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx++) {
        need.add(`${ccx + dx},${ccz + dz}`)
      }
    }
    for (const [key, rec] of this.cells) {
      if (need.has(key)) continue
      for (const obj of rec.objects) this.scene.remove(obj)
      for (const item of rec.disposables) item.dispose()
      this.cells.delete(key)
    }
    for (const key of need) {
      if (this.cells.has(key)) continue
      const [sx, sz] = key.split(',')
      const cx = Number(sx)
      const cz = Number(sz)
      this.cells.set(key, this.buildCell(cx, cz))
    }
    this.collectProps()
  }

  private buildCell(cx: number, cz: number): CellRecord {
    const objects: THREE.Object3D[] = []
    const disposables: Array<{ dispose: () => void }> = []
    const rect = buildingRect(cx, cz)
    if (!rect) return { cx, cz, objects, disposables }

    const art = getArt()
    const w = rect.maxX - rect.minX
    const d = rect.maxZ - rect.minZ
    const midX = (rect.minX + rect.maxX) * 0.5
    const midZ = (rect.minZ + rect.maxZ) * 0.5
    const height = 5.6 + hash(cx + 3, cz + 9) * 4.2
    const variant = Math.floor(hash(cx + 21, cz - 4) * art.walls.length) % art.walls.length
    const roofIndex = Math.floor(hash(cx - 6, cz + 2) * art.roofs.length) % art.roofs.length

    const curbGeo = new THREE.PlaneGeometry(w + 0.85, d + 0.85)
    const curb = new THREE.Mesh(curbGeo, this.curbMat)
    curb.rotation.x = -Math.PI / 2
    curb.position.set(midX, 0.02, midZ)
    this.scene.add(curb)
    objects.push(curb)
    disposables.push(curbGeo)

    const wallX = this.wallMaterial(art.walls[variant], Math.max(1.2, d / 2.3))
    const wallZ = this.wallMaterial(art.walls[variant], Math.max(1.2, w / 2.3))
    const roof = this.roofMaterial(art.roofs[roofIndex], w, d)
    const geo = new THREE.BoxGeometry(w, height, d)
    geo.translate(0, height / 2, 0)
    const mesh = new THREE.Mesh(geo, [wallX, wallX, roof, this.bottomMat, wallZ, wallZ])
    mesh.position.set(midX, 0, midZ)
    this.scene.add(mesh)
    objects.push(mesh)
    disposables.push(geo, wallX, wallZ, roof, wallX.map as THREE.Texture, wallZ.map as THREE.Texture)
    if (wallX.emissiveMap) disposables.push(wallX.emissiveMap)
    if (wallZ.emissiveMap) disposables.push(wallZ.emissiveMap)
    if (roof.map) disposables.push(roof.map)

    return { cx, cz, objects, disposables }
  }

  private wallMaterial(variant: { map: THREE.Texture; emissive: THREE.Texture }, repeats: number): THREE.MeshLambertMaterial {
    const map = variant.map.clone()
    const emissive = variant.emissive.clone()
    map.wrapS = THREE.RepeatWrapping
    emissive.wrapS = THREE.RepeatWrapping
    map.repeat.set(repeats, 1)
    emissive.repeat.set(repeats, 1)
    map.colorSpace = THREE.SRGBColorSpace
    emissive.colorSpace = THREE.SRGBColorSpace
    map.magFilter = THREE.NearestFilter
    map.minFilter = THREE.NearestFilter
    emissive.magFilter = THREE.NearestFilter
    emissive.minFilter = THREE.NearestFilter
    return new THREE.MeshLambertMaterial({
      map,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: emissive,
      emissiveIntensity: 2.6,
    })
  }

  private roofMaterial(source: THREE.Texture, w: number, d: number): THREE.MeshLambertMaterial {
    const map = source.clone()
    map.wrapS = THREE.RepeatWrapping
    map.wrapT = THREE.RepeatWrapping
    map.repeat.set(Math.max(1, w / 4), Math.max(1, d / 4))
    map.colorSpace = THREE.SRGBColorSpace
    map.magFilter = THREE.NearestFilter
    map.minFilter = THREE.NearestFilter
    return new THREE.MeshLambertMaterial({ map })
  }

  private collectProps(): void {
    this.rects.length = 0
    this.cones.length = 0
    this.lamps.length = 0
    this.patches.length = 0
    const snow: Array<{ x: number; z: number; r: number; rot: number }> = []
    const dirt: Array<{ x: number; z: number; r: number; rot: number }> = []

    for (const rec of this.cells.values()) {
      const rect = buildingRect(rec.cx, rec.cz)
      if (rect) this.rects.push(rect)
      for (const spec of cellCones(rec.cx, rec.cz)) {
        const saved = this.knocked.get(spec.id)
        if (saved) {
          this.cones.push({
            id: spec.id,
            x: saved.x,
            z: saved.z,
            rot: saved.rot,
            vx: saved.vx,
            vz: saved.vz,
            sliding: saved.sliding,
            solid: false,
            spin: 0,
          })
        } else {
          this.cones.push({
            id: spec.id,
            x: spec.x,
            z: spec.z,
            rot: 0,
            vx: 0,
            vz: 0,
            sliding: false,
            solid: true,
            spin: 0,
          })
        }
      }
      for (const lamp of cellLamps(rec.cx, rec.cz)) this.lamps.push({ x: lamp.x, z: lamp.z })
      for (const patch of cellPatches(rec.cx, rec.cz)) {
        const grip = patch.kind === 0 ? 0.66 : 1
        this.patches.push({ x: patch.x, z: patch.z, r: patch.r, grip })
        const bucket = patch.kind === 0 ? snow : dirt
        bucket.push({ x: patch.x, z: patch.z, r: patch.r * 2, rot: patch.rot })
      }
    }
    this.syncCones()
    this.syncInstances(this.poleMesh, this.lamps, (lamp) => {
      this.dummy.position.set(lamp.x, 2.1, lamp.z)
      this.dummy.rotation.set(0, 0, 0)
      this.dummy.scale.set(1, 1, 1)
    })
    this.syncInstances(this.bulbMesh, this.lamps, (lamp) => {
      this.dummy.position.set(lamp.x, 4.25, lamp.z)
      this.dummy.rotation.set(0, 0, 0)
      this.dummy.scale.set(1, 1, 1)
    })
    this.syncInstances(this.lampGlowMesh, this.lamps, (lamp) => {
      this.dummy.position.set(lamp.x, 0.045, lamp.z)
      this.dummy.rotation.set(-Math.PI / 2, 0, 0)
      this.dummy.scale.set(1, 1, 1)
    })
    this.syncInstances(this.snowMesh, snow, (patch) => {
      this.dummy.position.set(patch.x, 0.04, patch.z)
      this.dummy.rotation.set(-Math.PI / 2, 0, patch.rot)
      this.dummy.scale.set(patch.r, patch.r, 1)
    })
    this.syncInstances(this.dirtMesh, dirt, (patch) => {
      this.dummy.position.set(patch.x, 0.05, patch.z)
      this.dummy.rotation.set(-Math.PI / 2, 0, patch.rot)
      this.dummy.scale.set(patch.r, patch.r, 1)
    })
  }

  private syncCones(): void {
    const max = Math.min(this.cones.length, 1000)
    for (let i = 0; i < max; i++) {
      const cone = this.cones[i]
      this.dummy.position.set(cone.x, 0.13, cone.z)
      this.dummy.rotation.set(-Math.PI / 2, 0, cone.rot)
      const s = cone.solid ? 0.74 : 0.56
      this.dummy.scale.set(s, s, s)
      this.dummy.updateMatrix()
      this.coneMesh.setMatrixAt(i, this.dummy.matrix)
    }
    this.coneMesh.count = max
    this.coneMesh.instanceMatrix.needsUpdate = true
  }

  private syncInstances<T>(mesh: THREE.InstancedMesh, items: T[], place: (item: T) => void): void {
    const max = Math.min(items.length, mesh.instanceMatrix.count)
    for (let i = 0; i < max; i++) {
      place(items[i])
      this.dummy.updateMatrix()
      mesh.setMatrixAt(i, this.dummy.matrix)
    }
    mesh.count = max
    mesh.instanceMatrix.needsUpdate = true
  }
}
