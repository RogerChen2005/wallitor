/// <reference types="node" />
import { runInNewContext } from 'node:vm'
import { afterEach, expect, it, vi } from 'vitest'
import {
  normalizePersonalization,
  normalizeParams,
  videoUrl,
  type TrailOptions
} from '@/ts/personalization'
import { htmlSurface } from '../video/html'
import runtime from '../video/frame.js?raw'
import { WallpaperPlayer } from '../video/player'
import { TrailRenderer } from '../video/trail'

const none = { battery: false, fullscreen: false, maximized: false, fps: 0 }
const trail: TrailOptions = {
  ...normalizePersonalization().trail,
  kind: 'light'
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('upgrades absent settings, bounds edited files and filters malformed HTML values', () => {
  expect(normalizePersonalization()).toMatchObject({
    volume: 100,
    speed: 1,
    fit: 'cover',
    x: 50,
    y: 50,
    zoom: 1,
    pointer: false,
    trail: { kind: 'off' },
    params: {}
  })
  expect(normalizePersonalization({ pointer: true }).pointer).toBe(true)
  expect(normalizePersonalization({ pointer: 'true' } as never).pointer).toBe(false)
  expect(normalizePersonalization({ trail: { ...trail, kind: 'custom' } }).pointer).toBe(false)
  expect(
    normalizePersonalization({
      volume: 150,
      speed: 0,
      x: -1,
      y: NaN,
      zoom: 12,
      trail: { ...trail, duration: 2, count: 450, color: 'url(https://example.org)', opacity: -2 }
    })
  ).toMatchObject({
    volume: 100,
    speed: 0.25,
    x: 0,
    y: 50,
    zoom: 3,
    trail: { duration: 100, count: 64, color: '#70caff', opacity: 0 }
  })
  const edited = JSON.parse(
    '{"__proto__":1,"constructor":true,"prototype":"bad","a.b":2,"nested":{},"x":null}'
  )
  expect(
    normalizeParams({
      ...edited,
      enabled: true,
      title: '海',
      tint: '#abcdef',
      many: 'x'.repeat(257),
      nan: NaN
    })
  ).toEqual({ enabled: true, title: '海', tint: '#abcdef' })
  expect(
    Object.keys(
      normalizeParams(Object.fromEntries(Array.from({ length: 70 }, (_, i) => ['key' + i, i])))
    )
  ).toHaveLength(64)
})

it('uses a single encoded ID for streaming, preserves current mute and updates only the playing entry', async () => {
  const video = {
    paused: true,
    muted: true,
    videoWidth: 800,
    videoHeight: 450,
    style: {},
    volume: 1,
    playbackRate: 1,
    src: '',
    play: vi.fn(async () => {
      video.paused = false
    }),
    pause: () => {
      video.paused = true
    },
    removeAttribute: vi.fn(),
    load: vi.fn(),
    remove: vi.fn()
  }
  const convert = vi.fn(() => 'http://wallitor-video.localhost/e698a5')
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { convertFileSrc: convert } })
  vi.stubGlobal('document', { createElement: () => video, body: { append: vi.fn() } })
  const read = vi.fn(async (id: string) => videoUrl(id))
  const sample = vi.fn()
  const blob = vi.spyOn(URL, 'createObjectURL')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const player = new WallpaperPlayer(
    read,
    async () => none,
    async () => ({ onBattery: false, percent: 100 }),
    undefined,
    sample
  )
  await player.switchTo({
    id: '春',
    displayId: 'A',
    kind: 'video',
    filename: 'clip.mp4',
    mute: true,
    reply: 'a',
    deadline: Date.now() + 20000,
    autoPause: none,
    option: { volume: 40, speed: 1.5, zoom: 1.25, fit: 'contain', x: 12, y: 83 }
  })
  expect(convert).toHaveBeenCalledWith('e698a5', 'wallitor-video')
  expect(video.src).toBe('http://wallitor-video.localhost/e698a5')
  expect(blob).not.toHaveBeenCalled()
  expect(video.volume).toBe(0.4)
  expect(video.playbackRate).toBe(1.5)
  expect(video.style).toMatchObject({
    objectPosition: '12% 83%',
    objectFit: 'contain',
    transform: 'scale(1.25)'
  })
  player.setOptions('other', { volume: 100, trail }, 'clip.mp4')
  expect(video.volume).toBe(0.4)
  player.setOptions('春', { trail: { ...trail, kind: 'custom' } }, 'clip.mp4')
  player.moveCursor([0.5, 0.5])
  expect(sample).not.toHaveBeenCalled()
  player.setOptions('春', { volume: 28, trail }, 'clip.mp4')
  expect(video.volume).toBe(0.28)
  expect(video.muted).toBe(true)
  expect(video.playbackRate).toBe(1)
  expect(video.style).toMatchObject({ objectFit: 'cover', transform: 'none' })
  player.setAutoPause({ ...none, manual: true })
  player.moveCursor([0.25, 0.7])
  let resume!: () => void
  video.play.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => (resume = resolve))
    video.paused = false
  })
  player.setAutoPause(none)
  expect(sample.mock.calls).toEqual([[30], [0]])
  resume()
  await vi.waitFor(() => expect(sample).toHaveBeenLastCalledWith(30))
  player.setOptions('春', { trail: { ...trail, opacity: 0 } }, 'clip.mp4')
  expect(sample.mock.calls).toEqual([[30], [0], [30], [0]])
  expect(read).toHaveBeenCalledOnce()
  expect(video.play).toHaveBeenCalledTimes(2)
  player.dispose()
  expect(revoke).not.toHaveBeenCalled()
})

it('initializes the sandbox with data, updates it live and ignores messages from arbitrary frames', async () => {
  const parent = Object.assign(new EventTarget(), { postMessage: vi.fn() })
  const child = Object.assign(new EventTarget(), {
    requestAnimationFrame: (fn: FrameRequestCallback) => fn(0),
    cancelAnimationFrame: vi.fn()
  })
  const messages = vi.fn((data: unknown) => {
    child.dispatchEvent(Object.assign(new Event('message'), { source: parent, data }))
  })
  const frame = {
    sandbox: { add: vi.fn() },
    style: {},
    contentWindow: { postMessage: messages },
    srcdoc: '',
    remove: vi.fn()
  }
  vi.stubGlobal('window', parent)
  vi.stubGlobal('document', { createElement: () => frame, body: { append: vi.fn() } })
  const params = { label: '"></script><script>untrusted()</script>', speed: 3, enabled: true }
  const surface = htmlSurface(new TextEncoder().encode('<div>test</div>').buffer, 0, params)
  const container = { append: vi.fn() }
  const ready = surface.prepare(container as unknown as HTMLElement)
  expect(container.append).toHaveBeenCalledWith(frame)
  expect(frame.srcdoc).not.toContain('untrusted()</script>')
  const attr = frame.srcdoc.match(/data-params="([^"]+)"/)?.[1]
  const observed: unknown[] = []
  child.addEventListener('wallitor:params', (e) => observed.push((e as CustomEvent).detail))
  runInNewContext(runtime, {
    window: child,
    document: { currentScript: { dataset: { params: attr, fps: 0 } } },
    parent,
    Event,
    CustomEvent
  })
  child.dispatchEvent(new Event('load'))
  expect(observed).toEqual([params])
  parent.dispatchEvent(
    Object.assign(new Event('message'), {
      source: frame.contentWindow,
      origin: 'null',
      data: 'wallitor:ready'
    })
  )
  await ready
  surface.setOptions(normalizePersonalization({ params, trail }))
  child.dispatchEvent(
    Object.assign(new Event('message'), {
      source: {},
      data: { type: 'wallitor:params', params: { fake: true } }
    })
  )
  expect(messages).not.toHaveBeenCalled()
  surface.setOptions(normalizePersonalization({ params: { enabled: false }, trail }))
  expect(observed).toEqual([params, { enabled: false }])
  expect(messages.mock.calls).toEqual([
    [{ type: 'wallitor:params', params: { enabled: false } }, '*']
  ])
  surface.dispose()
})

it('coalesces edits made while an HTML preview is still loading', async () => {
  const parent = new EventTarget()
  const target = { postMessage: vi.fn() }
  const iframe = { sandbox: { add: vi.fn() }, style: {}, contentWindow: target, remove: vi.fn() }
  vi.stubGlobal('window', parent)
  vi.stubGlobal('document', { createElement: () => iframe, body: { append: vi.fn() } })
  const preview = htmlSurface(new TextEncoder().encode('<div>test</div>').buffer)
  const ready = preview.prepare()
  preview.setOptions(normalizePersonalization({ params: { speed: 1 } }))
  preview.setOptions(normalizePersonalization({ params: { speed: 2 } }))
  expect(target.postMessage).not.toHaveBeenCalled()
  parent.dispatchEvent(
    Object.assign(new Event('message'), { source: target, origin: 'null', data: 'wallitor:ready' })
  )
  await ready
  expect(target.postMessage.mock.calls).toEqual([
    [{ type: 'wallitor:params', params: { speed: 2 } }, '*']
  ])
  preview.dispose()
})

it.each(['light', 'stars', 'fireflies'] as const)(
  'bounds the %s layer, limits drawing and fully idles after fading',
  (kind) => {
    const scheduled = new Map<number, FrameRequestCallback>()
    let key = 0
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      scheduled.set(++key, fn)
      return key
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => scheduled.delete(id))
    vi.spyOn(performance, 'now').mockReturnValue(0)
    const draw = vi.fn()
    const canvas = { width: 0, height: 0, style: {}, remove: vi.fn(), getContext: () => context }
    const context = {
      canvas,
      resetTransform: vi.fn(),
      clearRect: vi.fn(),
      scale: vi.fn(),
      beginPath: draw,
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn()
    }
    const createElement = vi.fn(() => canvas)
    vi.stubGlobal('document', { createElement })
    const container = { clientWidth: 7680, clientHeight: 2160, append: vi.fn() }
    const renderer = new TrailRenderer(container as unknown as HTMLElement)
    const tick = (t: number) => {
      const work = [...scheduled.values()]
      scheduled.clear()
      for (const cb of work) cb(t)
    }
    renderer.configure({ ...trail, kind: 'off' })
    renderer.move(0, 0)
    renderer.configure({ ...trail, kind: 'custom' })
    renderer.move(0.5, 0.5)
    expect(createElement).not.toHaveBeenCalled()
    renderer.configure({ ...trail, kind, duration: 200, count: 4 }, 15)
    renderer.move(-0.1, 0)
    expect(createElement).not.toHaveBeenCalled()
    for (let i = 0; i < 10; i++) renderer.move(i / 10, i / 10)
    expect(createElement).toHaveBeenCalledOnce()
    expect(scheduled.size).toBe(1)
    expect(canvas.width * canvas.height * 4).toBeLessThan(1024 * 1024)
    expect(canvas.style).toMatchObject({ pointerEvents: 'none' })
    tick(0)
    expect(draw).toHaveBeenCalledTimes(kind === 'fireflies' ? 8 : 4)
    tick(40)
    expect(context.clearRect).toHaveBeenCalledOnce()
    tick(70)
    expect(context.clearRect).toHaveBeenCalledTimes(2)
    tick(240)
    expect(scheduled.size).toBe(0)
    expect(canvas.width).toBe(0)
    expect(canvas.remove).toHaveBeenCalledOnce()
    renderer.move(0.2, 0.3)
    renderer.clear()
    expect(scheduled.size).toBe(0)
  }
)
