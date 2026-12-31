/// <reference types="node" />
import { createContext, runInContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import creek from '../../examples/spring-creek.html?raw'

function pond() {
  type Listener = (snapshot: { status: string; value: unknown }) => void
  let listener: Listener | undefined
  const subscribe = vi.fn((key: string, next: Listener) => {
    expect(key).toBe('desktop.icons')
    expect(listener).toBeUndefined()
    listener = next
    return () => {
      listener = undefined
    }
  })
  const window = Object.assign(new EventTarget(), { wallitor: { apiVersion: 1, subscribe } })
  // No raster output, but use the sample's actual draw loop, bank geometry
  // and CSS crop. A 16:9 viewport clips one sixth of the canvas on each side.
  const brush = new Proxy({}, { get: () => () => ({ addColorStop() {} }) })
  const bounds = vi.fn(() => ({ left: -480, top: 0, width: 2880, height: 1080 }))
  const canvas = { width: 768, height: 288, getContext: () => brush, getBoundingClientRect: bounds }
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    querySelector: () => canvas,
    createElement: () => ({ getContext: () => brush })
  })
  const context = createContext({
    window,
    document,
    AbortController,
    innerWidth: 1920,
    innerHeight: 1080,
    requestAnimationFrame: vi.fn()
  })
  runInContext(creek.match(/<script>([\s\S]*?)<\/script>/)![1]!, context)
  const params = (avoidIcons?: boolean) =>
    window.dispatchEvent(new CustomEvent('wallitor:params', { detail: { avoidIcons } }))
  const hidden = (value: boolean) => {
    document.hidden = value
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const icons = (value: unknown, status = 'ready') => listener!({ status, value })
  const fish = runInContext('school', context) as {
    x: number
    y: number
    homeX: number
    homeY: number
    goalX: number
    goalY: number
  }[]
  const atHome = () => fish.every((f) => f.goalX === f.homeX && f.goalY === f.homeY)
  return {
    params,
    hidden,
    icons,
    fish,
    atHome,
    window,
    context,
    bounds,
    subscribe,
    active: () => !!listener
  }
}

const icon = { x: 0.47, y: 0.81, width: 0.065, height: 0.1 }

it('keeps koi in the creek while steering around the full swim arc on a cropped canvas', () => {
  const { params, icons, fish, atHome, context, bounds, window } = pond()
  params()
  icons([icon])
  expect(atHome()).toBe(false)
  for (const f of fish) {
    const x = f.goalX / 512
    const y = f.goalY / 288
    expect(
      x < icon.x - 20 / 512 ||
        x > icon.x + icon.width + 20 / 512 ||
        y < icon.y - 8 / 288 ||
        y > icon.y + icon.height + 8 / 288
    ).toBe(true)
    expect(f.x).toBe(f.homeX)
    expect(f.y).toBe(f.homeY)
  }
  expect(
    runInContext('school.every(f=>f.goalX>L[f.goalY]+20 && f.goalX<R[f.goalY]-20)', context)
  ).toBe(true)
  const first = fish[0]!
  const distance = () => Math.hypot(first.x - first.goalX, first.y - first.goalY)
  const initial = distance()
  runInContext('draw(100); draw(200)', context)
  expect(distance()).toBeLessThan(initial)
  expect(distance()).toBeGreaterThan(0)
  expect(bounds).toHaveBeenCalledTimes(1)
  Object.assign(context, { innerWidth: 3440, innerHeight: 900 })
  bounds.mockReturnValue({ left: 0, top: -195, width: 3440, height: 1290 })
  window.dispatchEvent(new Event('resize'))
  expect(atHome()).toBe(true)
})

it('only requests icon rectangles while enabled and visible, then releases them on teardown', () => {
  expect(creek).not.toMatch(/cursor|pointermove|mousemove/)
  const { params, hidden, icons, active, atHome, window, subscribe } = pond()
  params(false)
  expect(subscribe).not.toHaveBeenCalled()
  params(true)
  params(true)
  expect(subscribe).toHaveBeenCalledOnce()
  icons([icon])
  expect(atHome()).toBe(false)
  icons(null, 'denied')
  expect(atHome()).toBe(true)
  icons([{ x: 0, y: 0, width: 1, height: 1 }])
  expect(atHome()).toBe(true)
  icons([icon])
  params(false)
  expect(atHome()).toBe(true)
  expect(active()).toBe(false)
  params(true)
  expect(active()).toBe(true)
  hidden(true)
  expect(active()).toBe(false)
  hidden(false)
  expect(active()).toBe(true)
  window.dispatchEvent(new Event('wallitor:pause'))
  expect(active()).toBe(false)
  params(true)
  expect(active()).toBe(false)
  window.dispatchEvent(new Event('wallitor:resume'))
  expect(active()).toBe(true)
  window.dispatchEvent(new Event('pagehide'))
  params(true)
  hidden(false)
  expect(active()).toBe(false)
})
