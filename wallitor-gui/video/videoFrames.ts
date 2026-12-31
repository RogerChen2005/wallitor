import { wallpaperStyle, type Personalization } from '@/ts/personalization'

// object-position and transform-origin use the same anchor. After zoom each
// axis either crops the source at that anchor or positions a smaller image.
function visibleAxis(source: number, viewport: number, scale: number, anchor: number) {
  const size = Math.min(viewport, source * scale)
  const span = Math.min(source, viewport / scale)
  return {
    start: (source - span) * anchor,
    span,
    offset: (viewport - size) * anchor,
    size,
    pixels: Math.max(1, Math.min(Math.ceil(span), Math.round(size * window.devicePixelRatio)))
  }
}

// Keep the video as the real-time playback clock and audio source. Capping
// presentation never changes playbackRate or seeks through the media.
export class VideoFrames {
  private fps = 0
  private output?: CanvasRenderingContext2D
  private pending?: number
  private nextFrame = 0
  private layout?: Required<Personalization>
  private source?: [number, number, number, number]
  private density?: MediaQueryList

  constructor(private readonly video: HTMLVideoElement) {}

  setLayout(options: Required<Personalization>) {
    this.layout = options
    if (this.video.style) Object.assign(this.video.style, wallpaperStyle(options))
    this.resize()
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
    // A DPI change need not change the CSS viewport dimensions.
    const resolution = `(resolution: ${window.devicePixelRatio}dppx)`
    if (this.density?.media !== resolution) {
      this.density?.removeEventListener('change', this.resize)
      this.density = window.matchMedia?.(resolution)
      this.density?.addEventListener('change', this.resize)
    }
    const { videoWidth, videoHeight } = this.video
    const { innerWidth, innerHeight } = window
    if (!videoWidth || !videoHeight || !innerWidth || !innerHeight) return
    const { fit = 'cover', zoom = 1, x = 50, y = 50 } = this.layout ?? {}
    let sx = innerWidth / videoWidth
    let sy = innerHeight / videoHeight
    if (fit === 'cover') sx = sy = Math.max(sx, sy)
    if (fit === 'contain') sx = sy = Math.min(sx, sy)
    if (fit === 'none') sx = sy = 1
    const h = visibleAxis(videoWidth, innerWidth, sx * zoom, x / 100)
    const v = visibleAxis(videoHeight, innerHeight, sy * zoom, y / 100)
    const { canvas } = this.output
    if (canvas.style) {
      Object.assign(canvas.style, {
        position: 'absolute',
        objectFit: 'fill',
        left: `${h.offset}px`,
        top: `${v.offset}px`,
        width: `${h.size}px`,
        height: `${v.size}px`
      })
    }
    const crop: [number, number, number, number] = [h.start, v.start, h.span, v.span]
    if (
      canvas.width === h.pixels &&
      canvas.height === v.pixels &&
      crop.every((value, i) => this.source?.[i] === value)
    )
      return
    this.source = crop
    if (canvas.width !== h.pixels) canvas.width = h.pixels
    if (canvas.height !== v.pixels) canvas.height = v.pixels
    // Redraw even when paused or when only the source crop has changed.
    this.draw()
  }

  private draw() {
    if (!this.output || !this.source) return
    const { canvas } = this.output
    this.output.drawImage(this.video, ...this.source, 0, 0, canvas.width, canvas.height)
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
      this.draw()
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
      this.density?.removeEventListener('change', this.resize)
      this.density = undefined
      this.source = undefined
      const { canvas } = this.output
      canvas.remove()
      canvas.width = canvas.height = 0
      this.output = undefined
    }
    this.fps = 0
  }
}
