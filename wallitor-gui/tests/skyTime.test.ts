/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import aurora from '../../examples/aurora.html?raw'
import canal from '../../examples/autumn-canal.html?raw'

function scene(source: string) {
  type Listener = (snapshot: { status: string; value: unknown }) => void
  const readers = new Map<string, Listener>()
  const window = Object.assign(new EventTarget(), {
    wallitor: {
      apiVersion: 1,
      subscribe(key: string, fn: Listener) {
        expect(readers.has(key)).toBe(false)
        readers.set(key, fn)
        return () => readers.delete(key)
      }
    }
  })
  // Exercise the actual cached sky and reflection passes without a GPU.
  const marks = { stars: 0, night: 0, reflectedLight: 0 }
  const noop = () => ({ addColorStop() {} })
  function canvas() {
    const brush = {
      globalAlpha: 1,
      fillStyle: '',
      arc() {
        if (this.fillStyle === '#dbeaff') marks.stars += this.globalAlpha
      },
      fillRect() {
        if (this.fillStyle === '#0a1439') marks.night = this.globalAlpha
      },
      ellipse() {
        if (this.fillStyle === '#ffe28e') marks.reflectedLight += this.globalAlpha
      }
    }
    const context = new Proxy(brush, { get: (obj, key) => Reflect.get(obj, key) ?? noop })
    return Object.assign(brush, { canvas: {}, getContext: () => context })
  }
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    querySelector: canvas,
    createElement: canvas
  })
  const pending = new Map<number, FrameRequestCallback>()
  let index = 0,
    now = 0
  runInNewContext(source.match(/<script>([\s\S]*?)<\/script>/)![1]!, {
    window,
    document,
    innerWidth: 480,
    innerHeight: 270,
    devicePixelRatio: 1,
    performance: { now: () => now },
    requestAnimationFrame(fn: FrameRequestCallback) {
      pending.set(++index, fn)
      return index
    },
    cancelAnimationFrame: (id: number) => pending.delete(id)
  })
  function frame() {
    const tasks = [...pending.values()]
    pending.clear()
    now += 50
    marks.stars = marks.night = marks.reflectedLight = 0
    tasks.forEach((run) => run(now))
    return { ...marks }
  }
  function params(followTime: boolean, followTheme = false) {
    window.dispatchEvent(
      new CustomEvent('wallitor:params', { detail: { followTime, followTheme } })
    )
  }
  function time(hour: number, seconds = 0) {
    const unixMs = new Date(2026, 8, 15, hour, 0, seconds).getTime()
    readers.get('clock')!({ status: 'ready', value: { unixMs } })
    return frame()
  }
  function hide(hidden: boolean) {
    document.hidden = hidden
    document.dispatchEvent(new Event('visibilitychange'))
  }
  return { window, readers, params, time, frame, hide }
}

it('uses only local time for the stars and keeps the cached sky within a minute', () => {
  const { readers, params, time, frame } = scene(aurora)
  const authored = frame().stars
  expect(authored).toBeGreaterThan(0)
  params(true)
  expect([...readers.keys()]).toEqual(['clock'])
  expect(time(12).stars).toBeLessThan(authored)
  expect(time(12, 59).stars).toBe(0)
  expect(time(0).stars).toBeGreaterThan(authored)
  params(false)
  expect(frame().stars).toBeCloseTo(authored)
})

it('stages the lanterns and their water reflections with independent theme and time controls', () => {
  const { readers, params, time, frame } = scene(canal)
  const original = frame()
  params(true)
  expect([...readers.keys()]).toEqual(['clock'])
  const day = time(12)
  const dusk = time(19)
  const night = time(0)
  expect(day.reflectedLight).toBeLessThan(dusk.reflectedLight)
  expect(dusk.reflectedLight).toBeLessThan(night.reflectedLight)
  expect(day.night).toBeLessThan(dusk.night)
  expect(dusk.night).toBeLessThan(night.night)
  params(false, true)
  expect([...readers.keys()]).toEqual(['system.theme'])
  const theme = readers.get('system.theme')!
  theme({ status: 'ready', value: 'dark' })
  const dark = frame()
  theme({ status: 'ready', value: 'light' })
  expect(frame().night).toBeLessThan(dark.night)
  theme({ status: 'denied', value: null })
  expect(frame()).toEqual(original)
})

for (const [name, sample, keys] of [
  ['Aurora', aurora, ['clock']],
  ['Canal', canal, ['clock', 'system.theme']]
] as const) {
  it(`${name} starts only after saved options and releases inactive subscriptions`, () => {
    const { window, readers, params, hide } = scene(sample)
    expect(readers.size).toBe(0)
    params(false)
    expect(readers.size).toBe(0)
    hide(true)
    params(true, true)
    expect(readers.size).toBe(0)
    hide(false)
    params(true, true)
    expect([...readers.keys()]).toEqual(keys)
    window.dispatchEvent(new Event('wallitor:pause'))
    expect(readers.size).toBe(0)
    window.dispatchEvent(new Event('wallitor:resume'))
    expect([...readers.keys()]).toEqual(keys)
    hide(true)
    expect(readers.size).toBe(0)
    hide(false)
    params(false)
    expect(readers.size).toBe(0)
    params(true, true)
    window.dispatchEvent(new Event('pagehide'))
    hide(false)
    params(true, true)
    expect(readers.size).toBe(0)
  })
}
