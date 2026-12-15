import type { Cue } from './feedback'
import { clamp } from './math'

/** All voices, including the stadium reflections, pass through the same mute bus. */
export class Wind {
  private ctx?: AudioContext
  private master?: GainNode
  private noise?: AudioBuffer
  private gust?: GainNode
  private air?: BiquadFilterNode
  private crowd?: GainNode
  private pan?: StereoPannerNode
  private echo?: DelayNode
  enabled = true

  toggle() {
    this.enabled = !this.enabled
    if (this.ctx) this.master?.gain.setTargetAtTime(this.enabled ? 0.78 : 0, this.ctx.currentTime, 0.012)
    return this.enabled
  }
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    const Ctx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const c = (this.ctx = new Ctx())
    const master = (this.master = c.createGain())
    master.gain.value = this.enabled ? 0.78 : 0
    const limiter = c.createDynamicsCompressor()
    master.connect(limiter).connect(c.destination)
    const buf = (this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate))
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    const bed = (hz: number, type: BiquadFilterType, offset: number) => {
      const source = c.createBufferSource(),
        filter = c.createBiquadFilter(),
        gain = c.createGain()
      source.buffer = buf
      source.loop = true
      filter.type = type
      filter.frequency.value = hz
      gain.gain.value = 0
      source.connect(filter).connect(gain)
      source.start(0, offset)
      return { gain, filter }
    }
    const gust = bed(480, 'lowpass', 0)
    this.gust = gust.gain
    this.air = gust.filter
    this.pan = c.createStereoPanner()
    this.gust.connect(this.pan).connect(master)
    this.crowd = bed(640, 'bandpass', 1.17).gain
    this.crowd.connect(master)
    const echo = (this.echo = c.createDelay())
    echo.delayTime.value = 0.172
    const tail = c.createGain(),
      filter = c.createBiquadFilter()
    filter.frequency.value = 2100
    tail.gain.value = 0.29
    echo.connect(filter).connect(tail)
    tail.connect(echo)
    tail.connect(master)
  }
  apply(speed: number, boost: boolean, side = 0, skim = 0, stands = 0, charge = 0) {
    const c = this.ctx
    if (!c) return
    const t = c.currentTime,
      v = clamp(speed / 65, 0, 1)
    this.gust!.gain.setTargetAtTime(0.018 + v * 0.18 + skim * 0.095 + (boost ? 0.05 : 0), t, 0.09)
    this.air!.frequency.setTargetAtTime(260 + v * v * 1640 + skim * 690 + (boost ? 540 : 0), t, 0.11)
    this.pan!.pan.setTargetAtTime(clamp(side, -0.86, 0.86), t, 0.09)
    this.crowd!.gain.setTargetAtTime(0.026 + 0.064 * stands + 0.045 * charge + 0.005 * Math.sin(t * 2), t, 0.27)
  }
  play(cue: Cue, side = 0, strength = 1) {
    const c = this.ctx
    if (!c || !this.enabled || c.state !== 'running') return
    const burst = (hz: number, end: number, duration: number, level: number, noise = false, delay = 0, pan = side) => {
      const t = c.currentTime + delay,
        g = c.createGain(),
        p = c.createStereoPanner()
      p.pan.value = clamp(pan, -1, 1)
      const source = noise ? c.createBufferSource() : c.createOscillator()
      let freq: AudioParam
      if ('buffer' in source) {
        source.buffer = this.noise!
        const filter = c.createBiquadFilter()
        filter.type = 'bandpass'
        source.connect(filter).connect(g)
        freq = filter.frequency
      } else {
        source.connect(g)
        freq = source.frequency
      }
      freq.setValueAtTime(hz, t)
      freq.exponentialRampToValueAtTime(end, t + duration)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(level * strength, t + Math.min(0.15, duration * 0.08))
      g.gain.exponentialRampToValueAtTime(0.0001, t + duration)
      g.connect(p)
      p.connect(this.master!)
      p.connect(this.echo!)
      source.start(t)
      source.stop(t + duration + 0.01)
    }
    if (cue === 'goal') {
      burst(580, 1480, 2.75, 0.63, true, 0, -0.6)
      burst(980, 460, 2.65, 0.51, true, 0.11, 0.6)
      ;[392, 494, 587, 784].forEach((hz, i) => burst(hz, hz, 1.1, 0.105, false, i * 0.096))
    } else if (cue === 'pass' || cue === 'shot') {
      burst(380, 2400, 0.37, 0.48, true)
      burst(cue === 'shot' ? 185 : 240, 62, 0.21, 0.19)
    } else if (cue === 'hit' || cue === 'contact' || cue === 'scrape') {
      burst(145, 36, 0.37, 0.34)
      burst(1500, 180, 0.43, 0.61, true)
    } else {
      burst(235, 68, 0.18, 0.22)
      burst(1750, 420, 0.16, 0.3, true)
      if (cue !== 'catch') {
        burst(1050, 560, 1.24, 0.35, true)
        burst(cue === 'lost' ? 480 : 330, cue === 'lost' ? 190 : 660, 0.35, 0.12, false, 0.07)
      }
    }
  }
}
