/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import clock from '../../examples/tide-clock.html?raw'

function startClock(
  hidden = false,
  gpu = false,
  innerWidth = 960,
  innerHeight = 540,
  devicePixelRatio = 1
) {
  const motion = Object.assign(new EventTarget(), { matches: false })
  const page = new EventTarget()
  type Listener = (snapshot: { status: string; value: unknown }) => void
  const channels = new Map<string, Listener>()
  const wallitor = {
    apiVersion: 1,
    get: vi.fn(),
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
    getContext: () => ctx,
    style: {},
    width: 0,
    height: 0,
    cloneNode() {
      return this
    },
    replaceWith() {}
  }
  const studio = Object.assign(new EventTarget(), element, { style: {} })
  const uniform = vi.fn()
  const gl = new Proxy(
    {
      canvas: studio,
      getProgramParameter: () => true,
      getShaderParameter: () => true,
      getUniformLocation: (_: unknown, key: string) => key,
      uniform2f: uniform,
      uniform3f: uniform
    },
    { get: (obj, key) => Reflect.get(obj, key) ?? noop }
  )
  Object.assign(studio, {
    getContext: (type: string) => (type === '2d' ? ctx : gpu ? gl : null)
  })
  const wave = { ...element }
  let pending: FrameRequestCallback | undefined
  let now = 0
  function step() {
    const next = pending
    pending = undefined
    next?.((now += 75))
  }
  const doc = Object.assign(new EventTarget(), {
    hidden,
    getElementById: (key: string) =>
      key === 'studio' ? studio : key === 'spectrum' ? wave : element,
    createElement: () => element,
    documentElement: { dataset: { theme: 'light' } }
  })
  runInNewContext(clock.match(/<script>([\s\S]*?)<\/script>/)![1]!, {
    window: { wallitor },
    document: doc,
    addEventListener: page.addEventListener.bind(page),
    innerWidth,
    innerHeight,
    devicePixelRatio,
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
  return {
    music,
    channels,
    move,
    fillRect,
    step,
    running,
    setHidden,
    reduce,
    page,
    studio,
    wave,
    uniform
  }
}

it('uses the visible stage at 4K without multiplying the backing store by zoom', () => {
  const { studio, wave, uniform, page, channels } = startClock(false, true, 2560, 1440, 1.5)
  expect(studio).toMatchObject({ width: 3840, height: 2160 })
  expect(wave).toMatchObject({ width: 879, height: 128 })
  const emit = channels.get('playback.viewport')!
  const visibleRect = { x: 0.125, y: 0.25, width: 0.5, height: 0.5 }
  const value = { width: 3840, height: 2160, visibleRect, zoom: 2, scaleFactor: 1.5 }
  const center = uniform.mock.calls.find(([key]) => key === 'center')!
  uniform.mockClear()
  emit({ status: 'ready', value })
  expect(studio.style).toMatchObject({ left: '12.5%', top: '25%', width: '50%', height: '50%' })
  expect(studio).toMatchObject({ width: 3840, height: 2160 })
  expect(uniform).toHaveBeenCalledWith('stage', 960, 540)
  expect(uniform).toHaveBeenCalledWith('center', center[1] - 240, center[2] - 270, center[3])
  expect(wave).toMatchObject({ width: 1758, height: 256 })
  uniform.mockClear()
  emit({ status: 'ready', value: { ...value } })
  expect(uniform).not.toHaveBeenCalled()
  page.dispatchEvent(new CustomEvent('wallitor:params', { detail: { eco: true } }))
  expect(studio).toMatchObject({ width: 1728, height: 972 })
  page.dispatchEvent(new CustomEvent('wallitor:params', { detail: { eco: false } }))
  expect(studio).toMatchObject({ width: 3840, height: 2160 })
  studio.dispatchEvent(new Event('webglcontextlost'))
  expect(studio).toMatchObject({ width: 1461, height: 822 })
  expect(studio.style).toMatchObject({ left: '12.5%', top: '25%', width: '50%', height: '50%' })
})

it('accepts native DPI corrections but falls back to local pixels for stale or missing snapshots', () => {
  const { studio, channels } = startClock(false, true, 1707, 960, 1.5)
  const emit = channels.get('playback.viewport')!
  const visibleRect = { x: 0, y: 0, width: 1, height: 1 }
  const viewport = { width: 2560, height: 1440, visibleRect, scaleFactor: 1.5, zoom: 1 }
  expect(studio.width).toBe(2561)
  emit({ status: 'ready', value: viewport })
  expect(studio.width).toBe(2560)
  emit({ status: 'ready', value: { ...viewport, width: 1280, height: 720 } })
  expect(studio.width).toBe(2561)
  emit({ status: 'ready', value: viewport })
  emit({ status: 'unsupported', value: null })
  expect(studio.width).toBe(2561)
  expect(startClock(false, true, 10240, 1440).studio).toMatchObject({ width: 5120, height: 720 })
  expect(startClock(false, true, 7680, 4320).studio).toMatchObject({ width: 3840, height: 2160 })
})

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
  expect(channels.has('playback.viewport')).toBe(true)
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
