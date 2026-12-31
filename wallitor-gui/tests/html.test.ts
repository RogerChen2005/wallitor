/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import runtime from '../video/frame.js?raw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { projectFolder } from '@/ts/library'
import { projectDocument } from '../video/project'
import { htmlSurface } from '../video/html'

afterEach(() => vi.unstubAllGlobals())

function setup(entry = '', data?: ArrayBuffer) {
  const host = new EventTarget()
  const frame = {
    contentWindow: { postMessage: vi.fn() },
    sandbox: { add: vi.fn() },
    allow: '',
    srcdoc: '',
    onload: () => {},
    remove: vi.fn(),
    style: { opacity: '' }
  }
  vi.stubGlobal('window', host)
  vi.stubGlobal('document', { createElement: () => frame, body: { append: vi.fn() } })
  const html = '<!DOCTYPE html><script>runWallpaper()</script>'
  const surface = htmlSurface(data ?? new TextEncoder().encode(html).buffer, 0, undefined, entry)
  const message = (data: string, source: object = frame.contentWindow, origin = 'null') => {
    host.dispatchEvent(Object.assign(new Event('message'), { source, origin, data }))
  }
  return { surface, frame, message }
}

describe('HTML wallpaper', () => {
  it('loads only validated directory projects and blocks connections before user code', () => {
    const entry = 'project-Ab1/index.html'
    expect(projectFolder(entry)).toBe('project-Ab1')
    for (const name of [
      'a.html',
      'project/../other/index.html',
      'project/a.html',
      'project-"bad/index.html'
    ]) {
      expect(projectFolder(name)).toBeUndefined()
    }
    const parts = [Buffer.from('WLP1')]
    for (const [name, value] of Object.entries({
      'index.html': '<script src="./js/entry.js"></script>',
      'js/entry.js': "import {test} from './sub.mjs'; import('../next.js')",
      'js/sub.mjs': "export const test = '</script><script>breakOut()'",
      'pic.png': 'binary'
    })) {
      const lengths = Buffer.alloc(8)
      lengths.writeUInt32LE(Buffer.byteLength(name))
      lengths.writeUInt32LE(Buffer.byteLength(value), 4)
      parts.push(lengths, Buffer.from(name), Buffer.from(value))
    }
    const data = Uint8Array.from(Buffer.concat(parts)).buffer
    expect(() => projectDocument(data.slice(0, data.byteLength - 1))).toThrow('badProject')
    expect(() => projectDocument(new ArrayBuffer(4))).toThrow('badProject')
    const frame = setup(entry, data).frame
    expect(frame.srcdoc).toContain("script-src 'unsafe-inline' blob:")
    expect(frame.srcdoc).toContain('wallitor:/js/sub.mjs')
    expect(frame.srcdoc).toContain('wallitor:/next.js')
    expect(frame.srcdoc).not.toContain('<script>breakOut()')
    for (const src of [frame.srcdoc, setup().frame.srcdoc]) {
      expect(src).toContain("connect-src 'none'")
      expect(src.indexOf('connect-src')).toBeLessThan(src.indexOf('<script'))
      expect(src).toContain("base-uri 'none'")
    }
  })

  it('only accepts readiness from the sandbox and forwards pause and resume', async () => {
    const { surface, frame, message } = setup()
    const ready = surface.prepare()
    expect(frame.sandbox.add.mock.calls).toEqual([['allow-scripts']])
    for (const feature of [
      'camera',
      'microphone',
      'geolocation',
      'display-capture',
      'clipboard-read',
      'clipboard-write',
      'usb'
    ]) {
      expect(frame.allow).toContain(`${feature} 'none'`)
    }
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

  it('binds the original port once and drops it when the document navigates', async () => {
    const { surface, frame, message } = setup()
    const ready = surface.prepare()
    const original = { postMessage: vi.fn(), close: vi.fn() }
    const other = { postMessage: vi.fn(), close: vi.fn() }
    const hello = (port: typeof original, source: object) =>
      window.dispatchEvent(
        Object.assign(new Event('message'), {
          source,
          origin: 'null',
          data: 'wallitor:port',
          ports: [port]
        })
      )
    frame.onload()
    hello(other, {})
    hello(original, frame.contentWindow)
    hello(other, frame.contentWindow)
    message('wallitor:ready')
    await ready
    surface.deliver({ clock: { status: 'ready', value: { unixMs: 42 } } })
    expect(original.postMessage).toHaveBeenCalledOnce()
    frame.onload()
    hello(other, frame.contentWindow)
    surface.deliver({ clock: { status: 'ready', value: { unixMs: 60 } } })
    expect(original.close).toHaveBeenCalledOnce()
    expect(original.postMessage).toHaveBeenCalledOnce()
    expect(other.postMessage).not.toHaveBeenCalled()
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
