// Move one step at a time. Require sustained headroom before restoring effects.
export class AdaptiveQuality {
  private level = 0
  private seconds = 0
  private frames = 0
  private fast = 0
  sample(dt: number) {
    this.seconds += dt
    this.frames++
    if (this.seconds < 1.5) return
    const mean = this.seconds / this.frames
    this.seconds = this.frames = 0
    this.fast = mean < 0.0185 ? this.fast + 1 : 0
    if (mean > 0.023 && this.level < 3) return ++this.level
    if (this.fast >= 4 && this.level > 0) {
      this.fast = 0
      return --this.level
    }
  }
}
