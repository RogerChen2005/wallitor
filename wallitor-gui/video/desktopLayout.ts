import type { Area, LayoutEvent, Scene } from '@/ts/playback'
import type { Personalization } from '@/ts/personalization'

export type LayoutReader = () => Promise<Area[]>
export type PublishLayout = (detail: LayoutEvent | null) => void
const unit = { x: 0, y: 0, width: 1, height: 1 }
const localScene: Scene = { viewport: unit, timeOrigin: 0 }

// The iframe scales around the configured anchor. Project physical display
// fractions back into that plane, exactly as for wallitor:cursor.
export function layoutEvent(
  options: Required<Personalization>,
  scene: Scene | undefined,
  cells: Area[]
): LayoutEvent | null {
  const custom = options.icon_mode === 'custom'
  if (!custom && !options.sync_displays) return null
  const { zoom, x, y } = options
  const occupiedAreas = custom
    ? cells.map((r) => ({
        x: x / 100 + (r.x - x / 100) / zoom,
        y: y / 100 + (r.y - y / 100) / zoom,
        width: r.width / zoom,
        height: r.height / zoom
      }))
    : []
  const { viewport, timeOrigin } = options.sync_displays && scene ? scene : localScene
  // CSS zooms each iframe about its local anchor. Shift the source rectangle
  // so that the visible pixels zoom about one anchor on the virtual desktop.
  const shift = (origin: number, size: number, anchor: number) =>
    origin / zoom + (anchor / 100) * (1 - size) * (1 - 1 / zoom)
  return {
    viewport: {
      ...viewport,
      x: shift(viewport.x, viewport.width, x),
      y: shift(viewport.y, viewport.height, y)
    },
    timeOrigin,
    occupiedAreas
  }
}

// One small layer, not a DOM node per icon. Rasterize only on geometry
// changes. The browser scales this 512 × 288 buffer to the player viewport.
export class IconShade {
  private canvas?: HTMLCanvasElement
  private last = ''
  constructor(private readonly container: HTMLElement) {}

  paint(areas: Area[]) {
    if (!areas.length) return this.clear()
    const key = JSON.stringify(areas)
    if (key === this.last) return
    const canvas = this.canvas ?? document.createElement('canvas')
    if (!this.canvas) {
      canvas.width = 512
      canvas.height = 288
      Object.assign(canvas.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        width: '100%',
        height: '100%',
        zIndex: '2',
        objectFit: 'fill',
        opacity: '.38'
      })
      this.container.append(canvas)
      this.canvas = canvas
    }
    const context = canvas.getContext('2d')
    if (!context) return
    const { width, height } = canvas
    context.clearRect(0, 0, width, height)
    context.filter = 'blur(4px)'
    context.beginPath()
    for (const r of areas)
      context.rect(r.x * width - 2, r.y * height - 2, r.width * width + 4, r.height * height + 4)
    context.fill()
    this.last = key
  }
  clear() {
    this.canvas?.remove()
    this.canvas = undefined
    this.last = ''
  }
}

export class DesktopLayout {
  private timer?: ReturnType<typeof setTimeout>
  private generation = 0
  private key = ''
  private last = ''
  private delivered = false
  private suspended = false
  private shade: IconShade

  constructor(
    container: HTMLElement,
    private readonly read: LayoutReader,
    private readonly publish?: PublishLayout
  ) {
    this.shade = new IconShade(container)
  }

  configure(options: Required<Personalization>, scene?: Scene, paused = false) {
    const { icon_mode: mode, sync_displays: sync, zoom, x, y } = options
    const key = JSON.stringify([mode, sync, zoom, x, y, scene])
    if (key === this.key && paused === this.suspended) return
    if (key !== this.key) this.clear()
    this.key = key
    this.suspended = paused
    if (paused) {
      // Preserve the frozen frame and discard any outstanding Explorer reply.
      // A changed permission still clears the previous grant above.
      this.generation++
      clearTimeout(this.timer)
      return
    }
    const version = this.generation
    const update = (areas: Area[]) => {
      if (mode === 'dim') this.shade.paint(areas)
      if (!this.publish) return
      const detail = layoutEvent(options, scene, areas)
      if (!detail) return
      const next = JSON.stringify(detail)
      if (next === this.last) return
      this.publish(detail)
      this.delivered = true
      this.last = next
    }
    if (mode === 'off' || (mode === 'custom' && !this.publish)) {
      if (sync) update([])
      return
    }
    const sample = async () => {
      let areas: Area[]
      try {
        areas = await this.read()
      } catch {
        areas = []
      }
      if (version !== this.generation) return
      update(areas)
      this.timer = setTimeout(sample, 2000)
    }
    void sample()
  }

  clear() {
    this.generation++
    clearTimeout(this.timer)
    this.shade.clear()
    if (this.delivered) this.publish?.(null)
    this.delivered = false
    this.key = this.last = ''
  }
}
