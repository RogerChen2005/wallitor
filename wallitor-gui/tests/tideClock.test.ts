/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import clock from '../../examples/tide-clock.html?raw'

function startClock(hidden = false) {
  const motion = Object.assign(new EventTarget(), { matches: false })
  const page = new EventTarget()
  type Listener = (snapshot: { status: string; value: unknown }) => void
  const channels = new Map<string, Listener>()
  const wallitor = {
    apiVersion: 1,
    subscribe(key: string, callback: Listener) {
      expect(channels.has(key)).toBe(false)
      channels.set(key, callback)
      return () => channels.delete(key)
    }
  }
  // Use the software renderer to isolate audio movement from the GPU's idle drift.
  const fillRect = vi.fn()
  const move = vi.fn()
  const brush = {
    canvas: { width: 960, height: 540 },
    translate: move,
    fillRect
  }
  const noop = () => ({ addColorStop() {} })
  const ctx = new Proxy(brush, { get: (obj, key) => Reflect.get(obj, key) ?? noop })
  const element = {
    getContext: (type: string) => (type === '2d' ? ctx : null),
    style: {},
    cloneNode() {
      return this
    },
    replaceWith() {}
  }
  let pending: FrameRequestCallback | undefined
  let now = 0
  function step() {
    const next = pending
    pending = undefined
    next?.((now += 75))
  }
  const doc = Object.assign(new EventTarget(), {
    hidden,
    getElementById: () => element,
    createElement: () => element,
    documentElement: { dataset: { theme: 'light' } }
  })
  runInNewContext(clock.match(/<script>([\s\S]*?)<\/script>/)![1]!, {
    window: { wallitor },
    document: doc,
    addEventListener: page.addEventListener.bind(page),
    innerWidth: 960,
    innerHeight: 540,
    devicePixelRatio: 1,
    matchMedia: () => motion,
    requestAnimationFrame: (fn: FrameRequestCallback) => {
      pending = fn
      return 1
    },
    cancelAnimationFrame: () => {
      pending = undefined
    },
    Path2D: class {
      arc() {}
      ellipse() {}
      moveTo() {}
      roundRect() {}
    }
  })
  function music(level: number, status = 'ready') {
    channels.get('audio.spectrum')!({ status, value: { level, bands: Array(32).fill(level) } })
    step()
  }
  function setHidden(hidden: boolean) {
    doc.hidden = hidden
    doc.dispatchEvent(new Event('visibilitychange'))
  }
  function reduce(value: boolean) {
    motion.matches = value
    motion.dispatchEvent(new Event('change'))
  }
  const running = () => pending !== undefined
  return { music, channels, move, fillRect, step, running, setHidden, reduce, page }
}

it('moves the glass without relighting the scene and rests on silence or revocation', () => {
  const { music, channels, move, fillRect, step, running, reduce } = startClock()
  expect(channels.has('audio.beat')).toBe(false)
  const rest = move.mock.lastCall
  // Only the cached studio background needs color fills, never a music-driven overlay.
  expect(fillRect).toHaveBeenCalled()
  fillRect.mockClear()
  music(1)
  expect(move.mock.lastCall).not.toEqual(rest)
  music(0)
  expect(move.mock.lastCall).not.toEqual(rest)
  for (let n = 0; n < 16; n++) step()
  expect(move.mock.lastCall).toEqual(rest)
  expect(running()).toBe(false)
  music(1)
  music(1, 'denied')
  expect(move.mock.lastCall).toEqual(rest)
  expect(running()).toBe(false)
  music(1)
  reduce(true)
  step()
  expect(channels.has('audio.spectrum')).toBe(false)
  expect(move.mock.lastCall).toEqual(rest)
  expect(fillRect).not.toHaveBeenCalled()
  expect(running()).toBe(false)
})

it('subscribes only while visible and never restarts after pagehide', () => {
  const { channels, setHidden, reduce, page, music, running } = startClock(true)
  expect(channels.size).toBe(0)
  expect(running()).toBe(false)
  reduce(true)
  expect(channels.size).toBe(0)
  setHidden(false)
  expect(channels.has('clock')).toBe(true)
  expect(channels.has('audio.spectrum')).toBe(false)
  reduce(false)
  const active = [...channels.keys()]
  music(1)
  expect(running()).toBe(true)
  setHidden(true)
  expect(channels.size).toBe(0)
  expect(running()).toBe(false)
  setHidden(false)
  setHidden(false)
  expect([...channels.keys()]).toEqual(active)
  page.dispatchEvent(new Event('pagehide'))
  setHidden(true)
  setHidden(false)
  reduce(true)
  reduce(false)
  expect(channels.size).toBe(0)
  expect(running()).toBe(false)
})
