/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import { afterEach, expect, it, vi } from 'vitest'
import { normalizePersonalization } from '@/ts/personalization'
import samples from '../video/demoSnapshots.json'
import runtime from '../video/frame.js?raw'
import { htmlSurface } from '../video/html'
import { WallpaperPlayer } from '../video/player'
import { channelList, type HtmlDocument, type Snapshots } from '../video/wallpaperApi'

const policy = { maximized: false, fullscreen: false, battery: false, fps: 24 }
const custom = { ...normalizePersonalization().trail, kind: 'custom' as const }
const source = new TextEncoder().encode('<p>Sandbox</p>').buffer

afterEach(() => vi.unstubAllGlobals())

interface ReadOnlyApi {
  apiVersion: number
  get(name: string): { status: string; value: unknown }
  subscribe(name: string, listener: (value: unknown) => void): () => void
}

function sandbox() {
  const requests = vi.fn()
  const points: unknown[] = []
  const styles: unknown[] = []
  const channel = {
    port1: { onmessage: vi.fn<(event: { data: unknown }) => void>(), postMessage: requests },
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
    body: {
      append: () => {
        runInNewContext(runtime, {
          window: child,
          document: {
            currentScript: { dataset: { fps: 24, channels: channelList } },
            getAnimations: () => []
          },
          parent,
          Event,
          CustomEvent
        })
        child.dispatchEvent(new Event('load'))
      }
    }
  })
  return { points, styles, createElement, frame, port: channel.port2, child, requests }
}

it('coalesces watches, one-shot get and legacy interests without starting idle readers', async () => {
  const { child, requests } = sandbox()
  const preview = htmlSurface(source)
  await preview.prepare()
  const api = (child as typeof child & { wallitor: ReadOnlyApi }).wallitor
  await Promise.resolve()
  expect(requests).not.toHaveBeenCalled()
  api.get('unsupported')
  api.get('system.language')
  api.get('system.language')
  const a = api.subscribe('audio.beat', vi.fn())
  const b = api.subscribe('audio.beat', vi.fn())
  await Promise.resolve()
  expect(requests).toHaveBeenCalledExactlyOnceWith({
    type: 'wallitor:demand',
    watch: ['audio.beat'],
    once: ['system.language']
  })
  a()
  await Promise.resolve()
  expect(requests).toHaveBeenCalledOnce()
  b()
  b()
  await Promise.resolve()
  expect(requests).toHaveBeenLastCalledWith({ type: 'wallitor:demand', watch: [], once: [] })
  const cb = vi.fn()
  child.addEventListener('wallitor:layout', cb)
  await Promise.resolve()
  expect(requests).toHaveBeenLastCalledWith({
    type: 'wallitor:demand',
    watch: ['layout'],
    once: []
  })
  child.removeEventListener('wallitor:layout', cb)
  await Promise.resolve()
  expect(requests).toHaveBeenLastCalledWith({ type: 'wallitor:demand', watch: [], once: [] })
  preview.dispose()
})

it('keeps paused and denied one-shot readers idle until the state changes', async () => {
  const { child, requests } = sandbox()
  const preview = htmlSurface(source)
  await preview.prepare()
  const api = (child as typeof child & { wallitor: ReadOnlyApi }).wallitor
  preview.deliver({ 'audio.beat': { status: 'denied', value: null } })
  api.get('audio.beat')
  await Promise.resolve()
  expect(requests).not.toHaveBeenCalled()
  preview.pause()
  api.get('clock')
  await Promise.resolve()
  api.get('clock')
  await Promise.resolve()
  expect(requests).toHaveBeenCalledOnce()
  await preview.play()
  api.get('clock')
  await Promise.resolve()
  expect(requests).toHaveBeenCalledTimes(2)
  preview.dispose()
})

it('samples for legacy listeners only with an active custom trail', async () => {
  const { child, requests, port } = sandbox()
  const preview = htmlSurface(source)
  await preview.prepare()
  const api = (child as typeof child & { wallitor: ReadOnlyApi }).wallitor
  const legacy = vi.fn()
  child.addEventListener('wallitor:cursor', legacy)
  await Promise.resolve()
  const expectWatch = (watch: string[]) =>
    expect(requests).toHaveBeenLastCalledWith({ type: 'wallitor:demand', watch, once: [] })
  expectWatch(['trail'])
  const off = api.subscribe('cursor', vi.fn())
  await Promise.resolve()
  expectWatch(['cursor', 'trail'])
  port.postMessage({ type: 'wallitor:cursor', detail: { x: 0, y: 0 } })
  expect(legacy).not.toHaveBeenCalled()
  off()
  await Promise.resolve()
  expectWatch(['trail'])
  port.postMessage({ type: 'wallitor:trail', detail: custom })
  await Promise.resolve()
  expectWatch(['cursor', 'trail'])
  port.postMessage({ type: 'wallitor:cursor', detail: { x: 0, y: 0 } })
  expect(legacy).toHaveBeenCalledOnce()
  port.postMessage({ type: 'wallitor:trail', detail: null })
  await Promise.resolve()
  expectWatch(['trail'])
  child.removeEventListener('wallitor:cursor', legacy)
  await Promise.resolve()
  expectWatch([])
  preview.dispose()
})

it('keeps preview pointer subscriptions local with trails off, built in, transparent or custom', async () => {
  const { child, points, port } = sandbox()
  const demand = vi.fn()
  const preview = htmlSurface(source, 24, {}, 'scene.html', {
    desktop: false,
    start: vi.fn(),
    refresh: vi.fn(),
    close: vi.fn(),
    demand
  })
  await preview.prepare()
  const api = (child as typeof child & { wallitor: ReadOnlyApi }).wallitor
  const ask = (watch: string[], once: string[] = []) =>
    (port as unknown as MessagePort).onmessage!(
      new MessageEvent('message', {
        data: { type: 'wallitor:demand', watch, once }
      })
    )
  const seen = vi.fn()
  const off = api.subscribe('cursor', seen)
  ask(['cursor', 'clock'])
  expect(demand).toHaveBeenLastCalledWith(['clock'], [])
  expect(api.get('cursor')).toEqual({ status: 'denied', value: null })
  preview.moveCursor([0.2, 0.3])
  expect(api.get('cursor').status).toBe('denied')
  const style = normalizePersonalization({ pointer: true, zoom: 2, x: 25, y: 100 })
  preview.setOptions(style)
  const ready = (value: unknown) => ({ status: 'ready', value })
  expect(api.get('cursor')).toEqual(ready(null))
  for (const trail of [
    style.trail,
    { ...custom, kind: 'stars' as const },
    { ...custom, opacity: 0 }
  ]) {
    preview.setOptions({ ...style, trail })
    preview.moveCursor([0.75, 0.25])
    expect(api.get('cursor')).toEqual(ready({ x: 0.5, y: 0.625 }))
    preview.moveCursor([2, 0])
    expect(api.get('cursor')).toEqual(ready({ x: 0.5, y: 0.625 }))
    preview.moveCursor(null)
    expect(api.get('cursor')).toEqual(ready(null))
    expect(points).toEqual([])
  }
  preview.pause()
  preview.moveCursor([1, 0])
  expect(api.get('cursor')).toEqual({ status: 'paused', value: null })
  await preview.play()
  expect(api.get('cursor')).toEqual(ready(null))
  preview.setOptions(normalizePersonalization({ trail: custom }))
  preview.moveCursor([0.25, 0.75])
  expect(points).toEqual([{ x: 0.25, y: 0.75 }])
  expect(api.get('cursor')).toEqual(ready(points[0]))
  preview.setOptions(normalizePersonalization({ pointer: true }))
  off()
  ask([])
  port.postMessage.mockClear()
  preview.moveCursor([0, 1])
  expect(port.postMessage).not.toHaveBeenCalled()
  ask([], ['cursor'])
  expect(api.get('cursor')).toEqual(ready({ x: 0, y: 1 }))
  preview.setOptions(normalizePersonalization())
  expect(api.get('cursor')).toEqual({ status: 'denied', value: null })
  preview.dispose()
})

it('delivers every Rust snapshot through the frame registry, including denied channels', async () => {
  const { child } = sandbox()
  const preview = htmlSurface(source)
  await preview.prepare()
  try {
    const api = (child as typeof child & { wallitor: ReadOnlyApi }).wallitor
    const seen = new Map<string, unknown>()
    for (const key of Object.keys(samples)) {
      api.subscribe(key, (snapshot) => seen.set(key, snapshot))
      expect(api.get(key).status, key).toBe('pending')
    }
    preview.deliver(structuredClone(samples))
    for (const [key, snapshot] of Object.entries(samples)) {
      expect(api.get(key), key).toEqual(snapshot)
      expect(seen.get(key), key).toEqual(snapshot)
    }
  } finally {
    preview.dispose()
  }
})

it('installs a read-only local cache and accepts real values only on the document port', async () => {
  const { child, frame, port } = sandbox()
  const preview = htmlSurface(source)
  await preview.prepare()
  const api = (child as typeof child & { wallitor: ReadOnlyApi }).wallitor
  expect(api.apiVersion).toBe(1)
  expect(Object.keys(api).sort()).toEqual(['apiVersion', 'get', 'subscribe'])
  expect(Object.isFrozen(api)).toBe(true)
  expect(Reflect.set(child, 'wallitor', {})).toBe(false)
  expect(Reflect.deleteProperty(child, 'wallitor')).toBe(false)
  expect(api.get('__proto__')).toEqual({ status: 'unsupported', value: null })
  const pending = { status: 'pending', value: null }
  const seen: unknown[] = []
  const broken = api.subscribe('desktop.icons', () => {
    throw new Error('ignored')
  })
  const off = api.subscribe('desktop.icons', (state) => seen.push([state, api.get('clock')]))
  expect(seen).toEqual([[pending, pending]])
  expect(port.postMessage).not.toHaveBeenCalled()
  const forged = { 'desktop.icons': { status: 'ready', value: ['fake'] } }
  child.dispatchEvent(
    Object.assign(new Event('message'), {
      source: window,
      data: { type: 'wallitor:api', detail: forged }
    })
  )
  child.dispatchEvent(new CustomEvent('wallitor:layout', { detail: forged }))
  expect(api.get('desktop.icons')).toEqual(pending)

  const clock = { status: 'ready', value: { unixMs: 1234 } }
  const boxes = { status: 'ready', value: [{ x: 0, y: 0, width: 0.2, height: 0.1 }] }
  preview.deliver({ 'desktop.icons': boxes, clock })
  expect(seen.at(-1)).toEqual([boxes, clock])
  const snapshot = api.get('desktop.icons')
  const rects = snapshot.value as { x: number }[]
  expect([snapshot, rects, rects[0]].every(Object.isFrozen)).toBe(true)
  expect(Reflect.set(rects[0]!, 'x', -1)).toBe(false)
  expect(frame.contentWindow.postMessage).not.toHaveBeenCalled()
  off()
  off()
  broken()
  preview.deliver(null)
  expect(api.get('clock')).toEqual(pending)
  expect(api.get('desktop.icons')).toEqual(pending)
  const denied = { status: 'denied', value: null }
  preview.deliver({ 'desktop.icons': denied })
  expect(api.get('desktop.icons')).toEqual(denied)
  expect(seen).toHaveLength(2)
  preview.dispose()
})

it('routes desktop legacy events through the Rust grant without parallel cursor or layout scans', async () => {
  const { child, points, styles } = sandbox()
  const layouts: unknown[] = []
  child.addEventListener('wallitor:layout', (e) => layouts.push((e as CustomEvent).detail))
  let publish!: (data: Snapshots | null) => void
  const api: HtmlDocument['api'] = {
    desktop: true,
    start: async (deliver) => {
      publish = deliver
    },
    refresh: vi.fn(),
    close: vi.fn()
  }
  const sample = vi.fn()
  const geometry = vi.fn(async () => [])
  const player = new WallpaperPlayer(
    async () => ({ data: source, api }),
    async () => policy,
    async () => ({ onBattery: false, percent: 90 }),
    undefined,
    sample,
    geometry
  )
  await player.switchTo({
    id: '1',
    kind: 'html',
    filename: 'scene.html',
    displayId: 'main',
    autoPause: policy,
    deadline: Date.now() + 10000,
    reply: 'test',
    mute: true,
    option: { trail: custom, icon_mode: 'custom', sync_displays: true }
  })
  try {
    player.moveCursor([0.5, 0.1])
    expect(sample).not.toHaveBeenCalled()
    expect(geometry).not.toHaveBeenCalled()
    expect(points).toEqual([])
    expect(styles).toEqual([])
    expect(layouts).toEqual([])
    const ready = (value: unknown) => ({ status: 'ready', value })
    const point = { x: 0.3, y: 0.8 }
    const layout = { occupiedAreas: [{ x: 0, y: 0, width: 0.2, height: 0.1 }] }
    publish({ cursor: ready(point), layout: ready(layout), trail: ready(custom) })
    expect(styles).toEqual([custom])
    expect(points).toEqual([point])
    expect(layouts).toEqual([layout])
    const paused = { status: 'paused', value: null }
    publish({ cursor: paused, trail: paused, layout: paused })
    expect(points.at(-1)).toBeNull()
    expect(styles.at(-1)).toEqual(custom)
    expect(layouts).toHaveLength(1)
    const denied = { status: 'denied', value: null }
    publish({ cursor: denied, trail: denied, layout: { status: 'unavailable', value: null } })
    expect(styles.at(-1)).toBeNull()
    expect(layouts.at(-1)).toBeNull()
    player.setOptions('1', { icon_mode: 'dim' }, 'scene.html')
    expect(geometry).toHaveBeenCalledOnce()
  } finally {
    player.dispose()
  }
  expect(api.close).toHaveBeenCalledOnce()
})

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
