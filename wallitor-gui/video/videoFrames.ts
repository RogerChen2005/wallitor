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
      this.output = context
      this.resize()
      window.addEventListener('resize', this.resize)
      this.video.addEventListener('resize', this.resize)
      document.body.append(canvas)
      this.video.hidden = true
    }
    this.fps = fps
    this.nextFrame = performance.now() + 1000 / fps
    this.start()
  }

  // Keep enough source pixels to cover the physical viewport without
  // allocating a full 4K/8K backing store on smaller monitors.
  private resize = () => {
    if (!this.output) return
    const { videoWidth, videoHeight } = this.video
    if (!videoWidth || !videoHeight || !window.innerWidth || !window.innerHeight) return
    const scale = Math.min(
      1,
      window.devicePixelRatio *
        Math.max(window.innerWidth / videoWidth, window.innerHeight / videoHeight)
    )
    const width = Math.ceil(videoWidth * scale)
    const height = Math.ceil(videoHeight * scale)
    const { canvas } = this.output
    if (this.fps && canvas.width === width && canvas.height === height) return
    canvas.width = width
    canvas.height = height
    // A resize clears the bitmap. A paused video won't deliver another frame.
    this.output.drawImage(this.video, 0, 0, width, height)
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
      const { canvas } = this.output
      this.output.drawImage(this.video, 0, 0, canvas.width, canvas.height)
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
    if (this.output) {
      window.removeEventListener('resize', this.resize)
      this.video.removeEventListener('resize', this.resize)
      const { canvas } = this.output
      canvas.remove()
      canvas.width = canvas.height = 0
      this.output = undefined
    }
    this.fps = 0
  }
}
