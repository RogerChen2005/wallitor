/// <reference types="node" />
import { getEventListeners } from 'node:events'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import bloom from '../../examples/bloom.html?raw'
import gargantua from '../../examples/gargantua.html?raw'

function start(source: string) {
  type Notify = (sample: { status: string; value: unknown }) => void
  const channels = new Map<string, Notify>()
  const motion = Object.assign(new EventTarget(), { matches: false })
  const window = Object.assign(new EventTarget(), {
    matchMedia: () => motion,
    wallitor: {
      apiVersion: 1,
      subscribe(key: string, callback: Notify) {
        expect(channels.has(key)).toBe(false)
        channels.set(key, callback)
        return () => channels.delete(key)
      }
    }
  })
  // Exercise the real animation loops and observe inputs to the GPU.
  const uniforms = new Map<string, number[]>()
  const uniform = (name: string, ...values: number[]) => uniforms.set(name, values)
  const gpu = new Proxy(
    {
      getUniformLocation: (_: unknown, key: string) => key,
      getProgramParameter: () => true,
      getShaderParameter: () => true,
      FRAMEBUFFER_COMPLETE: 1,
      checkFramebufferStatus: () => 1,
      uniform1f: uniform,
      uniform3f: uniform,
      uniform4f: uniform,
      uniformMatrix3fv: (key: string, _: boolean, values: number[]) => uniforms.set(key, values)
    },
    { get: (obj, key) => Reflect.get(obj, key) ?? (() => {}) }
  )
  const canvas = Object.assign(new EventTarget(), { getContext: () => gpu })
  const document = Object.assign(new EventTarget(), { hidden: false, querySelector: () => canvas })
  let now = 0
  let frame: FrameRequestCallback | undefined
  runInNewContext(source.match(/<script>([\s\S]*?)<\/script>/)![1]!, {
    window,
    document,
    innerWidth: 640,
    innerHeight: 360,
    devicePixelRatio: 1,
    performance: { now: () => now },
    requestAnimationFrame(callback: FrameRequestCallback) {
      frame = callback
      return 1
    },
    cancelAnimationFrame() {
      frame = undefined
    }
  })
  const emit = (type: string, detail?: unknown) =>
    window.dispatchEvent(new CustomEvent(type, { detail }))
  return {
    channels,
    uniforms,
    emit,
    listeners: (type: string) => getEventListeners(window, type).length,
    sample(key: string, value: unknown) {
      channels.get(key)!({ status: value === null ? 'denied' : 'ready', value })
    },
    step() {
      frame?.((now += 60))
      frame?.((now += 60))
    },
    reduce(enabled: boolean) {
      motion.matches = enabled
      motion.dispatchEvent(new Event('change'))
    },
    hide(hidden: boolean) {
      document.hidden = hidden
      document.dispatchEvent(new Event('visibilitychange'))
    }
  }
}

it('keeps manual Bloom color and monitor layout independent of beat and accent permissions', () => {
  const { channels, emit, sample, uniforms, step } = start(bloom)
  expect(channels.size).toBe(0)
  emit('wallitor:params', { tint: '#be4499', followAccent: false, music: false })
  const manual = uniforms.get('palette')
  expect(channels.size).toBe(0)
  emit('wallitor:params', {})
  expect([...channels.keys()]).toEqual(['system.accentColor', 'audio.beat'])
  sample('system.accentColor', '#338877')
  expect(uniforms.get('palette')).not.toEqual(manual)
  const accent = uniforms.get('palette')
  emit('wallitor:layout', { viewport: { x: 0.5, y: 0, width: 0.5, height: 1 }, timeOrigin: 1 })
  sample('audio.beat', { strength: 0.8, bass: 0.9 })
  step()
  expect(uniforms.get('pulse')![0]).toBeGreaterThan(0)
  expect(uniforms.get('palette')).toEqual(accent)
  expect(uniforms.get('viewport')).toEqual([0.5, 0, 0.5, 1])
  sample('system.accentColor', null)
  expect(uniforms.get('palette')).toEqual(manual)
  sample('system.accentColor', '#338877')
  emit('wallitor:params', { followAccent: false, speed: 0 })
  expect(channels.size).toBe(0)
  expect(uniforms.get('palette')).toEqual(manual)
  expect(uniforms.get('pulse')).toEqual([0])
})

it('only tilts the disk with authorized local input and modulates gas independently', () => {
  const { channels, emit, sample, listeners, uniforms, step } = start(gargantua)
  emit('wallitor:params', { followPointer: false, music: false })
  step()
  const rest = uniforms.get('view')
  expect(channels.size).toBe(0)
  expect(listeners('wallitor:cursor')).toBe(0)
  expect(listeners('pointermove')).toBe(0)
  emit('wallitor:params', {})
  expect([...channels.keys()]).toEqual(['audio.beat'])
  expect(listeners('wallitor:cursor')).toBe(1)
  emit('wallitor:cursor', { x: 1, y: 0 })
  step()
  expect(uniforms.get('view')).not.toEqual(rest)
  expect(uniforms.get('pulse')).toEqual([0])
  emit('wallitor:params', { followPointer: false })
  sample('audio.beat', { strength: 0.9, bass: 0.5 })
  step()
  expect(uniforms.get('view')).toEqual(rest)
  expect(uniforms.get('pulse')![0]).toBeGreaterThan(0)
  sample('audio.beat', null)
  step()
  expect(uniforms.get('pulse')).toEqual([0])
})

it.each([
  { name: 'Bloom', source: bloom, input: 'wallitor:layout' },
  { name: 'Gargantua', source: gargantua, input: 'wallitor:cursor' }
])(
  '$name drops idle subscriptions and releases inputs on pause, hide and unload',
  ({ source, input }) => {
    const { channels, emit, listeners, hide, reduce } = start(source)
    emit('wallitor:params', {})
    const active = [...channels.keys()]
    expect(active).toContain('audio.beat')
    reduce(true)
    expect(channels.has('audio.beat')).toBe(false)
    reduce(false)
    emit('wallitor:pause')
    expect(channels.size).toBe(0)
    expect(listeners(input)).toBe(0)
    emit('wallitor:resume')
    expect([...channels.keys()]).toEqual(active)
    hide(true)
    expect(channels.size).toBe(0)
    expect(listeners(input)).toBe(0)
    hide(false)
    hide(false)
    expect([...channels.keys()]).toEqual(active)
    expect(listeners(input)).toBe(1)
    emit('pagehide')
    hide(false)
    expect(channels.size).toBe(0)
    expect(listeners(input)).toBe(0)
  }
)
