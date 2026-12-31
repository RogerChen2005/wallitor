import { wallpaperStyle, type Personalization } from '@/ts/personalization'

// Keep the video as the real-time playback clock and audio source. Capping
// presentation never changes playbackRate or seeks through the media.
export class VideoFrames {
  private fps = 0
  private output?: CanvasRenderingContext2D
  private pending?: number
  private nextFrame = 0
  private layout?: Required<Personalization>

  constructor(private readonly video: HTMLVideoElement) {}

  setLayout(options: Required<Personalization>) {
    this.layout = options
    if (this.video.style) Object.assign(this.video.style, wallpaperStyle(options))
    this.resize()
  }

  private styleCanvas() {
    const style = this.output?.canvas.style
    if (!style || !this.layout) return
    const { fit, x, y } = this.layout
    const css = wallpaperStyle(this.layout)
    if (fit === 'none') {
      // The backing store can be smaller than the decoded frame. Preserve
      // the video's intrinsic CSS size even when capped at a lower resolution.
      Object.assign(style, css, {
        position: 'absolute',
        width: `${this.video.videoWidth}px`,
        height: `${this.video.videoHeight}px`,
        left: `${x}%`,
        top: `${y}%`,
        objectFit: 'fill',
        transform: `translate(-${x}%, -${y}%) scale(${this.layout.zoom})`
      })
    } else {
      Object.assign(style, css, { position: '', width: '', height: '', left: '', top: '' })
    }
  }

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

  private resize = () => {
    if (!this.output) return
    this.styleCanvas()
    const { videoWidth, videoHeight } = this.video
    if (!videoWidth || !videoHeight || !window.innerWidth || !window.innerHeight) return
    const sx = window.innerWidth / videoWidth
    const sy = window.innerHeight / videoHeight
    const cover = Math.max(sx, sy)
    // Letterboxed video needs only its displayed pixels, up to the existing cover budget.
    const fit =
      this.layout?.fit === 'contain' ? Math.min(cover, Math.min(sx, sy) * this.layout.zoom) : cover
    const scale = Math.min(1, window.devicePixelRatio * fit)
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
