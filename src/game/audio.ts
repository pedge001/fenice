export class Wind {
  private ctx: AudioContext | null = null
  private gust: GainNode | null = null
  private tone: GainNode | null = null
  enabled = true

  toggle(): boolean {
    this.enabled = !this.enabled
    this.apply(0, false)
    return this.enabled
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let last = 0
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1
      last = last * 0.96 + white * 0.04
      data[i] = last * 3.2
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 700
    const gust = ctx.createGain()
    gust.gain.value = 0
    source.connect(filter)
    filter.connect(gust)
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    osc.frequency.value = 90
    const tone = ctx.createGain()
    tone.gain.value = 0
    osc.connect(tone)
    const master = ctx.createGain()
    master.gain.value = 0.9
    gust.connect(master)
    tone.connect(master)
    master.connect(ctx.destination)
    source.start()
    osc.start()
    this.ctx = ctx
    this.gust = gust
    this.tone = tone
  }

  apply(speed: number, boosting: boolean): void {
    if (!this.ctx || !this.gust || !this.tone) return
    const now = this.ctx.currentTime
    const wind = this.enabled ? Math.min(0.07, speed / 900) : 0
    const roar = this.enabled && boosting ? 0.015 : 0
    this.gust.gain.setTargetAtTime(wind, now, 0.08)
    this.tone.gain.setTargetAtTime(roar, now, 0.05)
  }
}
