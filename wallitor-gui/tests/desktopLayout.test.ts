import { afterEach, expect, it, vi } from 'vitest'
import { displayScene, type Area } from '@/ts/playback'
import { normalizePersonalization as options } from '@/ts/personalization'
import { DesktopLayout, layoutEvent } from '../video/desktopLayout'

const cells = [{ x: 0.2, y: 0.4, width: 0.1, height: 0.2 }]
const scene = { viewport: { x: 0.4, y: 0, width: 0.6, height: 1 }, timeOrigin: 1234 }
const container = {} as HTMLElement
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('maps negative origins and uneven monitors, keeping the span in one viewport', () => {
  const monitors = [
    { id: 'left', x: -100, y: -50, width: 100, height: 100, primary: false },
    { id: 'main', x: 0, y: 0, width: 300, height: 150, primary: true }
  ]
  expect(displayScene(monitors, 'left', 100)).toEqual({
    timeOrigin: 100,
    viewport: { x: 0, y: 0, width: 0.25, height: 0.5 }
  })
  expect(displayScene(monitors, 'main', 100).viewport).toEqual({
    x: 0.25,
    y: 0.25,
    width: 0.75,
    height: 0.75
  })
  expect(displayScene(monitors, 'span', 100).viewport).toEqual({ x: 0, y: 0, width: 1, height: 1 })
})

it('keeps sync, dimming and geometry independent and undoes wallpaper zoom', () => {
  expect(layoutEvent(options({ icon_mode: 'dim' }), scene, cells)).toBeNull()
  expect(layoutEvent(options({ icon_mode: 'dim', sync_displays: true }), scene, cells)).toEqual({
    ...scene,
    occupiedAreas: []
  })
  const detail = layoutEvent(options({ icon_mode: 'custom', zoom: 2, x: 0, y: 0 }), scene, cells)
  expect(detail).toEqual({
    viewport: { x: 0, y: 0, width: 1, height: 1 },
    timeOrigin: 0,
    occupiedAreas: [{ x: 0.1, y: 0.2, width: 0.05, height: 0.1 }]
  })
  expect(options({ icon_mode: 'bad', sync_displays: 'true' } as never)).toMatchObject({
    icon_mode: 'off',
    sync_displays: false
  })
})

it('keeps the same scene point on both sides of a seam after zooming', () => {
  for (const zoom of [1, 2, 3]) {
    for (const anchor of [0, 25, 50, 100]) {
      const style = options({ sync_displays: true, zoom, x: anchor, y: anchor })
      const point = (origin: number, size: number, edge: 0 | 1) => {
        const viewport = { x: origin, y: origin, width: size, height: size }
        const rect = layoutEvent(style, { ...scene, viewport }, [])!.viewport
        const local = anchor / 100 + (edge - anchor / 100) / zoom
        expect(rect.y).toBeCloseTo(rect.x)
        return rect.x + rect.width * local
      }
      expect(point(0, 0.4, 1)).toBeCloseTo(point(0.4, 0.6, 0))
      expect(point(0, 0.4, 1)).toBeCloseTo(anchor / 100 + (0.4 - anchor / 100) / zoom)
    }
  }
})

it('freezes the last layout while paused, resamples on resume and clears on revocation', async () => {
  vi.useFakeTimers()
  const read = vi.fn(async () => cells)
  const send = vi.fn()
  const layer = new DesktopLayout(container, read, send)
  const style = options({ sync_displays: true, icon_mode: 'custom' })
  layer.configure(style, scene)
  await vi.advanceTimersByTimeAsync(50)
  layer.configure(style, scene, true)
  await vi.advanceTimersByTimeAsync(5000)
  expect(read).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledOnce()
  read.mockResolvedValueOnce([])
  layer.configure(style, scene)
  await vi.advanceTimersByTimeAsync(50)
  expect(send).toHaveBeenLastCalledWith({ ...scene, occupiedAreas: [] })
  layer.configure(options(), scene, true)
  expect(send).toHaveBeenLastCalledWith(null)
  expect(vi.getTimerCount()).toBe(0)
})

it('never samples icons for sync alone, de-duplicates results and stops on disposal', async () => {
  vi.useFakeTimers()
  const read = vi.fn().mockResolvedValue(cells)
  const send = vi.fn()
  const layer = new DesktopLayout(container, read, send)
  layer.configure(options({ sync_displays: true }), scene)
  expect(read).not.toHaveBeenCalled()
  expect(send).toHaveBeenLastCalledWith({ ...scene, occupiedAreas: [] })
  layer.configure(options({ icon_mode: 'custom' }))
  await vi.advanceTimersByTimeAsync(4000)
  expect(read).toHaveBeenCalledTimes(3)
  expect(send).toHaveBeenCalledTimes(3)
  read.mockRejectedValueOnce('unavailable')
  await vi.advanceTimersByTimeAsync(2000)
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ occupiedAreas: [] }))
  layer.clear()
  expect(send).toHaveBeenLastCalledWith(null)
  expect(vi.getTimerCount()).toBe(0)
})

it('drops a late Explorer response after revocation and does not restart the timer', async () => {
  let resolve!: (areas: Area[]) => void
  const read = () =>
    new Promise<Area[]>((r) => {
      resolve = r
    })
  const send = vi.fn()
  const layer = new DesktopLayout(container, read, send)
  layer.configure(options({ icon_mode: 'custom' }))
  layer.clear()
  resolve(cells)
  await Promise.resolve()
  expect(send).not.toHaveBeenCalled()
})

it('rasterizes dimming only once when the icon layout is stable and sends no event', async () => {
  vi.useFakeTimers()
  const ctx = { clearRect: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), fill: vi.fn() }
  const canvas = { style: {}, remove: vi.fn(), getContext: () => ctx }
  vi.stubGlobal('document', { createElement: vi.fn(() => canvas) })
  const send = vi.fn()
  const layer = new DesktopLayout(
    { append: vi.fn() } as unknown as HTMLElement,
    async () => cells,
    send
  )
  layer.configure(options({ icon_mode: 'dim' }))
  await vi.advanceTimersByTimeAsync(4100)
  expect(ctx.fill).toHaveBeenCalledOnce()
  expect(send).not.toHaveBeenCalled()
  layer.clear()
  expect(canvas.remove).toHaveBeenCalledOnce()
})
