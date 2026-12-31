/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import helper from '../../skills/wallitor/viewport.js?raw'
import aurora from '../../examples/aurora.html?raw'
import canal from '../../examples/autumn-canal.html?raw'
import harbor from '../../examples/fishing-village.html?raw'
import bloom from '../../examples/bloom.html?raw'
import disk from '../../examples/gargantua.html?raw'
import water from '../scripts/reflected-scene.js?raw'

it('keeps downloadable single files in sync with the SDK and reflection code', () => {
  const normalize = (source: string) => source.trim().replaceAll('\r\n', '\n')
  for (const html of [aurora, canal, harbor, bloom, disk]) {
    const parts = [helper]
    if (html === aurora || html === canal) parts.push(water)
    const block = html.split('// BEGIN viewport.js')[1]!.split('// END viewport.js')[0]!
    expect(normalize(block)).toBe(parts.map(normalize).join('\n'))
  }
})

it('uses the physical client only once, even with fractional DPI, zoom and a shifted anchor', () => {
  const changed = vi.fn()
  const stop = vi.fn()
  let publish!: (frame: unknown) => void
  const window = Object.assign(new EventTarget(), {
    wallitor: {
      get: vi.fn(),
      subscribe(key: string, callback: typeof publish) {
        expect(key).toBe('playback.viewport')
        publish = callback
        callback({ status: 'pending', value: null })
        return stop
      }
    }
  })
  const context = { window, changed, innerWidth: 1707, innerHeight: 960, devicePixelRatio: 1.5 }
  const fit = runInNewContext(helper + '\nwatchViewport(changed)', context)
  const canvas = { width: 0, height: 0, style: {} }
  const visibleRect = { x: 0.125, y: 0.5, width: 0.5, height: 0.5 }
  const snapshot = { status: 'ready', value: { width: 2560, height: 1440, zoom: 2, visibleRect } }
  publish(snapshot)
  publish(snapshot)
  expect(changed).toHaveBeenCalledOnce()
  expect(fit(canvas)).toEqual(visibleRect)
  expect([canvas.width, canvas.height]).toEqual([2560, 1440])
  expect(canvas.style).toMatchObject({ left: '12.5%', top: '50%', width: '50%', height: '50%' })
  fit(canvas, 1920 * 1080)
  expect([canvas.width, canvas.height]).toEqual([1920, 1080])
  // A cached fixture should never turn a thumbnail into a desktop-sized frame.
  Object.assign(context, { innerWidth: 320, innerHeight: 180 })
  fit(canvas)
  expect([canvas.width, canvas.height]).toEqual([480, 270])
  window.dispatchEvent(new Event('pagehide'))
  expect(stop).toHaveBeenCalledOnce()
})
