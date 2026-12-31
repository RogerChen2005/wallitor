import { afterEach, beforeEach, expect, expectTypeOf, it, vi } from 'vitest'
import type { WallitorChannels } from '../../skills/wallitor/wallitor'
import clock from '../../skills/wallitor/templates/clock.html?raw'
import english from '../../docs/html-api.md?raw'
import chinese from '../../docs/html-api-cn.md?raw'
import samples from '../video/demoSnapshots.json'
import { WallpaperApi, readHtml } from '../video/wallpaperApi'
import { WallpaperPlayer } from '../video/player'

const ipc = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
  unlisten: vi.fn(),
  snapshot: vi.fn()
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: ipc.listen }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: ipc.invoke }))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'player-a' }) }))

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  ipc.listen.mockResolvedValue(ipc.unlisten)
  ipc.invoke.mockImplementation(async (cmd: string, args: unknown) => {
    if (cmd === 'get_media') return new ArrayBuffer(4)
    if (cmd === 'wallpaper_api_snapshot') return ipc.snapshot(args)
    if (cmd !== 'wallpaper_api_close') throw new Error(cmd)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const frame = {
  snapshots: { clock: { status: 'ready', value: { unixMs: 1000 } } },
  nextMs: 750
}

it('keeps the public types and both quick starts aligned with the bundled assets', () => {
  expectTypeOf<keyof WallitorChannels>().toEqualTypeOf<keyof typeof samples>()
  for (const guide of [english, chinese]) {
    expect(guide.replaceAll('\r\n', '\n')).toContain(clock.trim().replaceAll('\r\n', '\n'))
    for (const key of Object.keys(samples)) expect(guide).toContain('`' + key + '`')
  }
})

it('uses one opaque token from content read to close and follows Rust pacing', async () => {
  ipc.snapshot.mockResolvedValue(frame)
  const { api } = await readHtml('123', 'project/index.html')
  const session = ipc.invoke.mock.calls[0]![1].session
  expect(session).toMatch(/^[0-9a-f-]{36}$/)
  expect(ipc.invoke).toHaveBeenCalledWith('get_media', {
    id: '123',
    expectedEntry: 'project/index.html',
    session
  })
  expect(ipc.snapshot).not.toHaveBeenCalled()
  const deliver = vi.fn()
  api.demand!(['clock'], [])
  await api.start(deliver, false)
  expect(ipc.listen).toHaveBeenCalledWith('wallitor-permissions', expect.any(Function), {
    target: 'player-a'
  })
  expect(ipc.snapshot).toHaveBeenCalledWith({
    session,
    paused: false,
    refresh: true,
    watch: ['clock'],
    once: []
  })
  await vi.advanceTimersByTimeAsync(749)
  expect(ipc.snapshot).toHaveBeenCalledOnce()
  expect(deliver.mock.calls).toEqual([[frame.snapshots]])
  await vi.advanceTimersByTimeAsync(1)
  expect(ipc.snapshot).toHaveBeenLastCalledWith({
    session,
    paused: false,
    refresh: false,
    watch: ['clock'],
    once: []
  })
  api.close()
  api.close()
  expect(ipc.unlisten).toHaveBeenCalledOnce()
  expect(ipc.invoke).toHaveBeenLastCalledWith('wallpaper_api_close', { session })
  expect(vi.getTimerCount()).toBe(0)
})

it('drops stale in-flight samples on revocation and coalesces refreshes while paused', async () => {
  const api = new WallpaperApi('first')
  const deliver = vi.fn()
  let finish!: (f: typeof frame) => void
  const restricted = {
    snapshots: { 'desktop.icons': { status: 'denied', value: null } },
    nextMs: 50
  }
  ipc.snapshot.mockResolvedValue(restricted).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    })
  )
  api.demand(['desktop.icons'], [])
  await api.start(deliver, false)
  const invalidate = ipc.listen.mock.calls[0]![1]
  invalidate({ payload: 'other' })
  expect(deliver).not.toHaveBeenCalled()
  invalidate({ payload: 'first' })
  api.refresh(true)
  api.refresh()
  expect(deliver.mock.calls).toEqual([[null]])
  expect(ipc.snapshot).toHaveBeenCalledOnce()
  finish(frame)
  await vi.advanceTimersByTimeAsync(10000)
  expect(ipc.snapshot).toHaveBeenCalledTimes(2)
  expect(ipc.snapshot).toHaveBeenLastCalledWith({
    session: 'first',
    paused: true,
    refresh: true,
    watch: ['desktop.icons'],
    once: []
  })
  expect(deliver.mock.calls).toEqual([[null], [restricted.snapshots]])
  expect(vi.getTimerCount()).toBe(0)
  api.refresh(false)
  expect(ipc.snapshot).toHaveBeenLastCalledWith({
    session: 'first',
    paused: false,
    refresh: true,
    watch: ['desktop.icons'],
    once: []
  })
  api.close()
  await vi.advanceTimersByTimeAsync(100)
  expect(deliver).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

it('blocks delivery until replacement succeeds, even if another invalidation arrives', async () => {
  const api = new WallpaperApi('instance')
  const deliver = vi.fn()
  let mount!: () => void
  const replace = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        mount = resolve
      })
  )
  ipc.snapshot.mockResolvedValue(frame)
  api.demand(['clock'], [])
  await api.start(deliver, false, replace)
  await vi.advanceTimersByTimeAsync(0)
  const invalidate = ipc.listen.mock.calls[0]![1]
  invalidate({ payload: 'instance' })
  api.refresh(true)
  invalidate({ payload: 'instance' })
  await vi.advanceTimersByTimeAsync(10000)
  expect(replace).toHaveBeenCalledOnce()
  expect(deliver.mock.calls).toEqual([[frame.snapshots], [null]])
  expect(ipc.snapshot).toHaveBeenCalledOnce()
  api.demand(['clock'], [])
  mount()
  await vi.advanceTimersByTimeAsync(0)
  expect(ipc.snapshot).toHaveBeenCalledTimes(2)
  expect(ipc.snapshot).toHaveBeenLastCalledWith({
    session: 'instance',
    watch: ['clock'],
    once: [],
    paused: true,
    refresh: true
  })
  expect(vi.getTimerCount()).toBe(0)
  api.close()
})

it('clears the cache after an IPC failure and requests a complete replacement', async () => {
  ipc.snapshot.mockRejectedValueOnce(new Error('interrupted')).mockResolvedValue(frame)
  const api = new WallpaperApi('recover')
  api.demand(['clock'], [])
  const deliver = vi.fn()
  await api.start(deliver, false)
  await vi.advanceTimersByTimeAsync(1000)
  expect(deliver.mock.calls).toEqual([[null], [frame.snapshots]])
  expect(ipc.snapshot).toHaveBeenLastCalledWith({
    session: 'recover',
    watch: ['clock'],
    once: [],
    paused: false,
    refresh: true
  })
  api.close()
})

it('does not poll for unread, invalid or released channels and never repeats a one-shot', async () => {
  const api = new WallpaperApi('idle')
  const deliver = vi.fn()
  ipc.snapshot.mockResolvedValue(frame)
  await api.start(deliver, false)
  api.demand(['system.secrets'], [])
  api.demand({}, null)
  api.refresh()
  await vi.advanceTimersByTimeAsync(60000)
  expect(ipc.snapshot).not.toHaveBeenCalled()
  api.demand([], ['clock'])
  await vi.advanceTimersByTimeAsync(60000)
  expect(ipc.snapshot).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
  api.demand(['clock'], [])
  await vi.advanceTimersByTimeAsync(100)
  api.demand([], [])
  await vi.advanceTimersByTimeAsync(60000)
  expect(ipc.snapshot).toHaveBeenCalledTimes(3)
  expect(ipc.snapshot).toHaveBeenLastCalledWith(expect.objectContaining({ watch: [], once: [] }))
  expect(vi.getTimerCount()).toBe(0)
  api.close()
})

it('defers option refresh until the next read after going idle', async () => {
  const api = new WallpaperApi('params')
  ipc.snapshot.mockResolvedValue({
    snapshots: { params: { status: 'ready', value: {} } },
    nextMs: 0
  })
  await api.start(vi.fn(), false)
  api.demand([], ['params'])
  await vi.advanceTimersByTimeAsync(100)
  api.refresh()
  expect(ipc.snapshot).toHaveBeenCalledOnce()
  api.demand(['params'], [])
  expect(ipc.snapshot).toHaveBeenLastCalledWith(
    expect.objectContaining({ refresh: true, watch: ['params'] })
  )
  api.close()
})

it('refreshes the viewport on resize or DPI changes only while watched and active', async () => {
  const api = new WallpaperApi('viewport')
  const watch = 'playback.viewport'
  const frame = { clientWidth: 1920, clientHeight: 1080 } as HTMLIFrameElement
  const disconnect = vi.fn()
  const observe = vi.fn()
  const media = new EventTarget()
  let resized!: () => void
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback
      }
      observe = observe
      disconnect = disconnect
    }
  )
  vi.stubGlobal('matchMedia', () => media)
  vi.stubGlobal('devicePixelRatio', 1)
  ipc.snapshot.mockResolvedValue({ snapshots: { [watch]: samples[watch] }, nextMs: 0 })
  await api.start(vi.fn(), false, undefined, undefined, () => ({ frame, zoom: 1, x: 0.5, y: 0.5 }))
  api.demand([], [watch])
  await vi.advanceTimersByTimeAsync(1000)
  expect(ipc.snapshot).toHaveBeenCalledOnce()
  expect(observe).not.toHaveBeenCalled()
  api.demand([watch], [])
  await vi.advanceTimersByTimeAsync(1000)
  expect(observe).toHaveBeenCalledWith(frame)
  resized()
  expect(ipc.snapshot).toHaveBeenCalledTimes(2)
  Object.assign(frame, { clientWidth: 1536 })
  resized()
  await vi.advanceTimersByTimeAsync(1000)
  expect(ipc.snapshot).toHaveBeenLastCalledWith(
    expect.objectContaining({
      watch: [watch],
      once: [watch],
      refresh: false
    })
  )
  vi.stubGlobal('devicePixelRatio', 1.5)
  media.dispatchEvent(new Event('change'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(ipc.snapshot).toHaveBeenCalledTimes(4)
  api.refresh(true)
  expect(disconnect).toHaveBeenCalledOnce()
  api.refresh(false)
  expect(observe).toHaveBeenCalledTimes(2)
  api.demand([], [])
  expect(disconnect).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1000)
  expect(vi.getTimerCount()).toBe(0)
  api.close()
})

it('cancels pending audio when the last listener goes away during a read', async () => {
  const api = new WallpaperApi('drop')
  const deliver = vi.fn()
  let finish!: (v: unknown) => void
  ipc.snapshot
    .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    .mockResolvedValue({ snapshots: {}, nextMs: 0 })
  api.demand(['audio.beat'], [])
  await api.start(deliver, false)
  api.demand([], [])
  finish({ snapshots: { 'audio.beat': { status: 'pending', value: null } }, nextMs: 50 })
  await vi.advanceTimersByTimeAsync(30000)
  expect(deliver).not.toHaveBeenCalled()
  expect(ipc.snapshot).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
  api.close()
})

it('releases a late native session even when the player closed during the file read', async () => {
  const policy = { maximized: false, fullscreen: false, battery: false, fps: 0 }
  const api = new WallpaperApi('late')
  let finish!: (doc: { data: ArrayBuffer; api: WallpaperApi }) => void
  const player = new WallpaperPlayer(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
    async () => policy,
    async () => ({ onBattery: false, percent: 90 })
  )
  const switching = player.switchTo({
    id: '1',
    filename: 'index.html',
    kind: 'html',
    mute: true,
    reply: 'r',
    displayId: 'x',
    autoPause: policy,
    deadline: Date.now() + 10000
  })
  player.dispose()
  await expect(switching).rejects.toThrow('playerClosed')
  finish({ data: new ArrayBuffer(4), api })
  await vi.advanceTimersByTimeAsync(0)
  expect(ipc.invoke).toHaveBeenCalledWith('wallpaper_api_close', { session: 'late' })
  expect(ipc.snapshot).not.toHaveBeenCalled()
})
