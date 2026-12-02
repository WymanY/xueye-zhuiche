import * as THREE from 'three'
import { AudioBus } from './audio'
import { City } from './city'
import {
  BODY_RADIUS,
  CAMERA_DIST,
  CAMERA_TILT,
  DAMAGE_SCALE,
  HEADLIGHT_INTENSITY,
  IMPACT_DAMAGE,
  IMPACT_SPARK,
  INVULN,
  MAX_COPS,
  MAX_HEALTH,
  SIREN_OFF,
  SIREN_ON,
  STREET_INTENSITY,
  VIEW_WIDTH_PORTRAIT,
} from './constants'
import { intersectionsInRing, isBlocked } from './layout'
import { clamp, wrapAngle } from './math'
import { Particles } from './particles'
import { SkidMarks } from './skids'
import { collideBuildings, collideCone, collideVehicles, createVehicle, stepVehicle, type Vehicle } from './sim'
import { getArt } from './textures'

type Mode = 'title' | 'playing' | 'dead'

interface Actor {
  body: Vehicle
  group: THREE.Group
  kind: 'player' | 'police'
  bodyMesh: THREE.Mesh
  phase: number
  stuck: number
  active: boolean
  redLight?: THREE.PointLight
  blueLight?: THREE.PointLight
  redGlow?: THREE.Mesh
  blueGlow?: THREE.Mesh
  redBox?: THREE.Mesh
  blueBox?: THREE.Mesh
}

function formatTime(t: number): string {
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  const ds = Math.floor((t - Math.floor(t)) * 10)
  return `${m}:${String(s).padStart(2, '0')}.${ds}`
}

function flavorText(t: number): string {
  if (t < 12) return '车还没热乎，人先下来了。'
  if (t < 28) return '雪还在下，你先停了。'
  if (t < 50) return '甩开过一阵，到底还是被贴住。'
  if (t < 80) return '半座城的警笛都在你后面。'
  return '这夜够长，冰面记得你的胎印。'
}

export class Game {
  readonly scene = new THREE.Scene()
  readonly camera: THREE.OrthographicCamera

  private readonly city: City
  private readonly skids: SkidMarks
  private readonly particles: Particles
  private readonly audio = new AudioBus()
  private readonly player: Actor
  private readonly cops: Actor[] = []
  private readonly spot: THREE.SpotLight
  private readonly streets: THREE.PointLight[]
  private readonly keys = new Set<string>()

  private mode: Mode = 'title'
  private clock = 0
  private runTime = 0
  private health = MAX_HEALTH
  private hardHits = 0
  private invuln = 0
  private hitFlash = 0
  private shake = 0
  private damaged = false
  private copCount = 3
  private maxCops = 3
  private playerStuck = 0
  private pointerId: number | null = null
  private pointerSteer = 0
  private viewW = 30
  private viewH = 56

  constructor() {
    this.scene.background = new THREE.Color(0x07090e)
    this.scene.fog = new THREE.FogExp2(0x0b1018, 0.007)
    this.camera = new THREE.OrthographicCamera(-15, 15, 28, -28, 0.1, 460)
    this.camera.up.set(0, 0, -1)

    this.scene.add(new THREE.AmbientLight(0xb7c6de, 0.85))
    this.scene.add(new THREE.HemisphereLight(0x314868, 0x12161c, 0.7))

    this.spot = new THREE.SpotLight(0xffffff, HEADLIGHT_INTENSITY, 52, 0.78, 0.7, 1.15)
    this.spot.position.set(0, 1.3, 0)
    this.spot.target.position.set(0, 0.2, -12)
    this.scene.add(this.spot)
    this.scene.add(this.spot.target)

    this.streets = [0, 1].map(() => {
      const light = new THREE.PointLight(0xffb45a, 0, 18, 2)
      this.scene.add(light)
      return light
    })

    this.city = new City(this.scene)
    this.skids = new SkidMarks(this.scene)
    this.particles = new Particles(this.scene)
    this.player = this.makeActor('player')
    for (let i = 0; i < MAX_COPS; i++) this.cops.push(this.makeActor('police'))

    this.audio.loadMute()
    this.resetVehicle(this.player.body, 0, 0, -Math.PI / 2, 8)
    for (let i = 0; i < this.cops.length; i++) {
      const cop = this.cops[i]
      cop.active = i < 3
      cop.phase = i * 1.7
      if (cop.active) this.placeCop(cop, 12, 24)
    }
    this.city.update(0, 0, 0)
    this.syncMute()
  }

  resize(width: number, height: number, pixelRatio: number): void {
    const aspect = width / Math.max(1, height)
    let viewW: number
    let viewH: number
    if (aspect < 0.9) {
      viewW = VIEW_WIDTH_PORTRAIT
      viewH = viewW / aspect
    } else {
      viewH = 46
      viewW = viewH * aspect
      if (viewW > 80) {
        viewW = 80
        viewH = viewW / aspect
      }
    }
    this.viewW = viewW
    this.viewH = viewH
    this.camera.left = -viewW / 2
    this.camera.right = viewW / 2
    this.camera.top = viewH / 2
    this.camera.bottom = -viewH / 2
    this.camera.updateProjectionMatrix()
    this.particles.setPixelRatio(pixelRatio)
  }

  attachInput(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (event) => event.preventDefault())
    canvas.addEventListener('pointerdown', (event) => {
      if (this.mode === 'title') this.start()
      if (this.mode !== 'playing') return
      this.pointerId = event.pointerId
      this.pointerSteer = event.clientX < window.innerWidth * 0.5 ? -1 : 1
      canvas.setPointerCapture(event.pointerId)
    })
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.pointerId) return
      this.pointerSteer = event.clientX < window.innerWidth * 0.5 ? -1 : 1
    })
    const endPointer = (event: PointerEvent) => {
      if (event.pointerId !== this.pointerId) return
      this.pointerId = null
      this.pointerSteer = 0
    }
    canvas.addEventListener('pointerup', endPointer)
    canvas.addEventListener('pointercancel', endPointer)

    window.addEventListener('keydown', (event) => {
      if (event.target instanceof HTMLButtonElement && (event.code === 'Enter' || event.code === 'Space')) return
      if (event.code === 'ArrowLeft' || event.code === 'ArrowRight' || event.code === 'Space') event.preventDefault()
      this.keys.add(event.code)
      if (event.repeat) return
      if ((event.code === 'Enter' || event.code === 'Space') && this.mode === 'title') this.start()
      if ((event.code === 'Enter' || event.code === 'KeyR') && this.mode === 'dead') this.start()
      if (event.code === 'KeyM') this.toggleMute()
    })
    window.addEventListener('keyup', (event) => this.keys.delete(event.code))
    window.addEventListener('blur', () => {
      this.keys.clear()
      this.pointerId = null
      this.pointerSteer = 0
    })

    document.getElementById('start')?.addEventListener('click', () => this.start())
    document.getElementById('again')?.addEventListener('click', () => this.start())
    document.getElementById('mute')?.addEventListener('click', () => this.toggleMute())
  }

  start(): void {
    if (this.mode === 'playing') return
    this.audio.unlock()
    this.mode = 'playing'
    this.runTime = 0
    this.health = MAX_HEALTH
    this.hardHits = 0
    this.invuln = 0
    this.hitFlash = 0
    this.shake = 0
    this.damaged = false
    this.playerStuck = 0
    this.skids.clear()
    this.particles.clear()
    this.city.resetSession()
    this.resetVehicle(this.player.body, 0, 0, -Math.PI / 2, 8)
    this.copCount = 2
    this.maxCops = 2
    for (let i = 0; i < this.cops.length; i++) {
      const cop = this.cops[i]
      cop.active = i < this.copCount
      cop.stuck = 0
      cop.body.frameImpact = 0
      cop.body.skidOn = false
      if (cop.active) this.placeCop(cop, 13, 26)
    }
    this.city.update(0, 0, 0)
    this.refreshHud()
  }

  update(dt: number): void {
    const step = Math.min(0.05, dt)
    this.clock += step
    if (this.mode === 'playing') this.runTime += step
    this.invuln = Math.max(0, this.invuln - step)
    this.hitFlash = Math.max(0, this.hitFlash - step * 1.7)
    this.shake = Math.max(0, this.shake - step * 2.5)

    this.applyControl(step)
    const actors = this.actors()
    for (const actor of actors) {
      actor.body.frameImpact = 0
      actor.body.sparkCd = Math.max(0, actor.body.sparkCd - step)
    }

    const substeps = Math.max(1, Math.min(4, Math.ceil(step / 0.016)))
    const h = step / substeps
    for (let i = 0; i < substeps; i++) this.simulate(h)

    this.resolveImpacts()
    this.escalate()

    const focus = this.player.body
    this.city.update(focus.x, focus.z, step)
    for (const actor of this.playerAndCops()) {
      if (actor.active) this.stamp(actor.body)
      this.syncActor(actor)
    }
    this.skids.flush()
    this.updateBeams()
    this.particles.update(step, focus.x, focus.z, this.viewW * 0.65, this.viewH * 0.65)
    this.updateAudio()
    this.updateCamera()
    this.refreshHud()
  }

  snapshot(): Record<string, number | string> {
    const body = this.player.body
    const round = (n: number) => Math.round(n * 100) / 100
    return {
      mode: this.mode,
      x: round(body.x),
      z: round(body.z),
      heading: round(body.heading),
      speed: round(body.speed),
      lateral: round(body.lateral),
      ang: round(body.angVel),
      health: round(this.health),
      time: round(this.runTime),
      cops: this.copCount,
      skids: this.skids.count,
    }
  }

  private toggleMute(): void {
    this.audio.unlock()
    this.audio.setMuted(!this.audio.muted)
    this.syncMute()
  }

  private syncMute(): void {
    const button = document.getElementById('mute')
    if (!button) return
    button.setAttribute('aria-pressed', this.audio.muted ? 'true' : 'false')
    button.setAttribute('aria-label', this.audio.muted ? '打开声音' : '关闭声音')
    button.classList.toggle('is-muted', this.audio.muted)
  }

  private makeActor(kind: 'player' | 'police'): Actor {
    const art = getArt()
    const body = createVehicle()
    body.radius = BODY_RADIUS
    const group = new THREE.Group()
    const map = kind === 'player' ? art.taxi : art.police
    const mat = new THREE.MeshLambertMaterial({
      map,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: map,
      emissiveIntensity: kind === 'player' ? 0.78 : 0.62,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
    })
    const bodyMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 2.58), mat)
    bodyMesh.rotation.x = -Math.PI / 2
    bodyMesh.position.y = 0.22
    group.add(bodyMesh)

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.15, 2.9),
      new THREE.MeshBasicMaterial({
        map: art.radial,
        color: 0x000000,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.035
    shadow.renderOrder = 3
    group.add(shadow)

    const actor: Actor = {
      body,
      group,
      kind,
      bodyMesh,
      phase: Math.random() * Math.PI * 2,
      stuck: 0,
      active: true,
    }

    if (kind === 'player') {
      const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 22),
        new THREE.MeshBasicMaterial({
          map: art.headlight,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          fog: false,
        }),
      )
      decal.rotation.x = -Math.PI / 2
      decal.position.set(0, 0.09, -11)
      decal.renderOrder = 4
      group.add(decal)
    } else {
      const redLight = new THREE.PointLight(0xff2244, 0, 24, 2)
      redLight.position.set(-0.42, 1.45, -0.1)
      const blueLight = new THREE.PointLight(0x3aa6ff, 0, 24, 2)
      blueLight.position.set(0.42, 1.45, -0.1)
      group.add(redLight, blueLight)
      actor.redLight = redLight
      actor.blueLight = blueLight

      const glow = (color: number) =>
        new THREE.MeshBasicMaterial({
          map: art.radial,
          color,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          fog: false,
          opacity: 0.5,
        })
      const redGlow = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), glow(0xff3358))
      redGlow.rotation.x = -Math.PI / 2
      redGlow.position.set(-1.15, 0.055, 0)
      redGlow.renderOrder = 3
      const blueGlow = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), glow(0x3aa0ff))
      blueGlow.rotation.x = -Math.PI / 2
      blueGlow.position.set(1.15, 0.055, 0)
      blueGlow.renderOrder = 3
      group.add(redGlow, blueGlow)
      actor.redGlow = redGlow
      actor.blueGlow = blueGlow

      const redBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.2, 0.34),
        new THREE.MeshBasicMaterial({ color: 0xff2244, toneMapped: false }),
      )
      redBox.position.set(-0.28, 0.46, -0.15)
      const blueBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.2, 0.34),
        new THREE.MeshBasicMaterial({ color: 0x46b4ff, toneMapped: false }),
      )
      blueBox.position.set(0.3, 0.46, -0.15)
      group.add(redBox, blueBox)
      actor.redBox = redBox
      actor.blueBox = blueBox
    }

    this.scene.add(group)
    return actor
  }

  private resetVehicle(body: Vehicle, x: number, z: number, heading: number, speed: number): void {
    body.x = x
    body.z = z
    body.heading = heading
    body.vx = Math.cos(heading) * speed
    body.vz = Math.sin(heading) * speed
    body.angVel = 0
    body.prevSteer = 0
    body.steer = 0
    body.throttle = 1
    body.accelScale = 1
    body.maxSpeedScale = 1
    body.gripScale = 1
    body.skidOn = false
    body.frameImpact = 0
    body.sparkCd = 0
  }

  private placeCop(actor: Actor, minDist: number, maxDist: number): void {
    const player = this.player.body
    const spots = intersectionsInRing(player.x, player.z, minDist, maxDist)
    const taken = this.cops.filter((cop) => cop.active && cop !== actor)
    let pick = spots.find((spot) => taken.every((cop) => Math.hypot(cop.body.x - spot.x, cop.body.z - spot.z) > 8))
    if (!pick && spots.length > 0) pick = spots[Math.floor(Math.random() * spots.length)]
    const x = pick?.x ?? player.x + minDist
    const z = pick?.z ?? player.z
    const heading = Math.atan2(player.z - z, player.x - x)
    this.resetVehicle(actor.body, x, z, heading, 9)
    actor.stuck = 0
  }

  private applyControl(dt: number): void {
    const player = this.player.body
    if (this.mode === 'playing') {
      player.steer = this.readSteer()
      player.throttle = 1
      player.accelScale = 1
      player.maxSpeedScale = 1
      player.gripScale = 1
    } else if (this.mode === 'title') {
      player.steer = this.attractSteer()
      player.throttle = 1
      player.accelScale = 1
      player.maxSpeedScale = 1
      if (player.speed < 1.4) this.playerStuck += dt
      else this.playerStuck = 0
      if (this.playerStuck > 1.15) {
        player.heading += 2.4
        player.vx = Math.cos(player.heading) * 8
        player.vz = Math.sin(player.heading) * 8
        player.angVel = 0
        this.playerStuck = 0
      }
    } else {
      player.steer = 0
      player.throttle = 0
    }

    const limit = this.mode === 'title' ? 3 : this.copCount
    for (let i = 0; i < this.cops.length; i++) {
      const cop = this.cops[i]
      cop.active = i < limit
      if (!cop.active) {
        cop.body.steer = 0
        cop.body.throttle = 0
        continue
      }
      this.driveCop(cop, dt)
    }
  }

  private readSteer(): number {
    let steer = 0
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) steer -= 1
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) steer += 1
    steer += this.pointerSteer
    return clamp(steer, -1, 1)
  }

  private attractSteer(): number {
    let steer = Math.sin(this.clock * 0.72)
    if (steer > 0.38) steer = 1
    else if (steer < -0.38) steer = -1
    else steer = 0
    if (Math.sin(this.clock * 0.29) > 0.92) steer = steer === 0 ? 1 : -steer
    return this.avoidWalls(this.player.body, steer)
  }

  private driveCop(actor: Actor, dt: number): void {
    const body = actor.body
    const player = this.player.body
    const dist = Math.hypot(player.x - body.x, player.z - body.z)
    if (dist > 64) {
      this.placeCop(actor, 22, 36)
      return
    }
    if (body.speed < 1.25 && dist > 6) actor.stuck += dt
    else actor.stuck = Math.max(0, actor.stuck - dt)
    if (actor.stuck > 1.45) {
      body.heading += 2.2
      body.vx = Math.cos(body.heading) * 7
      body.vz = Math.sin(body.heading) * 7
      body.angVel = 0
      actor.stuck = 0
    }
    const flank = actor.phase > 4 ? 2.6 : actor.phase > 2 ? -2.6 : 0
    const tx = player.x + player.vx * 0.38 - Math.sin(player.heading) * flank
    const tz = player.z + player.vz * 0.38 + Math.cos(player.heading) * flank
    let steer = this.steerToward(body, tx, tz)
    steer = this.avoidWalls(body, steer + Math.sin(this.clock * 1.6 + actor.phase) * 0.06)
    body.steer = steer
    let accel = 0.96
    let maxSpeed = 0.98
    if (dist > 16) {
      const t = Math.min(1, (dist - 16) / 28)
      accel += t * 0.48
      maxSpeed += t * 0.18
    }
    body.accelScale = accel
    body.maxSpeedScale = maxSpeed
    body.gripScale = 0.8
    body.throttle = 1
  }

  private steerToward(body: Vehicle, tx: number, tz: number): number {
    const desired = Math.atan2(tz - body.z, tx - body.x)
    return clamp(wrapAngle(desired - body.heading) / 0.4, -1, 1)
  }

  /** Positive steer yaws toward +Z. Probes on +angle are that side of the nose. */
  private avoidWalls(body: Vehicle, steer: number): number {
    const look = 3.3 + Math.min(5.2, Math.max(body.speed, 3) * 0.26)
    const blocked = (angle: number, dist: number) => {
      const x = body.x + Math.cos(body.heading + angle) * dist
      const z = body.z + Math.sin(body.heading + angle) * dist
      return isBlocked(x, z, 0.72)
    }
    if (blocked(0, look) || blocked(0, look * 0.55)) {
      const posBlocked = blocked(0.9, look * 0.72)
      const negBlocked = blocked(-0.9, look * 0.72)
      if (posBlocked !== negBlocked) return posBlocked ? -1 : 1
      return steer >= 0 ? -1 : 1
    }
    let next = steer
    if (blocked(0.55, 2.5)) next -= 0.9
    if (blocked(-0.55, 2.5)) next += 0.9
    return clamp(next, -1, 1)
  }

  private actors(): Actor[] {
    const list: Actor[] = []
    if (this.player.active) list.push(this.player)
    for (const cop of this.cops) if (cop.active) list.push(cop)
    return list
  }

  private playerAndCops(): Actor[] {
    return [this.player, ...this.cops]
  }

  private simulate(dt: number): void {
    const actors = this.actors()
    for (const actor of actors) {
      stepVehicle(actor.body, dt, this.city.gripAt(actor.body.x, actor.body.z))
    }
    for (let iter = 0; iter < 3; iter++) {
      for (const actor of actors) collideBuildings(actor.body, this.city.rects)
      for (let i = 0; i < actors.length; i++) {
        for (let j = i + 1; j < actors.length; j++) collideVehicles(actors[i].body, actors[j].body)
      }
      for (const actor of actors) {
        for (const cone of this.city.cones) {
          if (!cone.solid) continue
          const dx = actor.body.x - cone.x
          const dz = actor.body.z - cone.z
          if (dx * dx + dz * dz > 9) continue
          collideCone(actor.body, cone)
        }
      }
    }
  }

  private resolveImpacts(): void {
    for (const actor of this.actors()) {
      const impact = actor.body.frameImpact
      if (impact > IMPACT_SPARK && actor.body.sparkCd <= 0) {
        this.particles.burst(actor.body.hitX, actor.body.hitZ, actor.body.hitNx, actor.body.hitNz, impact)
        actor.body.sparkCd = 0.1
        if (impact > 6.5) this.audio.crash(impact)
        if (actor.kind === 'player') this.shake = Math.min(1.5, this.shake + impact * 0.04)
      }
      if (actor.kind === 'player' && this.mode === 'playing' && impact > IMPACT_DAMAGE && this.invuln <= 0) {
        this.hurt((impact - IMPACT_DAMAGE) * DAMAGE_SCALE)
      }
    }
  }

  private hurt(amount: number): void {
    if (this.mode !== 'playing') return
    this.health = Math.max(0, this.health - amount)
    this.invuln = INVULN
    this.hitFlash = Math.min(1, 0.4 + amount / 38)
    this.damaged = true
    this.hardHits += 1
    this.shake = Math.min(1.6, this.shake + amount * 0.018)
    try {
      navigator.vibrate?.(amount > 18 ? 34 : 14)
    } catch {
      /* some browsers reject vibrate */
    }
    if (this.health <= 0) this.die()
  }

  private die(): void {
    if (this.mode !== 'playing') return
    this.mode = 'dead'
    this.health = 0
    this.player.body.throttle = 0
    this.player.body.steer = 0
    this.hitFlash = 1
    this.audio.crash(18)
    this.particles.burst(this.player.body.x, this.player.body.z, 0.2, 0.9, 20)
    this.particles.burst(this.player.body.x, this.player.body.z, -0.6, 0.3, 16)
    try {
      navigator.vibrate?.(80)
    } catch {
      /* ignore */
    }
  }

  private escalate(): void {
    if (this.mode !== 'playing') return
    const want = this.runTime < 14 ? 2 : this.runTime < 32 ? 3 : this.runTime < 55 ? 4 : 5
    if (want > this.copCount && this.copCount < MAX_COPS) {
      const cop = this.cops[this.copCount]
      cop.active = true
      this.placeCop(cop, 18, 32)
      this.copCount += 1
    }
    this.maxCops = Math.max(this.maxCops, this.copCount)
  }

  private stamp(body: Vehicle): void {
    const drifting = body.speed > 2.7 && (Math.abs(body.lateral) > 1.02 || Math.abs(body.angVel) > 0.92)
    if (!drifting) {
      body.skidOn = false
      return
    }
    const c = Math.cos(body.heading)
    const s = Math.sin(body.heading)
    const x = body.x - c * 0.48
    const z = body.z - s * 0.48
    const width = 1.05 + Math.min(0.55, Math.abs(body.lateral) * 0.05 + Math.abs(body.angVel) * 0.04)
    const dist = Math.hypot(x - body.skidX, z - body.skidZ)
    if (!body.skidOn || dist > 2.2) {
      this.seedSkid(body, x, z, width)
      return
    }
    if (dist < 0.16) return
    const px = (-(z - body.skidZ) / dist) * width * 0.5
    const pz = ((x - body.skidX) / dist) * width * 0.5
    const lx = x + px
    const lz = z + pz
    const rx = x - px
    const rz = z - pz
    this.skids.span(body.skidLX, body.skidLZ, body.skidRX, body.skidRZ, rx, rz, lx, lz)
    body.skidLX = lx
    body.skidLZ = lz
    body.skidRX = rx
    body.skidRZ = rz
    body.skidX = x
    body.skidZ = z
  }

  private seedSkid(body: Vehicle, x: number, z: number, width: number): void {
    const c = Math.cos(body.heading)
    const s = Math.sin(body.heading)
    const px = -s * width * 0.5
    const pz = c * width * 0.5
    body.skidOn = true
    body.skidX = x
    body.skidZ = z
    body.skidLX = x + px
    body.skidLZ = z + pz
    body.skidRX = x - px
    body.skidRZ = z - pz
  }

  private syncActor(actor: Actor): void {
    actor.group.visible = actor.active
    if (!actor.active) return
    const body = actor.body
    actor.group.position.set(body.x, 0, body.z)
    actor.group.up.set(0, 1, 0)
    actor.group.lookAt(body.x + Math.cos(body.heading), 0, body.z + Math.sin(body.heading))
    const blink = actor.kind === 'player' && this.mode === 'playing' && this.invuln > 0
    actor.bodyMesh.visible = blink ? Math.sin(this.clock * 46) > 0 : true
  }

  private updateBeams(): void {
    const body = this.player.body
    const c = Math.cos(body.heading)
    const s = Math.sin(body.heading)
    this.spot.position.set(body.x + c * 0.85, 1.2, body.z + s * 0.85)
    this.spot.target.position.set(body.x + c * 18, 0.12, body.z + s * 18)
    this.spot.target.updateMatrixWorld()

    for (const cop of this.cops) {
      const on = Math.sin(this.clock * 9.4 + cop.phase) > 0
      const live = cop.active
      if (cop.redLight) cop.redLight.intensity = live ? (on ? SIREN_ON : SIREN_OFF) : 0
      if (cop.blueLight) cop.blueLight.intensity = live ? (on ? SIREN_OFF : SIREN_ON) : 0
      const redMat = cop.redGlow?.material as THREE.MeshBasicMaterial | undefined
      const blueMat = cop.blueGlow?.material as THREE.MeshBasicMaterial | undefined
      if (redMat) redMat.opacity = live ? (on ? 0.72 : 0.1) : 0
      if (blueMat) blueMat.opacity = live ? (on ? 0.1 : 0.66) : 0
      const redBox = cop.redBox?.material as THREE.MeshBasicMaterial | undefined
      const blueBox = cop.blueBox?.material as THREE.MeshBasicMaterial | undefined
      if (redBox) redBox.color.setHex(on ? 0xff3355 : 0x3a1018)
      if (blueBox) blueBox.color.setHex(on ? 0x9fd8ff : 0x102030)
    }

    const nearest = this.city.nearestLamps(body.x, body.z, this.streets.length)
    for (let i = 0; i < this.streets.length; i++) {
      const lamp = nearest[i]
      const light = this.streets[i]
      if (!lamp || lamp.d2 > 26 * 26) {
        light.intensity = 0
        continue
      }
      light.intensity = STREET_INTENSITY
      light.position.set(lamp.x, 3.3, lamp.z)
    }
  }

  private updateAudio(): void {
    let nearest = 999
    for (const cop of this.cops) {
      if (!cop.active) continue
      const dist = Math.hypot(cop.body.x - this.player.body.x, cop.body.z - this.player.body.z)
      if (dist < nearest) nearest = dist
    }
    const siren = this.mode === 'title' ? 0 : Math.max(0, 1 - nearest / 34)
    const slip = Math.abs(this.player.body.lateral) + Math.abs(this.player.body.angVel) * 0.45
    const speed = this.mode === 'dead' ? this.player.body.speed * 0.35 : this.player.body.speed
    this.audio.update(speed, slip, siren, this.clock)
  }

  private updateCamera(): void {
    const body = this.player.body
    const playing = this.mode === 'playing'
    const bias = playing ? this.viewH * 0.12 : -this.viewH * 0.15
    const mag = this.shake * 0.45
    const sx = Math.sin(this.clock * 47) * mag
    const sz = Math.cos(this.clock * 53) * mag
    const lookX = body.x + sx
    const lookZ = body.z - bias + sz
    this.camera.up.set(0, 0, -1)
    this.camera.position.set(lookX, Math.cos(CAMERA_TILT) * CAMERA_DIST, lookZ + Math.sin(CAMERA_TILT) * CAMERA_DIST)
    this.camera.lookAt(lookX, 0, lookZ)
  }

  private refreshHud(): void {
    const app = document.getElementById('app')
    if (app) app.dataset.mode = this.mode
    document.getElementById('title')?.classList.toggle('show', this.mode === 'title')
    document.getElementById('over')?.classList.toggle('show', this.mode === 'dead')
    const hp = document.getElementById('hp')
    const fill = document.getElementById('hp-fill')
    if (hp && fill) {
      hp.hidden = !(this.mode === 'playing' && this.damaged)
      fill.style.width = `${Math.max(0, this.health)}%`
    }
    const hurt = document.getElementById('hurt')
    if (hurt) {
      const low = this.mode === 'playing' && this.health < 34 ? 0.14 + Math.sin(this.clock * 6) * 0.08 : 0
      hurt.style.opacity = String(Math.max(this.hitFlash, low))
    }
    if (this.mode !== 'dead') return
    const time = document.getElementById('stat-time')
    const cops = document.getElementById('stat-cops')
    const hits = document.getElementById('stat-hits')
    const flavor = document.getElementById('flavor')
    if (time) time.textContent = formatTime(this.runTime)
    if (cops) cops.textContent = String(this.maxCops)
    if (hits) hits.textContent = String(this.hardHits)
    if (flavor) flavor.textContent = flavorText(this.runTime)
  }
}
