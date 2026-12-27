import type { PausePolicy, WindowCoverage } from '@/ts/playback'

// One coverage sample describes both reasons on this wallpaper's display.
// Keep ownership of the pause until the last enabled reason clears.
export class AutoPause {
  private timer?: ReturnType<typeof setTimeout>
  private policy?: PausePolicy
  private checking = false
  private retrying = false
  private pausedByUs = false

  constructor(
    private readonly surface: Pick<HTMLVideoElement, 'paused' | 'play' | 'pause'>,
    private readonly getCoverage: () => Promise<WindowCoverage>
  ) {}

  setPolicy({ maximized, fullscreen }: PausePolicy) {
    if (this.policy?.maximized === maximized && this.policy.fullscreen === fullscreen) return

    clearTimeout(this.timer)
    if (!maximized && !fullscreen) {
      this.policy = undefined
      this.resume()
      return
    }

    // A new object invalidates in-flight checks, even across a quick off/on toggle.
    this.policy = { maximized, fullscreen }
    if (!this.checking) void this.check(this.policy)
  }

  private async check(policy: PausePolicy) {
    this.checking = true
    try {
      const coverage = await this.getCoverage()
      if (this.policy !== policy) return

      this.retrying = false
      const covered =
        (policy.maximized && coverage.maximized) || (policy.fullscreen && coverage.fullscreen)
      if (!covered) {
        this.resume()
      } else if (!this.surface.paused) {
        this.surface.pause()
        this.pausedByUs = true
      }
    } catch (error) {
      if (this.policy === policy) {
        if (!this.retrying) console.error('无法检查窗口状态，将稍后重试', error)
        this.retrying = true
        this.resume()
      }
    } finally {
      this.checking = false
      // Coalesce changes during slow IPC. Never schedule another wake-up while waiting.
      if (this.policy === policy) {
        this.timer = setTimeout(() => this.check(policy), this.retrying ? 5000 : 1000)
      } else if (this.policy) {
        void this.check(this.policy)
      }
    }
  }

  private resume() {
    if (!this.pausedByUs) return
    this.pausedByUs = false
    if (this.surface.paused) {
      void this.surface.play().catch((error) => console.error('无法恢复播放', error))
    }
  }

  dispose() {
    clearTimeout(this.timer)
    this.policy = undefined
    this.pausedByUs = false
  }
}
