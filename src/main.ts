import { ACESFilmicToneMapping, SRGBColorSpace, WebGLRenderer } from 'three'
import { Game } from './game/Game'
import './style.css'

const canvas = document.getElementById('view')
const fail = document.getElementById('fail')

function viewport(): { w: number; h: number } {
  const view = window.visualViewport
  return {
    w: Math.round(view?.width ?? window.innerWidth),
    h: Math.round(view?.height ?? window.innerHeight),
  }
}

function showFail(): void {
  if (fail) fail.hidden = false
}

if (!(canvas instanceof HTMLCanvasElement)) {
  showFail()
} else {
  let renderer: WebGLRenderer | null = null
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    })
    renderer.outputColorSpace = SRGBColorSpace
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.2
    renderer.setClearColor(0x07090e, 1)
    if (!renderer.getContext()) {
      showFail()
      renderer = null
    }
  } catch {
    showFail()
    renderer = null
  }

  if (renderer) {
    const game = new Game()
    const gl = renderer
    if (import.meta.env.DEV) window.__game = game
    const fit = () => {
      const { w, h } = viewport()
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      gl.setPixelRatio(ratio)
      gl.setSize(w, h, false)
      game.resize(w, h, ratio)
    }
    fit()
    game.attachInput(canvas)
    window.addEventListener('resize', fit)
    window.visualViewport?.addEventListener('resize', fit)
    let last = performance.now()
    const frame = (now: number) => {
      requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      game.update(dt)
      gl.render(game.scene, game.camera)
    }
    requestAnimationFrame(frame)
  }
}
