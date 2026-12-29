import { afterEach, expect, it, vi } from 'vitest'
import { AUTO_PAUSE, PING, REPOSITION, SWITCH, type PlaybackRequest } from '@/ts/playback'

const api = vi.hoisted(() => ({
  healthy: true,
  invoke: vi.fn(),
  listen: vi.fn(),
  emitTo: vi.fn(),
  show: vi.fn(),
  switchTo: vi.fn(),
  refreshCoverage: vi.fn(),
  setMuted: vi.fn(),
  setAutoPause: vi.fn(),
  dispose: vi.fn()
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: api.listen, emitTo: api.emitTo }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ label: 'wallitor_video_playback-m42', show: api.show })
}))
vi.mock('../video/player', () => ({
  WallpaperPlayer: class {
    get healthy() {
      return api.healthy
    }
    switchTo = api.switchTo
    setAutoPause = api.setAutoPause
    refreshCoverage = api.refreshCoverage
    setMuted = api.setMuted
    dispose = api.dispose
  }
}))

afterEach(() => vi.unstubAllGlobals())

it('targets its own player and acknowledges display moves without reloading the wallpaper', async () => {
  const request: PlaybackRequest = {
    id: '123',
    kind: 'video',
    mute: true,
    filename: 'clip.mp4',
    displayId: 'second',
    autoPause: { maximized: true, fullscreen: true, battery: false, fps: 0 },
    reply: 'first',
    deadline: Date.now() + 30000
  }
  const location = { search: new URLSearchParams({ request: JSON.stringify(request) }).toString() }
  const host = Object.assign(new EventTarget(), { location })
  vi.stubGlobal('window', host)
  const events = new Map<string, (event: { payload: unknown }) => Promise<void>>()
  api.listen.mockImplementation((event, fn) => {
    events.set(event, fn)
  })
  api.invoke.mockResolvedValue(true)

  await import('../video/playback')
  await vi.waitFor(() => expect(api.emitTo).toHaveBeenCalledWith('main', 'first', {}))
  expect(api.invoke).toHaveBeenCalledWith('set_wallpaper', { displayId: 'second' })
  expect(api.show).toHaveBeenCalledOnce()
  expect(api.switchTo).toHaveBeenCalledWith(request)
  for (const event of [SWITCH, REPOSITION, AUTO_PAUSE, PING]) {
    expect(api.listen).toHaveBeenCalledWith(event, expect.any(Function), {
      target: 'wallitor_video_playback-m42'
    })
  }

  await events.get(PING)!({ payload: 'ping-reply' })
  expect(api.emitTo).toHaveBeenLastCalledWith('main', 'ping-reply', {})
  expect(api.invoke).toHaveBeenLastCalledWith('set_wallpaper', { displayId: 'second', probe: true })
  expect(api.invoke).toHaveBeenCalledTimes(2)
  expect(api.refreshCoverage).not.toHaveBeenCalled()

  api.invoke.mockResolvedValueOnce(false)
  await events.get(PING)!({ payload: 'detached' })
  expect(api.invoke).toHaveBeenCalledTimes(4)
  expect(api.invoke).toHaveBeenLastCalledWith('set_wallpaper', { displayId: 'second' })
  expect(api.emitTo).toHaveBeenLastCalledWith('main', 'detached', {})
  expect(api.refreshCoverage).toHaveBeenCalledOnce()
  api.refreshCoverage.mockClear()
  api.invoke.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('Explorer unavailable'))
  await events.get(PING)!({ payload: 'not-ready' })
  expect(api.emitTo).toHaveBeenLastCalledWith('main', 'not-ready', {
    error: 'Explorer unavailable'
  })
  expect(api.refreshCoverage).not.toHaveBeenCalled()
  api.healthy = false
  await events.get(PING)!({ payload: 'decoder-error' })
  expect(api.emitTo).toHaveBeenLastCalledWith('main', 'decoder-error', { unhealthy: true })
  await events.get(REPOSITION)!({ payload: { displayId: 'second', reply: 'refit-error' } })
  expect(api.emitTo).toHaveBeenLastCalledWith('main', 'refit-error', { unhealthy: true })
  expect(api.invoke).toHaveBeenCalledTimes(6)
  api.healthy = true
  await events.get(REPOSITION)!({ payload: { displayId: 'moved', reply: 'move', mute: false } })
  expect(api.setMuted).toHaveBeenCalledWith(false)
  expect(api.invoke).toHaveBeenLastCalledWith('set_wallpaper', { displayId: 'moved' })
  expect(api.emitTo).toHaveBeenLastCalledWith('main', 'move', {})
  expect(api.refreshCoverage).toHaveBeenCalledOnce()
  api.invoke.mockRejectedValueOnce(new Error('display gone'))
  await events.get(REPOSITION)!({ payload: { displayId: 'missing', reply: 'failed' } })
  expect(api.emitTo).toHaveBeenLastCalledWith('main', 'failed', { error: 'display gone' })
  expect(api.setMuted).toHaveBeenCalledOnce()
  expect(api.refreshCoverage).toHaveBeenCalledOnce()
  expect(api.switchTo).toHaveBeenCalledOnce()
  const policy = { ...request.autoPause, fps: 24, battery: true }
  await events.get(AUTO_PAUSE)!({ payload: policy })
  expect(api.setAutoPause).toHaveBeenCalledWith(policy)
  host.dispatchEvent(new Event('pagehide'))
  expect(api.dispose).toHaveBeenCalledOnce()
})
