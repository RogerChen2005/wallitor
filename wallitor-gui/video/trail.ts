import type { TrailOptions } from '@/ts/personalization'

interface Particle {
  x: number
  y: number
  born: number
  phase: number
}

// A local surface shared by desktop playback and the settings preview. Its
// backing store stays below 1 MiB, even for a wallpaper spanning 4K screens.
const width = 640
const height = 384
const padding = 40

export class TrailRenderer {
  private brush?: CanvasRenderingContext2D
  private options?: TrailOptions
  private points: Particle[] = []
  private frame?: number
  private interval = 1000 / 30
  private nextFrame = 0
  private phase = 0

  constructor(private readonly container: HTMLElement) {}

  configure(options: TrailOptions, fps = 0) {
    this.options = options.kind === 'custom' ? undefined : options
    this.interval = 1000 / Math.min(fps > 0 ? fps : 30, 30)
    if (!this.options || options.kind === 'off' || !options.opacity) this.clear()
    if (this.points.length > options.count)
      this.points.splice(0, this.points.length - options.count)
  }

  // All coordinates are relative to the target area. A preview can use
  // ordinary pointer events without enabling desktop sampling.
  move(x: number, y: number) {
    const options = this.options
    if (!options?.opacity || options.kind === 'off' || !(x >= 0 && x <= 1 && y >= 0 && y <= 1))
      return
    if (!this.brush) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      Object.assign(canvas.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        pointerEvents: 'none',
        background: 'transparent',
        objectFit: 'fill',
        zIndex: '1'
      })
      this.container.append(canvas)
      this.brush = ctx
    }
    const now = performance.now()
    const last = this.points.at(-1)
    if (last && last.x === x && last.y === y) return
    if (last && now - last.born > 150) this.points.length = 0
    this.phase = (this.phase + 2.4) % (2 * Math.PI)
    this.points.push({ x, y, born: now, phase: this.phase })
    if (this.points.length > options.count) this.points.shift()
    if (this.frame === undefined) this.frame = requestAnimationFrame(this.paint)
  }

  private paint = (time: number) => {
    this.frame = undefined
    if (!this.brush || !this.options) return
    if (time + 0.5 >= this.nextFrame) {
      const { duration } = this.options
      while (this.points.length && time - this.points[0]!.born >= duration) this.points.shift()
      if (!this.points.length) {
        this.clear()
        return
      }
      this.draw(this.brush, this.options, time)
      this.nextFrame =
        (time - this.nextFrame >= this.interval ? time : this.nextFrame) + this.interval
    }
    this.frame = requestAnimationFrame(this.paint)
  }

  private draw(ctx: CanvasRenderingContext2D, options: TrailOptions, time: number) {
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (!(w && h)) return
    let left = w,
      top = h,
      right = 0,
      bottom = 0
    for (const point of this.points) {
      left = Math.min(left, point.x * w)
      right = Math.max(right, point.x * w)
      top = Math.min(top, point.y * h)
      bottom = Math.max(bottom, point.y * h)
    }
    // Only expand the display size for very fast, long swipes. A constant
    // backing resolution avoids reallocating the bitmap on every sample.
    const scale = Math.max(
      1,
      (right - left + padding * 2) / width,
      (bottom - top + padding * 2) / height
    )
    const x0 = Math.floor((left + right - width * scale) / 2)
    const y0 = Math.floor((top + bottom - height * scale) / 2)
    const style = ctx.canvas.style
    style.width = `${width * scale}px`
    style.height = `${height * scale}px`
    style.transform = `translate(${x0}px,${y0}px)`
    ctx.resetTransform()
    ctx.clearRect(0, 0, width, height)
    ctx.scale(1 / scale, 1 / scale)
    ctx.lineCap = 'round'
    ctx.fillStyle = ctx.strokeStyle = options.color
    let previous: Particle | undefined
    for (const p of this.points) {
      const age = Math.max(time - p.born, 0) / options.duration
      const fade = ((1 - age) * options.opacity) / 100
      const x = p.x * w - x0
      const y = p.y * h - y0
      if (options.kind === 'light') {
        ctx.beginPath()
        ctx.moveTo(previous ? previous.x * w - x0 : x, previous ? previous.y * h - y0 : y)
        ctx.lineTo(x, y)
        ctx.lineWidth = 14 * (1 - age)
        ctx.globalAlpha = 0.18 * fade
        ctx.stroke()
        ctx.lineWidth = 4 * (1 - age)
        ctx.globalAlpha = fade
        ctx.stroke()
      } else if (options.kind === 'stars') {
        ctx.beginPath()
        for (let j = 0; j < 8; j++) {
          const r = (j % 2 ? 2 : 8) * (1 - age)
          const angle = (Math.PI * j) / 4 + age * 2
          ctx.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r + 14 * age)
        }
        ctx.globalAlpha = fade
        ctx.fill()
      } else {
        const px = x + Math.sin(p.phase + age * 2) * 18 * age
        const py = y + (Math.cos(p.phase) - 1) * 14 * age
        for (const radius of [8, 3]) {
          ctx.globalAlpha = fade * (radius === 3 ? 1 : 0.22)
          ctx.beginPath()
          ctx.arc(px, py, radius * (1 - age), 0, Math.PI * 2)
          ctx.fill()
        }
      }
      previous = p
    }
  }

  clear() {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
    this.nextFrame = 0
    this.points.length = 0
    if (this.brush) {
      const { canvas } = this.brush
      canvas.remove()
      canvas.width = canvas.height = 0
      this.brush = undefined
    }
  }
}
