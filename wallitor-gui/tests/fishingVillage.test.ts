/// <reference types="node" />
import { getEventListeners } from 'node:events'
import { createContext, runInContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import village from '../../examples/fishing-village.html?raw'

function setup() {
  // Run the real layer compositor. Skip rasterization but keep its canvas sizes and positions.
  const gradient = { addColorStop() {} }
  const draw = () => gradient
  function canvas() {
    const element = new EventTarget()
    const brush = new Proxy({}, { get: (_, key) => (key === 'canvas' ? element : draw) })
    return Object.assign(element, { getContext: () => brush })
  }
  const window = new EventTarget()
  const screen = canvas()
  const context = createContext({
    window,
    document: { querySelector: () => screen, createElement: canvas },
    innerWidth: 960,
    innerHeight: 540,
    devicePixelRatio: 1,
    clearTimeout,
    requestAnimationFrame: vi.fn(),
    cancelAnimationFrame: vi.fn()
  })
  const source = village.match(/<script>([\s\S]*?)<\/script>/)![1]
  runInContext(source!, context)
  const emit = (type: string, detail: unknown) =>
    window.dispatchEvent(new CustomEvent(type, { detail }))
  return { window, screen, context, emit }
}

it('renders the focal plane at physical resolution through 4K with smaller soft layers', () => {
  const { context } = setup()
  const size = runInContext('outputSize', context) as (
    w: number,
    h: number,
    dpr: number
  ) => number[]
  expect(size(1920, 1080, 1)).toEqual([1920, 1080])
  expect(size(2560, 1440, 1)).toEqual([2560, 1440])
  expect(size(2560, 1440, 1.5)).toEqual([3840, 2160])
  expect(size(1920, 1080, 2)).toEqual([3840, 2160])
  expect(size(7680, 4320, 1)).toEqual([3840, 2160])
  expect(size(10240, 1440, 1)).toEqual([5120, 720])
  Object.assign(context, { innerWidth: 3840, innerHeight: 2160 })
  runInContext('resize()', context)
  expect(runInContext('view.canvas.width', context)).toBe(3840)
  expect(
    runInContext('planes.find(p=>p.z===14).canvas.width === planes.find(p=>p.z===14).w', context)
  ).toBe(true)
  expect(runInContext('planes[0].canvas.width < planes[0].w', context)).toBe(true)
  expect(runInContext('reflection.canvas.width * reflection.canvas.height', context)).toBeLessThan(
    725000
  )
  expect(runInContext('lighting.canvas.width', context)).toBe(960)
})

it('follows authorized cursor events by depth, easing back to drift and releasing idle input', () => {
  const { window, screen, context, emit } = setup()
  const listeners = () => getEventListeners(window, 'wallitor:cursor')
  const step = runInContext(
    'resize(); now => { animate(now); return planes.map(p => p.dx - p.x) }',
    context
  ) as (now: number) => number[]

  emit('wallitor:params', { parallax: 0 })
  expect(listeners()).toHaveLength(0)
  emit('wallitor:params', { parallax: 100 })
  expect(listeners()).toHaveLength(1)
  expect(getEventListeners(screen, 'pointermove')).toHaveLength(0)
  emit('wallitor:cursor', { x: 1, y: 0 })
  const start = step(50)
  const shifted = step(100)
  expect(shifted.at(-1)!).toBeLessThan(start.at(-1)!)
  expect(shifted.at(-1)!).toBeLessThan(shifted[0]!)
  expect(shifted[0]!).toBeLessThan(0)
  emit('wallitor:cursor', null)
  expect(step(150).at(-1)!).toBeGreaterThan(shifted.at(-1)!)
  emit('wallitor:params', { parallax: 0 })
  expect(listeners()).toHaveLength(0)
  expect(step(200).every((x) => x === 0)).toBe(true)
})
