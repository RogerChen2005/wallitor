/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import runtime from '../video/frame.js?raw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { htmlSurface } from '../video/html'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const host = new EventTarget()
  const frame = {
    contentWindow: { postMessage: vi.fn() },
    sandbox: { add: vi.fn() },
    srcdoc: '',
    remove: vi.fn(),
    style: { opacity: '' }
  }
  vi.stubGlobal('window', host)
  vi.stubGlobal('document', { createElement: () => frame, body: { append: vi.fn() } })
  const html = '<!DOCTYPE html><script>runWallpaper()</script>'
  const surface = htmlSurface(new TextEncoder().encode(html).buffer)
  const message = (data: string, source: object = frame.contentWindow, origin = 'null') => {
    host.dispatchEvent(Object.assign(new Event('message'), { source, origin, data }))
  }
  return { surface, frame, message }
}

describe('HTML wallpaper', () => {
  it('only accepts readiness from the sandbox and forwards pause and resume', async () => {
    const { surface, frame, message } = setup()
    const ready = surface.prepare()
    expect(frame.sandbox.add.mock.calls).toEqual([['allow-scripts']])
    expect(frame.srcdoc).toMatch(/default-src 'none'[\s\S]*runWallpaper\(\)/)
    expect(frame.style.opacity).toBe('0')
    message('wallitor:failed', {})
    message('wallitor:failed', frame.contentWindow, 'https://example.org')
    message('wallitor:ready')
    await ready
    surface.show()
    expect(frame.style.opacity).toBe('1')
    surface.pause()
    expect(surface.paused).toBe(true)
    await surface.play()
    expect(surface.paused).toBe(false)
    expect(frame.contentWindow.postMessage.mock.calls).toEqual([
      ['wallitor:pause', '*'],
      ['wallitor:resume', '*']
    ])
    surface.dispose()
    expect(frame.remove).toHaveBeenCalledOnce()
  })

  it('reports a script error before showing the candidate', async () => {
    const { surface, frame, message } = setup()
    const ready = surface.prepare()
    message('wallitor:failed')
    await expect(ready).rejects.toThrow('wallitor:scriptFailed')
    expect(frame.style.opacity).toBe('0')
    surface.dispose()
  })
})

function frameRuntime(fps: number) {
  const parent = {}
  const pending = new Map<number, FrameRequestCallback>()
  let id = 0
  const host = Object.assign(new EventTarget(), {
    requestAnimationFrame(callback: FrameRequestCallback) {
      pending.set(++id, callback)
      return id
    },
    cancelAnimationFrame(handle: number) {
      pending.delete(handle)
    },
    reportError: vi.fn()
  })
  runInNewContext(runtime, {
    window: host,
    document: { currentScript: { dataset: { fps } }, getAnimations: () => [] },
    parent,
    Event
  })
  function tick(time: number) {
    const callbacks = [...pending.values()]
    pending.clear()
    for (const callback of callbacks) callback(time)
  }
  function message(data: unknown, source = parent) {
    host.dispatchEvent(Object.assign(new Event('message'), { data, source }))
  }
  return { host, pending, tick, message }
}

describe('sandbox animation frames', () => {
  it.each([0, 15, 24, 30, 60])('paces %i fps on a 120 Hz display', (fps) => {
    const { host, tick } = frameRuntime(fps)
    let count = 0
    function animate() {
      count++
      host.requestAnimationFrame(animate)
    }
    host.requestAnimationFrame(animate)
    for (let i = 0; i < 120; i++) tick((1000 * i) / 120)
    expect(count).toBe(fps || 120)
  })

  it('batches callbacks, supports cancellation within a frame and defers new work', () => {
    const { host, pending, tick } = frameRuntime(0)
    const run = vi.fn()
    const cancelled = vi.fn()
    const next = vi.fn()
    const fail = new Error('frame failure')
    host.requestAnimationFrame(() => {
      host.cancelAnimationFrame(key)
      host.requestAnimationFrame(next)
      throw fail
    })
    const key = host.requestAnimationFrame(cancelled)
    host.requestAnimationFrame(run)
    expect(pending.size).toBe(1)
    tick(10)
    expect(cancelled).not.toHaveBeenCalled()
    expect(host.reportError).toHaveBeenCalledWith(fail)
    expect(run).toHaveBeenCalledWith(10)
    expect(next).not.toHaveBeenCalled()
    tick(20)
    expect(next).toHaveBeenCalledWith(20)
    expect(pending.size).toBe(0)
  })

  it('preserves callback IDs while paused and honors live updates from the parent only', () => {
    const { host, pending, tick, message } = frameRuntime(15)
    const cancelled = vi.fn()
    const run = vi.fn()
    const key = host.requestAnimationFrame(cancelled)
    message('wallitor:pause')
    message('wallitor:pause')
    host.cancelAnimationFrame(key)
    host.requestAnimationFrame(run)
    expect(pending.size).toBe(0)
    message('wallitor:resume')
    message('wallitor:resume')
    expect(pending.size).toBe(1)
    tick(100)
    expect(cancelled).not.toHaveBeenCalled()
    host.requestAnimationFrame(run)
    message({ type: 'wallitor:fps', fps: 0 }, {})
    tick(116)
    expect(run).toHaveBeenCalledOnce()
    message({ type: 'wallitor:fps', fps: 0 })
    tick(133)
    expect(run).toHaveBeenCalledTimes(2)
    expect(pending.size).toBe(0)
  })

  it('updates an existing frame without replacing it or repeating identical settings', async () => {
    const { surface, frame, message } = setup()
    const ready = surface.prepare()
    message('wallitor:ready')
    await ready
    surface.setFps(24)
    surface.setFps(24)
    expect(frame.contentWindow.postMessage.mock.calls).toEqual([
      [{ type: 'wallitor:fps', fps: 24 }, '*']
    ])
    expect(frame.remove).not.toHaveBeenCalled()
    surface.dispose()
  })
})
