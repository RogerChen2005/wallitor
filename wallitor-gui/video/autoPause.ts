// Keep pause ownership local to each video. Disabling detection must not
// resume a video which was already paused for another reason.
export class AutoPause {
  private timer?: ReturnType<typeof setInterval>
  private pausedByUs = false

  constructor(
    private readonly video: Pick<HTMLVideoElement, 'paused' | 'play' | 'pause'>,
    private readonly anyMaximized: () => Promise<boolean>
  ) {}

  setEnabled(enabled: boolean) {
    if (!enabled) {
      this.dispose()
      this.resume()
      return
    }
    if (this.timer !== undefined) return

    let checking = false
    const timer = setInterval(async () => {
      if (checking) return
      checking = true
      try {
        const maximized = await this.anyMaximized()
        if (this.timer !== timer) return // Disabled or replaced while IPC was in flight.
        if (!maximized) {
          this.resume()
        } else if (!this.video.paused) {
          this.video.pause()
          this.pausedByUs = true
        }
      } catch (error) {
        console.error('无法检查窗口状态', error)
        if (this.timer === timer) this.setEnabled(false)
      } finally {
        checking = false
      }
    }, 1000)
    this.timer = timer
  }

  private resume() {
    if (!this.pausedByUs) return
    this.pausedByUs = false
    void this.video.play().catch((error) => console.error('无法恢复播放', error))
  }

  dispose() {
    clearInterval(this.timer)
    this.timer = undefined
  }
}
