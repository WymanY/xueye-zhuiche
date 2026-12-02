/**
 * Original synthesis only: a low engine, a hiss while sliding, a two-tone siren,
 * and a noise burst on impact. Nothing here is a recorded commercial track.
 */
export class AudioBus {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private engine: OscillatorNode | null = null
  private engine2: OscillatorNode | null = null
  private engineGain: GainNode | null = null
  private filter: BiquadFilterNode | null = null
  private hissGain: GainNode | null = null
  private siren: OscillatorNode | null = null
  private sirenGain: GainNode | null = null
  private noise: AudioBuffer | null = null
  private failed = false
  muted = false
  private unlocked = false

  private build(): void {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) {
      this.failed = true
      return
    }
    const ctx = new Ctx()
    this.ctx = ctx
    const master = ctx.createGain()
    master.gain.value = 0
    master.connect(ctx.destination)
    this.master = master

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 220
    filter.Q.value = 0.7
    this.filter = filter

    const engineGain = ctx.createGain()
    engineGain.gain.value = 0
    this.engineGain = engineGain
    filter.connect(engineGain).connect(master)

    const engine = ctx.createOscillator()
    engine.type = 'sawtooth'
    engine.frequency.value = 48
    engine.connect(filter)
    engine.start()
    this.engine = engine

    const engine2 = ctx.createOscillator()
    engine2.type = 'triangle'
    engine2.frequency.value = 96
    const g2 = ctx.createGain()
    g2.gain.value = 0.25
    engine2.connect(g2).connect(filter)
    engine2.start()
    this.engine2 = engine2

    const hiss = ctx.createBufferSource()
    const noiseLen = ctx.sampleRate * 1
    const noise = ctx.createBuffer(1, noiseLen, ctx.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1
    this.noise = noise
    hiss.buffer = noise
    hiss.loop = true
    const hissFilter = ctx.createBiquadFilter()
    hissFilter.type = 'bandpass'
    hissFilter.frequency.value = 900
    hissFilter.Q.value = 0.6
    const hissGain = ctx.createGain()
    hissGain.gain.value = 0
    this.hissGain = hissGain
    hiss.connect(hissFilter).connect(hissGain).connect(master)
    hiss.start()

    const siren = ctx.createOscillator()
    siren.type = 'sine'
    siren.frequency.value = 620
    const sirenGain = ctx.createGain()
    sirenGain.gain.value = 0
    this.sirenGain = sirenGain
    siren.connect(sirenGain).connect(master)
    siren.start()
    this.siren = siren
  }

  unlock(): void {
    if (this.failed) return
    try {
      if (!this.ctx) this.build()
      if (!this.ctx || !this.master) return
      void this.ctx.resume()
      this.unlocked = true
      this.master.gain.value = this.muted ? 0 : 0.9
    } catch {
      this.failed = true
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.master) this.master.gain.value = muted || !this.unlocked ? 0 : 0.9
    try {
      localStorage.setItem('snow-night-mute', muted ? '1' : '0')
    } catch {
      /* private mode */
    }
  }

  loadMute(): void {
    try {
      this.muted = localStorage.getItem('snow-night-mute') === '1'
    } catch {
      this.muted = false
    }
  }

  update(speed: number, slip: number, sirenAmount: number, time: number): void {
    if (!this.ctx || !this.unlocked || this.failed || !this.engine || !this.engine2 || !this.filter || !this.engineGain || !this.hissGain || !this.siren || !this.sirenGain) {
      return
    }
    const sp = Math.max(0, speed)
    this.engine.frequency.value = 42 + sp * 2.15
    this.engine2.frequency.value = 84 + sp * 4.1
    this.filter.frequency.value = 160 + sp * 16 + slip * 40
    this.engineGain.gain.value = Math.min(0.09, 0.012 + sp * 0.0032)
    this.hissGain.gain.value = Math.min(0.05, Math.max(0, slip - 1.2) * 0.012)
    const hi = Math.sin(time * 7.2) > 0
    this.siren.frequency.value = hi ? 780 : 540
    this.sirenGain.gain.value = Math.min(0.035, sirenAmount * 0.04)
  }

  crash(amount: number): void {
    if (!this.ctx || !this.noise || !this.master || !this.unlocked || this.muted || this.failed) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 380 + amount * 28
    const gain = this.ctx.createGain()
    const t = this.ctx.currentTime
    const peak = Math.min(0.28, 0.05 + amount * 0.012)
    gain.gain.setValueAtTime(peak, t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32)
    src.connect(filter).connect(gain).connect(this.master)
    src.start()
    try {
      src.stop(t + 0.34)
    } catch {
      /* already stopped */
    }
  }
}
