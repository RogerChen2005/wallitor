import type { PausePolicy, PauseState, PowerStatus, WindowCoverage } from '@/ts/playback'

type Triggers = Pick<PausePolicy, 'maximized' | 'fullscreen' | 'battery'>

// Poll both conditions together. A stalled query must not block the other
// condition or a subsequent policy change indefinitely.
export class AutoPause {
  private timer?: ReturnType<typeof setTimeout>
  private watchdog?: ReturnType<typeof setTimeout>
  private retry?: ReturnType<typeof setTimeout>
  private resuming?: { started: number }
  private failures = 0
  private policy?: Triggers
  private checking = false
  private retrying = false
  private pausedByUs = false
  private lastStatus = 'null'

  constructor(
    private readonly surface: Pick<HTMLVideoElement, 'paused' | 'play' | 'pause'>,
    private readonly getCoverage: (policy: Triggers) => Promise<WindowCoverage>,
    private readonly getPower: () => Promise<PowerStatus>,
    private readonly notify?: (state: PauseState | null) => void,
    private onFirstDecision?: () => void
  ) {}

  // A failed decoder is replaced on the next existing health probe. Short
  // interruptions are retried in place, without rebuilding a desktop window.
  get healthy() {
    return this.failures < 3 && (!this.resuming || Date.now() - this.resuming.started < 30_000)
  }

  private decided() {
    this.onFirstDecision?.()
    this.onFirstDecision = undefined
  }

  private report(state: PauseState | null) {
    const serialized = JSON.stringify(state)
    if (this.lastStatus === serialized) return
    this.lastStatus = serialized
    this.notify?.(state)
  }

  setPolicy({ maximized, fullscreen, battery, manual }: PausePolicy) {
    if (manual) {
      // Invalidate in-flight samples. On release, check all automatic reasons
      // again before allowing a single frame or audio sample to resume.
      clearTimeout(this.timer)
      this.policy = undefined
      this.hold()
      if (this.pausedByUs)
        this.report({
          manual: true,
          maximized: false,
          fullscreen: false,
          battery: false,
          sources: []
        })
      this.decided()
      return
    }
    if (
      this.policy?.maximized === maximized &&
      this.policy.fullscreen === fullscreen &&
      this.policy.battery === battery
    )
      return

    if (!maximized && !fullscreen && !battery) {
      clearTimeout(this.timer)
      this.policy = undefined
      this.resume()
      this.decided()
      return
    }

    this.policy = { maximized, fullscreen, battery }
    this.refresh()
  }

  refresh() {
    if (!this.policy) return
    clearTimeout(this.timer)
    // Invalidate the previous display's sample even when its policy was identical.
    this.policy = { ...this.policy }
    if (!this.checking) void this.check(this.policy)
  }

  private async check(policy: Triggers) {
    this.checking = true
    const stalled = new Promise<never>((_, reject) => {
      this.watchdog = setTimeout(() => reject(new Error('wallitor:playerTimeout')), 5000)
    })
    const [windows, power] = await Promise.allSettled([
      policy.maximized || policy.fullscreen
        ? Promise.race([this.getCoverage(policy), stalled])
        : null,
      policy.battery ? Promise.race([this.getPower(), stalled]) : null
    ])
    clearTimeout(this.watchdog)
    this.checking = false

    // Coalesce changes during slow IPC. Do not wake up again while waiting.
    if (this.policy !== policy) {
      if (this.policy) void this.check(this.policy)
      return
    }

    const failure = [windows, power].find((result) => result.status === 'rejected')
    if (failure && !this.retrying)
      console.error('Failed to check pause rules. Retrying later.', failure.reason)
    this.retrying = !!failure
    const coverage = windows.status === 'fulfilled' ? windows.value : null
    const onBattery = power.status === 'fulfilled' && power.value?.onBattery === true
    const mixed = policy.maximized && policy.fullscreen && !!coverage?.mixed
    const maximized = mixed || (policy.maximized && !!coverage?.maximized)
    const fullscreen = mixed || (policy.fullscreen && !!coverage?.fullscreen)
    const covered = maximized || fullscreen

    if (covered || onBattery) {
      this.hold()
      if (this.pausedByUs) {
        const sources = covered
          ? (coverage?.sources?.filter((source) => policy[source.kind]) ?? [])
          : []
        this.report({ battery: onBattery, maximized, fullscreen, sources })
      }
    } else this.resume()
    this.decided()
    this.timer = setTimeout(() => this.check(policy), this.retrying ? 5000 : 1000)
  }

  private cancelResume() {
    clearTimeout(this.retry)
    this.retry = undefined
    this.resuming = undefined
    this.failures = 0
  }

  private hold() {
    if (this.resuming || !this.surface.paused) {
      this.surface.pause()
      this.pausedByUs = true
    }
    this.cancelResume()
  }

  private resume() {
    if (!this.pausedByUs || this.resuming || this.retry !== undefined || !this.healthy) return
    const attempt = (this.resuming = { started: Date.now() })
    void this.surface
      .play()
      .then(() => {
        if (this.resuming !== attempt) return
        if (this.surface.paused) throw new Error('wallitor:videoFailed')
        this.cancelResume()
        this.pausedByUs = false
        this.report(null)
      })
      .catch((error) => {
        if (this.resuming !== attempt) return
        this.resuming = undefined
        if (++this.failures === 1) console.error('Failed to resume playback', error)
        if (!this.healthy) return
        this.retry = setTimeout(() => {
          this.retry = undefined
          // Re-evaluate automatic conditions before retrying, even after an
          // IPC failure. With no policy there is no poll to drive the retry.
          if (this.policy) this.refresh()
          else this.resume()
        }, this.failures * 1000)
      })
  }

  dispose() {
    clearTimeout(this.timer)
    clearTimeout(this.watchdog)
    this.cancelResume()
    this.onFirstDecision = undefined
    this.policy = undefined
    this.pausedByUs = false
  }
}
