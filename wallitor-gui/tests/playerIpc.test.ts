import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  closePlayer,
  deliverPolicy,
  pingPlayer,
  PlayerTimeout,
  PlayerUnhealthy,
  reposition,
  switchWallpaper
} from '@/store/player'
import { TIMEOUT } from '@/ts/playback'
import type { Cell } from '@/ts/types'

const api = vi.hoisted(() => ({
  listen: vi.fn(),
  unlisten: vi.fn(),
  emitTo: vi.fn(),
  getByLabel: vi.fn(),
  once: vi.fn(),
  destroy: vi.fn()
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: api.listen, emitTo: api.emitTo }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class {
    static getByLabel = api.getByLabel
    once = api.once
    destroy = api.destroy
  }
}))

const policy = { fullscreen: true, maximized: false, battery: false, fps: 0 }
const cell: Cell = {
  path: 'library/42',
  img: '',
  config: {
    name: 'Clouds',
    info: { created: 1, description: '', media_type: 'video', entry_point: 'clouds.mp4' },
    option: { mute: true }
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  api.listen.mockResolvedValue(api.unlisten)
})
afterEach(() => vi.useRealTimers())

it('reports a broken decoder separately from a missing reply', async () => {
  const result = expect(pingPlayer('A')).rejects.toBeInstanceOf(PlayerUnhealthy)
  await vi.advanceTimersByTimeAsync(0)
  api.listen.mock.calls[0][1]({ payload: { unhealthy: true } })
  await result
  expect(api.unlisten).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('times out a pending send and releases the reply listener and policy lock', async () => {
  api.emitTo.mockReturnValue(new Promise(() => {}))
  const ping = expect(pingPlayer('A')).rejects.toBeInstanceOf(PlayerTimeout)
  const mute = expect(deliverPolicy('A', policy)).rejects.toBeInstanceOf(PlayerTimeout)
  await vi.advanceTimersByTimeAsync(5000)
  await Promise.all([ping, mute])
  expect(api.unlisten).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('removes a late listener without issuing the expired request', async () => {
  let resolve!: (unlisten: () => void) => void
  api.listen.mockReturnValue(new Promise((done) => (resolve = done)))
  const ping = expect(pingPlayer('A')).rejects.toBeInstanceOf(PlayerTimeout)
  await vi.advanceTimersByTimeAsync(5000)
  await ping
  resolve(api.unlisten)
  await vi.advanceTimersByTimeAsync(0)
  expect(api.unlisten).toHaveBeenCalledOnce()
  expect(api.emitTo).not.toHaveBeenCalled()
})

it('never closes, switches or moves a reused label after lookup times out', async () => {
  let resolve!: (value: { destroy: () => void }) => void
  api.getByLabel.mockReturnValue(new Promise((done) => (resolve = done)))
  const onRequest = vi.fn()
  const results = [
    closePlayer('A'),
    reposition('A', false),
    switchWallpaper('A', cell, policy, vi.fn(), onRequest)
  ].map((task) => expect(task).rejects.toBeInstanceOf(PlayerTimeout))
  await vi.advanceTimersByTimeAsync(TIMEOUT + 1000)
  await Promise.all(results)
  resolve({ destroy: api.destroy })
  await vi.advanceTimersByTimeAsync(0)
  expect(api.unlisten).toHaveBeenCalledTimes(2)
  expect(api.emitTo).not.toHaveBeenCalled()
  expect(onRequest).not.toHaveBeenCalled()
  expect(api.destroy).not.toHaveBeenCalled()
})

it('does not block a timed-out switch on destruction of an unresponsive new player', async () => {
  const unwatch = vi.fn()
  api.once.mockResolvedValue(unwatch)
  api.destroy.mockReturnValue(new Promise(() => {}))
  const pending = expect(
    switchWallpaper('A', cell, policy, vi.fn(), vi.fn())
  ).rejects.toBeInstanceOf(PlayerTimeout)
  await vi.advanceTimersByTimeAsync(TIMEOUT + 1000)
  await pending
  expect(unwatch).toHaveBeenCalledOnce()
  expect(api.destroy).toHaveBeenCalledOnce()
  expect(api.unlisten).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})
