import type { PausePolicy, PauseState, PowerStatus, WindowCoverage } from '@/ts/playback'

type Triggers = Pick<PausePolicy, 'maximized' | 'fullscreen' | 'battery'>

// One timer checks this display and the power supply. Keep ownership of the
// pause until the last enabled reason clears, even if another query failed.
export class AutoPause {
  private timer?: ReturnType<typeof setTimeout>
  private policy?: Triggers
  private checking = false
  private retrying = false
  private pausedByUs = false
  private lastStatus = 'null'

  constructor(
    private readonly surface: Pick<HTMLVideoElement, 'paused' | 'play' | 'pause'>,
    private readonly getCoverage: (policy: Triggers) => Promise<WindowCoverage>,
    private readonly getPower: () => Promise<PowerStatus>,
    private readonly notify?: (state: PauseState | null) => void
  ) {}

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
      if (!this.surface.paused) {
        this.surface.pause()
        this.pausedByUs = true
      }
      if (this.pausedByUs)
        this.report({
          manual: true,
          maximized: false,
          fullscreen: false,
          battery: false,
          sources: []
        })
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
    const [windows, power] = await Promise.allSettled([
      policy.maximized || policy.fullscreen ? this.getCoverage(policy) : null,
      policy.battery ? this.getPower() : null
    ])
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

    if (!covered && !onBattery) {
      this.resume()
    } else if (!this.surface.paused) {
      this.surface.pause()
      this.pausedByUs = true
    }
    if (this.pausedByUs) {
      const sources = covered
        ? (coverage?.sources?.filter((source) => policy[source.kind]) ?? [])
        : []
      this.report({ battery: onBattery, maximized, fullscreen, sources })
    }
    this.timer = setTimeout(() => this.check(policy), this.retrying ? 5000 : 1000)
  }

  private resume() {
    if (!this.pausedByUs) return
    this.pausedByUs = false
    this.report(null)
    if (this.surface.paused) {
      void this.surface.play().catch((error) => console.error('Failed to resume playback', error))
    }
  }

  dispose() {
    clearTimeout(this.timer)
    this.policy = undefined
    this.pausedByUs = false
  }
}
