// Keep the video as the real-time playback clock and audio source. Capping
// presentation never changes playbackRate or seeks through the media.
export class VideoFrames {
  private fps = 0
  private output?: CanvasRenderingContext2D
  private pending?: number
  private nextFrame = 0

  constructor(private readonly video: HTMLVideoElement) {}

  setFps(fps: number) {
    if (fps === this.fps) return
    if (![15, 24, 30, 60].includes(fps)) {
      this.dispose()
      return
    }

    if (!this.output) {
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) return
      canvas.width = this.video.videoWidth
      canvas.height = this.video.videoHeight
      context.drawImage(this.video, 0, 0)
      document.body.append(canvas)
      this.video.hidden = true
      this.output = context
    }
    this.fps = fps
    this.nextFrame = performance.now() + 1000 / fps
    this.start()
  }

  start() {
    if (!this.output || this.pending !== undefined || this.video.paused) return
    this.pending = this.video.requestVideoFrameCallback(this.paint)
  }

  private paint: VideoFrameRequestCallback = (_, { expectedDisplayTime: time }) => {
    this.pending = undefined
    if (!this.output || this.video.paused) return
    if (time + 0.5 >= this.nextFrame) {
      const interval = 1000 / this.fps
      this.nextFrame = (time - this.nextFrame >= interval ? time : this.nextFrame) + interval
      this.output.drawImage(this.video, 0, 0)
    }
    this.start()
  }

  stop() {
    if (this.pending !== undefined) this.video.cancelVideoFrameCallback(this.pending)
    this.pending = undefined
  }

  dispose() {
    this.stop()
    this.video.hidden = false
    this.output?.canvas.remove()
    this.output = undefined
    this.fps = 0
  }
}
