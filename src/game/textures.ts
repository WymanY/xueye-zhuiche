import * as THREE from 'three'
import { hash } from './math'

function texFrom(canvas: HTMLCanvasElement, pixelated: boolean, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = pixelated ? THREE.NearestFilter : THREE.LinearFilter
  tex.minFilter = pixelated ? THREE.NearestFilter : THREE.LinearFilter
  tex.generateMipmaps = false
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}

function valueNoise(x: number, y: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = hash(x0, y0)
  const b = hash(x0 + 1, y0)
  const c = hash(x0, y0 + 1)
  const d = hash(x0 + 1, y0 + 1)
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

function fbm(x: number, y: number): number {
  let v = 0
  let a = 0.55
  let f = 1
  for (let i = 0; i < 4; i++) {
    v += a * valueNoise(x * f, y * f)
    f *= 2.05
    a *= 0.5
  }
  return v
}

function makeAsphalt(): THREE.CanvasTexture {
  const s = 64
  const canvas = document.createElement('canvas')
  canvas.width = s
  canvas.height = s
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d')
  const img = ctx.createImageData(s, s)
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const n = hash(x, y)
      const n2 = hash(x * 3 + 1, y * 5 + 2)
      let r = 78 + n * 28
      let g = 86 + n * 26
      let b = 102 + n * 24
      if (n2 > 0.93) {
        const w = 200 + n * 40
        r = g = b = w
      } else if (n2 < 0.045) {
        r *= 0.62
        g *= 0.64
        b *= 0.7
      }
      if ((x + y * 2) % 17 === 0 && n > 0.62) {
        r *= 0.72
        g *= 0.72
        b *= 0.78
      }
      const i = (y * s + x) * 4
      img.data[i] = r
      img.data[i + 1] = g
      img.data[i + 2] = b
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return texFrom(canvas, true, true)
}

function makeRoof(seed: number): THREE.CanvasTexture {
  const s = 32
  const canvas = document.createElement('canvas')
  canvas.width = s
  canvas.height = s
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d')
  const img = ctx.createImageData(s, s)
  const tint = seed % 3
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const n = hash(x + seed * 13, y + seed)
      let r = 28 + n * 14
      let g = 34 + n * 14
      let b = 48 + n * 16
      if (tint === 1) {
        r += 6
        b += 10
      } else if (tint === 2) {
        g += 5
        b += 4
      }
      const i = (y * s + x) * 4
      img.data[i] = r
      img.data[i + 1] = g
      img.data[i + 2] = b
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return texFrom(canvas, true, true)
}

const WINDOW_COLORS: Array<[number, number, number]> = [
  [255, 186, 74],
  [255, 214, 130],
  [255, 140, 54],
  [255, 228, 170],
  [150, 196, 255],
]

export interface WallTextures {
  map: THREE.CanvasTexture
  emissive: THREE.CanvasTexture
}

function makeWall(seed: number): WallTextures {
  const w = 48
  const h = 24
  const mapCanvas = document.createElement('canvas')
  const emCanvas = document.createElement('canvas')
  mapCanvas.width = emCanvas.width = w
  mapCanvas.height = emCanvas.height = h
  const mapCtx = mapCanvas.getContext('2d')
  const emCtx = emCanvas.getContext('2d')
  if (!mapCtx || !emCtx) throw new Error('2d')
  const mapImg = mapCtx.createImageData(w, h)
  const emImg = emCtx.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = hash(x + seed * 9, y + 3)
      let r = 52 + n * 18
      let g = 60 + n * 16
      let b = 82 + n * 20
      if (y > h - 6) {
        r *= 0.78
        g *= 0.78
        b *= 0.82
      }
      let er = 0
      let eg = 0
      let eb = 0
      const inWindowBand = y >= 3 && y <= 18
      const col = Math.floor(x / 6)
      const localX = x % 6
      if (inWindowBand && localX >= 1 && localX <= 3) {
        const lit = hash(col + seed * 17, seed + 4) > 0.28
        if (lit) {
          const pal = WINDOW_COLORS[Math.floor(hash(col + 2, seed) * WINDOW_COLORS.length) % WINDOW_COLORS.length]
          r = pal[0]
          g = pal[1]
          b = pal[2]
          er = pal[0]
          eg = pal[1]
          eb = pal[2]
        } else {
          r = 10
          g = 12
          b = 18
        }
      }
      if (x === 0 || x === w - 1) {
        r = 6
        g = 8
        b = 12
        er = eg = eb = 0
      }
      const i = (y * w + x) * 4
      mapImg.data[i] = r
      mapImg.data[i + 1] = g
      mapImg.data[i + 2] = b
      mapImg.data[i + 3] = 255
      emImg.data[i] = er
      emImg.data[i + 1] = eg
      emImg.data[i + 2] = eb
      emImg.data[i + 3] = 255
    }
  }
  mapCtx.putImageData(mapImg, 0, 0)
  emCtx.putImageData(emImg, 0, 0)
  return { map: texFrom(mapCanvas, true, true), emissive: texFrom(emCanvas, true, true) }
}

function makeCar(kind: 'taxi' | 'police'): THREE.CanvasTexture {
  const w = 16
  const h = 28
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d')
  ctx.clearRect(0, 0, w, h)
  const px = (x: number, y: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, 1, 1)
  }
  const rect = (x: number, y: number, rw: number, rh: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, rw, rh)
  }
  const taxi = kind === 'taxi'
  const body = taxi ? '#f0c01a' : '#1a3c92'
  const hi = taxi ? '#ffe56a' : '#3d64c8'
  const lo = taxi ? '#c49210' : '#10245c'
  const glass = taxi ? '#1a2430' : '#101820'
  const outline = taxi ? '#6e5010' : '#081228'
  const wheel = '#121418'

  rect(1, 8, 3, 5, wheel)
  rect(12, 8, 3, 5, wheel)
  rect(1, 18, 3, 5, wheel)
  rect(12, 18, 3, 5, wheel)
  rect(3, 2, 10, 24, outline)
  rect(4, 3, 8, 22, body)
  rect(5, 4, 6, 5, hi)
  rect(5, 9, 6, 5, glass)
  px(6, 10, taxi ? '#314050' : '#243240')
  px(7, 10, taxi ? '#314050' : '#243240')
  px(8, 10, taxi ? '#314050' : '#243240')
  px(9, 10, taxi ? '#314050' : '#243240')
  rect(5, 15, 6, 4, lo)
  rect(5, 20, 6, 3, glass)
  px(4, 2, '#f7f9ff')
  px(5, 2, '#f7f9ff')
  px(10, 2, '#f7f9ff')
  px(11, 2, '#f7f9ff')
  px(4, 25, '#ff3048')
  px(5, 25, '#ff3048')
  px(10, 25, '#ff3048')
  px(11, 25, '#ff3048')
  if (taxi) {
    rect(6, 16, 4, 2, '#fff1a8')
    px(6, 16, '#1a1a1a')
    px(8, 16, '#1a1a1a')
  } else {
    rect(4, 15, 8, 1, '#d5e4ff')
    px(7, 14, '#ff2a3c')
    px(8, 14, '#3ec0ff')
  }
  return texFrom(canvas, true)
}

function makeCone(): THREE.CanvasTexture {
  const s = 16
  const canvas = document.createElement('canvas')
  canvas.width = s
  canvas.height = s
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d')
  const img = ctx.createImageData(s, s)
  const cx = (s - 1) / 2
  const cy = (s - 1) / 2
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const d = Math.hypot(x - cx, y - cy)
      const i = (y * s + x) * 4
      if (d > 6.2) {
        img.data[i + 3] = 0
        continue
      }
      let r = 255
      let g = 92
      let b = 28
      if (d > 5.1) {
        r = 90
        g = 32
        b = 12
      } else if (d > 3.2 && d < 4.5) {
        r = 245
        g = 236
        b = 220
      } else if (d < 1.6) {
        r = 210
        g = 70
        b = 16
      }
      img.data[i] = r
      img.data[i + 1] = g
      img.data[i + 2] = b
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return texFrom(canvas, true)
}

function makeRadial(): THREE.CanvasTexture {
  const s = 128
  const canvas = document.createElement('canvas')
  canvas.width = s
  canvas.height = s
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d')
  const img = ctx.createImageData(s, s)
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = (x / (s - 1)) * 2 - 1
      const v = (y / (s - 1)) * 2 - 1
      const d = Math.sqrt(u * u + v * v)
      const a = d >= 1 ? 0 : Math.pow(1 - d, 1.85)
      const i = (y * s + x) * 4
      img.data[i] = 255
      img.data[i + 1] = 255
      img.data[i + 2] = 255
      img.data[i + 3] = Math.round(a * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  return texFrom(canvas, false)
}

/** Bright at the bottom of the canvas (near the bumper), fading toward the top. */
function makeHeadlight(): THREE.CanvasTexture {
  const s = 256
  const canvas = document.createElement('canvas')
  canvas.width = s
  canvas.height = s
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d')
  const img = ctx.createImageData(s, s)
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = (x / (s - 1)) * 2 - 1
      const along = 1 - y / (s - 1)
      const half = 0.06 + along * 0.95
      const edge = Math.abs(u) / half
      let k = 0
      if (edge < 1) {
        const soft = 1 - Math.pow(edge, 1.35)
        const fall = Math.pow(1 - along, 0.55)
        k = fall * soft
      }
      const i = (y * s + x) * 4
      img.data[i] = 255
      img.data[i + 1] = 250
      img.data[i + 2] = 236
      img.data[i + 3] = Math.max(0, Math.min(255, Math.round(k * 230)))
    }
  }
  ctx.putImageData(img, 0, 0)
  return texFrom(canvas, false)
}

function makePatch(kind: 0 | 1): THREE.CanvasTexture {
  const s = 64
  const canvas = document.createElement('canvas')
  canvas.width = s
  canvas.height = s
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d')
  const img = ctx.createImageData(s, s)
  const seed = kind === 0 ? 2.2 : 9.4
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = (x / s) * 3.2
      const v = (y / s) * 3.2
      const n = fbm(u + seed, v + seed * 0.7)
      const cx = x / (s - 1) - 0.5
      const cy = y / (s - 1) - 0.5
      const fall = Math.max(0, 1 - Math.hypot(cx, cy) * 2.05)
      const mask = Math.max(0, n - 0.38) * fall
      const i = (y * s + x) * 4
      if (kind === 0) {
        img.data[i] = 214
        img.data[i + 1] = 224
        img.data[i + 2] = 232
        img.data[i + 3] = Math.round(Math.min(1, mask * 2.4) * 190)
      } else {
        img.data[i] = 18
        img.data[i + 1] = 20
        img.data[i + 2] = 26
        img.data[i + 3] = Math.round(Math.min(1, mask * 2.6) * 160)
      }
    }
  }
  ctx.putImageData(img, 0, 0)
  return texFrom(canvas, true)
}

function makeSquare(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 4
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 4, 4)
  return texFrom(canvas, true)
}

export interface ArtSet {
  asphalt: THREE.CanvasTexture
  roofs: THREE.CanvasTexture[]
  walls: WallTextures[]
  taxi: THREE.CanvasTexture
  police: THREE.CanvasTexture
  cone: THREE.CanvasTexture
  radial: THREE.CanvasTexture
  headlight: THREE.CanvasTexture
  snowPatch: THREE.CanvasTexture
  dirtPatch: THREE.CanvasTexture
  square: THREE.CanvasTexture
}

let cached: ArtSet | null = null

export function getArt(): ArtSet {
  if (cached) return cached
  cached = {
    asphalt: makeAsphalt(),
    roofs: [0, 1, 2, 3].map((i) => makeRoof(i + 1)),
    walls: [0, 1, 2, 3, 4, 5].map((i) => makeWall(i + 1)),
    taxi: makeCar('taxi'),
    police: makeCar('police'),
    cone: makeCone(),
    radial: makeRadial(),
    headlight: makeHeadlight(),
    snowPatch: makePatch(0),
    dirtPatch: makePatch(1),
    square: makeSquare(),
  }
  return cached
}
