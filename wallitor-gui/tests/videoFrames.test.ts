import { afterEach, expect, it, vi } from 'vitest'
import { VideoFrames } from '../video/videoFrames'
import { normalizePersonalization } from '../src/ts/personalization'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup() {
  vi.useFakeTimers()
  let id = 0
  const callbacks = new Map<number, VideoFrameRequestCallback>()
  const viewport = Object.assign(new EventTarget(), {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    matchMedia: vi.fn((media: string) => Object.assign(new EventTarget(), { media }))
  })
  vi.stubGlobal('window', viewport)
  const video = Object.assign(new EventTarget(), {
    videoWidth: 1920,
    videoHeight: 1080,
    style: {},
    paused: false,
    hidden: false,
    muted: false,
    playbackRate: 1,
    requestVideoFrameCallback(fn: VideoFrameRequestCallback) {
      callbacks.set(++id, fn)
      return id
    },
    cancelVideoFrameCallback(key: number) {
      callbacks.delete(key)
    }
  })
  const draw = vi.fn()
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    remove: vi.fn(),
    getContext: () => ({ canvas, drawImage: draw })
  }
  const append = vi.fn()
  vi.stubGlobal('document', { createElement: vi.fn(() => canvas), body: { append } })
  const output = new VideoFrames(video as unknown as HTMLVideoElement)
  function frame(time: number) {
    const pending = [...callbacks.values()]
    callbacks.clear()
    for (const callback of pending)
      callback(time, { expectedDisplayTime: time } as VideoFrameCallbackMetadata)
  }
  return { video, output, frame, callbacks, canvas, draw, append, viewport }
}

it.each([15, 24, 30, 60])(
  'presents a 60 Hz video at %i fps without altering its clock or audio',
  (fps) => {
    const { video, output, frame, canvas, draw, callbacks } = setup()
    output.setFps(fps)
    expect(canvas.width / canvas.height).toBe(video.videoWidth / video.videoHeight)
    expect(video.hidden).toBe(true)
    expect(callbacks.size).toBe(1)
    for (let i = 1; i < 60; i++) frame((i * 1000) / 60)
    expect(draw).toHaveBeenCalledTimes(fps)
    expect(video.muted).toBe(false)
    expect(video.playbackRate).toBe(1)
    output.dispose()
    expect(callbacks.size).toBe(0)
  }
)

it('fits the capped canvas to the physical display and releases it with the player', () => {
  const { video, output, frame, callbacks, canvas, draw, viewport } = setup()
  video.videoWidth = 3840
  video.videoHeight = 2160
  output.setFps(30)
  expect(canvas.width * canvas.height).toBe(1920 * 1080)
  frame(50)
  expect(draw).toHaveBeenLastCalledWith(video, 0, 0, 3840, 2160, 0, 0, 1920, 1080)
  output.stop()
  video.paused = true
  viewport.devicePixelRatio = 1.5
  viewport.dispatchEvent(new Event('resize'))
  expect(draw).toHaveBeenLastCalledWith(video, 0, 0, 3840, 2160, 0, 0, 2880, 1620)
  viewport.dispatchEvent(new Event('resize'))
  expect(draw).toHaveBeenCalledTimes(3)
  expect(callbacks.size).toBe(0)
  viewport.innerWidth = 3840
  viewport.dispatchEvent(new Event('resize'))
  expect(draw).toHaveBeenLastCalledWith(video, 0, 540, 3840, 1080, 0, 0, 3840, 1080)
  video.videoWidth = 1280
  video.videoHeight = 720
  video.dispatchEvent(new Event('resize'))
  expect(draw).toHaveBeenLastCalledWith(video, 0, 180, 1280, 360, 0, 0, 1280, 360)
  output.dispose()
  viewport.dispatchEvent(new Event('resize'))
  video.dispatchEvent(new Event('resize'))
  expect(canvas.width * canvas.height).toBe(0)
  expect(draw).toHaveBeenCalledTimes(5)
})

it('crops a 4K source before downsampling and follows live zoom and position while paused', () => {
  const { video, output, canvas, draw, frame } = setup()
  video.videoWidth = 3840
  video.videoHeight = 2160
  output.setFps(30)
  output.setLayout(normalizePersonalization({ zoom: 2 }))
  frame(50)
  expect(draw).toHaveBeenNthCalledWith(2, video, 960, 540, 1920, 1080, 0, 0, 1920, 1080)
  expect(draw).toHaveBeenNthCalledWith(3, video, 960, 540, 1920, 1080, 0, 0, 1920, 1080)
  video.paused = true
  output.setLayout(normalizePersonalization({ zoom: 2, x: 25, y: 100 }))
  expect(draw).toHaveBeenLastCalledWith(video, 480, 1080, 1920, 1080, 0, 0, 1920, 1080)
  expect(video.style).toMatchObject({ transform: 'scale(2)', objectPosition: '25% 100%' })
  expect(canvas.style).toMatchObject({ width: '1920px', height: '1080px', objectFit: 'fill' })
  output.setLayout(normalizePersonalization({ zoom: 2, x: 25, y: 100, volume: 25 }))
  expect(draw).toHaveBeenCalledTimes(4)
  output.setLayout(normalizePersonalization({ zoom: 3 }))
  expect(draw).toHaveBeenLastCalledWith(video, 1280, 720, 1280, 720, 0, 0, 1280, 720)
  output.dispose()
})

it('matches native size, clipping and letterboxing at off-center anchors', () => {
  const { video, output, canvas, draw, viewport } = setup()
  viewport.innerWidth = 1440
  viewport.innerHeight = 1440
  viewport.devicePixelRatio = 2
  output.setLayout(normalizePersonalization({ fit: 'none', x: 75, y: 25 }))
  output.setFps(24)
  expect(draw).toHaveBeenLastCalledWith(video, 360, 0, 1440, 1080, 0, 0, 1440, 1080)
  expect(canvas.style).toMatchObject({
    left: '0px',
    top: '90px',
    width: '1440px',
    height: '1080px'
  })
  output.setLayout(normalizePersonalization({ fit: 'contain', x: 75, y: 20, zoom: 1.5 }))
  expect(draw).toHaveBeenLastCalledWith(video, 480, 0, 1280, 1080, 0, 0, 1280, 1080)
  expect(canvas.style).toMatchObject({
    left: '0px',
    top: '45px',
    width: '1440px',
    height: '1215px'
  })
  output.setLayout(normalizePersonalization({ fit: 'fill', x: 75, y: 25, zoom: 2 }))
  expect(draw).toHaveBeenLastCalledWith(video, 720, 135, 960, 540, 0, 0, 960, 540)
  expect(canvas.style).toMatchObject({ left: '0px', top: '0px', height: '1440px' })
  output.dispose()
})

it('tracks DPI-only changes and releases resolution listeners', () => {
  const { video, output, draw, viewport } = setup()
  video.videoWidth = 3840
  video.videoHeight = 2160
  output.setFps(30)
  const initial = viewport.matchMedia.mock.results[0]!.value as EventTarget
  viewport.devicePixelRatio = 1.25
  initial.dispatchEvent(new Event('change'))
  expect(draw).toHaveBeenLastCalledWith(video, 0, 0, 3840, 2160, 0, 0, 2400, 1350)
  expect(viewport.matchMedia).toHaveBeenLastCalledWith('(resolution: 1.25dppx)')
  const second = viewport.matchMedia.mock.results[1]!.value as EventTarget
  viewport.devicePixelRatio = 1.5
  initial.dispatchEvent(new Event('change'))
  expect(draw).toHaveBeenCalledTimes(2)
  second.dispatchEvent(new Event('change'))
  expect(draw).toHaveBeenLastCalledWith(video, 0, 0, 3840, 2160, 0, 0, 2880, 1620)
  const last = viewport.matchMedia.mock.results[2]!.value as EventTarget
  const remove = vi.spyOn(last, 'removeEventListener')
  output.dispose()
  expect(remove).toHaveBeenCalledWith('change', expect.any(Function))
})

it('sizes a contained portrait video to the visible frame on a landscape display', () => {
  const { video, output, frame, canvas, draw, viewport } = setup()
  video.videoWidth = 2160
  video.videoHeight = 3840
  output.setLayout(normalizePersonalization({ fit: 'contain' }))
  output.setFps(30)
  expect([canvas.width, canvas.height]).toEqual([608, 1080])
  frame(40)
  expect(draw).toHaveBeenLastCalledWith(video, 0, 0, 2160, 3840, 0, 0, 608, 1080)
  viewport.devicePixelRatio = 1.5
  viewport.dispatchEvent(new Event('resize'))
  // Round once after applying DPI to the exact 607.5 CSS pixels.
  expect([canvas.width, canvas.height]).toEqual([911, 1620])
  output.dispose()
})

it('tracks fit, zoom and pan on a portrait display without restarting frame callbacks', () => {
  const { video, output, canvas, draw, viewport, callbacks } = setup()
  viewport.innerWidth = 1080
  viewport.innerHeight = 1920
  video.videoWidth = 3840
  video.videoHeight = 2160
  output.setFps(30)
  expect([canvas.width, canvas.height]).toEqual([1080, 1920])
  output.setLayout(normalizePersonalization({ fit: 'contain' }))
  expect([canvas.width, canvas.height]).toEqual([1080, 608])
  output.setLayout(normalizePersonalization({ fit: 'contain', zoom: 2 }))
  expect(draw).toHaveBeenLastCalledWith(video, 960, 0, 1920, 2160, 0, 0, 1080, 1215)
  output.setLayout(normalizePersonalization({ fit: 'contain', zoom: 2, x: 0 }))
  expect(draw).toHaveBeenLastCalledWith(video, 0, 0, 1920, 2160, 0, 0, 1080, 1215)
  expect(draw).toHaveBeenCalledTimes(4)
  output.setLayout(normalizePersonalization({ fit: 'cover' }))
  expect([canvas.width, canvas.height]).toEqual([1080, 1920])
  expect(callbacks.size).toBe(1)
  output.dispose()
})

it('bounds a zoomed contain canvas by the visible source resolution even at high DPI', () => {
  const { video, output, canvas, viewport } = setup()
  video.videoWidth = 3840
  video.videoHeight = 2160
  output.setLayout(normalizePersonalization({ fit: 'contain', zoom: 3 }))
  output.setFps(30)
  expect([canvas.width, canvas.height]).toEqual([1280, 720])
  viewport.devicePixelRatio = 2.5
  viewport.dispatchEvent(new Event('resize'))
  expect([canvas.width, canvas.height]).toEqual([1280, 720])
  output.dispose()
})

it('keeps native playback uncapped and stops all drawing on pause, disable and disposal', () => {
  const { video, output, frame, canvas, draw, callbacks, append } = setup()
  output.setFps(0)
  expect(document.createElement).not.toHaveBeenCalled()
  output.setFps(15)
  output.setFps(30)
  expect(append).toHaveBeenCalledOnce()
  expect(callbacks.size).toBe(1)
  output.stop()
  frame(40)
  expect(draw).toHaveBeenCalledOnce()
  output.start()
  frame(80)
  expect(draw).toHaveBeenCalledTimes(2)
  output.setFps(0)
  expect(video.hidden).toBe(false)
  expect(canvas.remove).toHaveBeenCalledOnce()
  expect(callbacks.size).toBe(0)
  output.dispose()
  expect(canvas.remove).toHaveBeenCalledOnce()
})
