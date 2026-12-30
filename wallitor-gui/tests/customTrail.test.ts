/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import { afterEach, expect, it, vi } from 'vitest'
import { normalizePersonalization } from '@/ts/personalization'
import runtime from '../video/frame.js?raw'
import { htmlSurface } from '../video/html'
import { WallpaperPlayer } from '../video/player'

const policy = { maximized: false, fullscreen: false, battery: false, fps: 24 }
const custom = { ...normalizePersonalization().trail, kind: 'custom' as const }
const source = new TextEncoder().encode('<p>Sandbox</p>').buffer

afterEach(() => vi.unstubAllGlobals())

function sandbox() {
  const points: unknown[] = []
  const styles: unknown[] = []
  const channel = {
    port1: { onmessage: vi.fn<(event: { data: unknown }) => void>() },
    port2: {
      postMessage: vi.fn((data: unknown) => channel.port1.onmessage({ data })),
      close: vi.fn()
    }
  }
  const child = Object.assign(new EventTarget(), {
    MessageChannel: function () {
      return channel
    },
    requestAnimationFrame: (fn: FrameRequestCallback) => fn(0),
    cancelAnimationFrame: vi.fn()
  })
  child.addEventListener('wallitor:cursor', (event) => points.push((event as CustomEvent).detail))
  child.addEventListener('wallitor:trail', (event) => styles.push((event as CustomEvent).detail))
  const parent = Object.assign(new EventTarget(), {
    postMessage(data: string, _origin: string, ports: MessagePort[]) {
      parent.dispatchEvent(
        Object.assign(new Event('message'), {
          source: frame.contentWindow,
          origin: 'null',
          data,
          ports
        })
      )
    }
  })
  const frame = {
    sandbox: { add: vi.fn() },
    style: {},
    contentWindow: {
      postMessage: vi.fn((data: unknown) => {
        child.dispatchEvent(Object.assign(new Event('message'), { source: parent, data }))
      })
    },
    remove: vi.fn()
  }
  const createElement = vi.fn(() => frame)
  vi.stubGlobal('window', parent)
  vi.stubGlobal('document', {
    createElement,
    body: { append: () => child.dispatchEvent(new Event('load')) }
  })
  runInNewContext(runtime, {
    window: child,
    document: { currentScript: { dataset: { fps: 24 } }, getAnimations: () => [] },
    parent,
    Event,
    CustomEvent
  })
  return { points, styles, createElement, frame, port: channel.port2, child }
}

it('confines layout grants to the original source and revokes even while paused', async () => {
  const { child, port } = sandbox()
  const geometry = vi.fn(async () => [{ x: 0, y: 0, width: 0.1, height: 0.1 }])
  const received: unknown[] = []
  child.addEventListener('wallitor:layout', (e) => received.push((e as CustomEvent).detail))
  const player = new WallpaperPlayer(
    async () => source,
    async () => policy,
    async () => ({ onBattery: false, percent: 90 }),
    undefined,
    undefined,
    geometry
  )
  await player.switchTo({
    id: '1',
    kind: 'html',
    filename: 'old.html',
    displayId: 'left',
    autoPause: policy,
    deadline: Date.now() + 10000,
    reply: 'live',
    mute: true
  })
  try {
    player.setOptions('1', { icon_mode: 'custom' }, 'replacement.html')
    player.setOptions('1', { icon_mode: 'custom' }, '')
    expect(geometry).not.toHaveBeenCalled()
    player.setOptions('1', { icon_mode: 'custom' }, 'old.html')
    await vi.waitFor(() => expect(received).toHaveLength(1))
    expect(received[0]).toMatchObject({
      timeOrigin: 0,
      occupiedAreas: [{ width: 0.1, height: 0.1 }]
    })
    player.setAutoPause({ ...policy, manual: true })
    expect(received).toHaveLength(1)
    expect(port.postMessage).toHaveBeenLastCalledWith({ type: 'wallitor:pause' })
    player.setOptions('1', { sync_displays: true }, 'old.html')
    expect(received).toHaveLength(2)
    expect(received.at(-1)).toBeNull()
    player.setAutoPause(policy)
    await vi.waitFor(() => expect(received).toHaveLength(3))
    expect(received.at(-1)).toMatchObject({ occupiedAreas: [] })
    expect(port.postMessage).toHaveBeenNthCalledWith(4, { type: 'wallitor:resume' })
  } finally {
    player.dispose()
  }
})

it('sends only explicitly enabled custom positions to the original sandbox and follows its framing', async () => {
  const { points, styles, frame, port } = sandbox()
  const preview = htmlSurface(source)
  await preview.prepare()
  preview.moveCursor([0, 1])
  preview.setOptions(normalizePersonalization({ trail: { ...custom, kind: 'stars' } }))
  preview.moveCursor([0, 1])
  expect(port.postMessage).not.toHaveBeenCalled()
  const options = normalizePersonalization({ zoom: 2, x: 25, y: 100, trail: custom })
  preview.setOptions(options)
  preview.setOptions(options)
  preview.moveCursor([-0.1, 1])
  preview.moveCursor([NaN, 1])
  preview.moveCursor([0.75, 0.25])
  preview.moveCursor(null)
  expect(styles).toEqual([custom])
  expect(points).toEqual([{ x: 0.5, y: 0.625 }, null])
  expect(frame.contentWindow.postMessage).not.toHaveBeenCalled()
  options.trail.color = '#112233'
  preview.setOptions(options)
  expect(styles).toEqual([custom, { ...custom, color: '#112233' }])
  preview.setOptions(normalizePersonalization())
  preview.moveCursor([0.1, 0.8])
  expect(styles.at(-1)).toBeNull()
  expect(points).toEqual([{ x: 0.5, y: 0.625 }, null, null])
  preview.dispose()
  expect(port.close).toHaveBeenCalledOnce()
})

it('suspends custom sampling when paused and never allocates a built-in canvas', async () => {
  const { points, styles, createElement, port } = sandbox()
  const sample = vi.fn()
  const player = new WallpaperPlayer(
    async () => source,
    async () => policy,
    async () => ({ onBattery: false, percent: 90 }),
    undefined,
    sample
  )
  await player.switchTo({
    id: '7',
    kind: 'html',
    filename: 'page.html',
    displayId: 'A',
    autoPause: policy,
    deadline: Date.now() + 10000,
    reply: 'test',
    mute: true,
    option: { trail: custom }
  })
  expect(styles).toEqual([custom])
  player.moveCursor([0.5, 0.25])
  player.setAutoPause({ ...policy, manual: true })
  player.moveCursor([0.7, 0.8])
  expect(points).toEqual([{ x: 0.5, y: 0.25 }, null])
  player.setAutoPause(policy)
  // The iframe's play promise must settle before sampling is re-enabled.
  expect(sample).toHaveBeenLastCalledWith(0)
  await vi.waitFor(() => expect(sample).toHaveBeenLastCalledWith(24))
  player.moveCursor([1, 0])
  player.setOptions('7', { trail: { ...custom, opacity: 0 } }, 'page.html')
  player.moveCursor([0.7, 0.8])
  expect(points).toEqual([{ x: 0.5, y: 0.25 }, null, { x: 1, y: 0 }, null])
  expect(styles).toEqual([custom, null])
  expect(createElement.mock.calls).toEqual([['iframe']])
  expect(sample.mock.calls).toEqual([[24], [0], [24], [0]])
  player.dispose()
  expect(port.close).toHaveBeenCalledOnce()
})
