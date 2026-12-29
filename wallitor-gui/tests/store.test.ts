import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useWallpaperStore } from '@/store'
import { locale } from '@/i18n'
import {
  AUTO_PAUSE,
  REPOSITION,
  SWITCH,
  type PlaybackRequest,
  type PlaybackResult
} from '@/ts/playback'
import type { Cell } from '@/ts/types'
import { playerLabel } from '@/store/player'
import { trayState } from '@/ts/tray'

const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  emitTo: vi.fn(),
  listen: vi.fn(),
  unlisten: vi.fn(),
  getByLabel: vi.fn(),
  destroy: vi.fn(),
  create: vi.fn()
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: api.listen, emitTo: api.emitTo }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class {
    static getByLabel = api.getByLabel
    constructor(label: string, options: { url: string }) {
      api.create(label, options)
    }
    once = vi.fn()
    destroy = api.destroy
  }
}))
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: async () => false }))

const cell: Cell = {
  path: 'C:\\Wallitor\\resource\\1700000000',
  img: '',
  config: {
    name: 'A',
    info: { created: 1, description: '', media_type: 'video', entry_point: 'A.mp4' },
    option: { mute: true }
  }
}

const monitors = [
  { id: 'A', x: 0, y: 0, width: 1920, height: 1080, primary: true },
  { id: 'B', x: -2560, y: -240, width: 2560, height: 1440, primary: false }
]
const label = playerLabel('A')
const other = { ...cell, path: cell.path + '9' }
const defaults = { maximized: true, fullscreen: true, battery: false, fps: 0 }

async function start(cellToPlay = cell) {
  const store = useWallpaperStore()
  const pending = store.applyWallpaper(cellToPlay)
  await vi.waitFor(() => expect(api.create).toHaveBeenCalled())
  api.listen.mock.calls[0][1]({ payload: {} })
  await pending
  api.listen.mockClear()
  api.create.mockClear()
}

beforeEach(async () => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  api.destroy.mockResolvedValue(undefined)
  api.listen.mockResolvedValue(api.unlisten)
  api.invoke.mockResolvedValueOnce(monitors)
  const store = useWallpaperStore()
  await store.refreshDisplays()
  api.invoke.mockResolvedValueOnce(JSON.stringify(store.settings))
  await store.loadSettings()
  api.invoke.mockClear()
})

afterEach(() => vi.useRealTimers())

describe('tray controls', () => {
  it('updates menu labels and available commands with the active media and locale', async () => {
    const store = useWallpaperStore()
    expect(trayState(store)).toMatchObject({
      canPause: false,
      canAdvance: false,
      canMute: false,
      canRefit: false,
      quit: '退出'
    })
    await start()
    expect(trayState(store)).toMatchObject({ canPause: true, canMute: true, canRefit: true })
    await store.togglePlayback('pause')
    await store.togglePlayback('mute')
    api.invoke.mockResolvedValue(true)
    await store.saveSettings({ ...store.settings, language: 'en' })
    expect(trayState(store)).toMatchObject({
      pause: 'Resume all wallpapers',
      mute: 'Restore video sound',
      quit: 'Quit'
    })
    await store.stopWallpaper()
    expect(trayState(store)).toMatchObject({ canPause: true, canMute: true, canRefit: false })
    await store.togglePlayback('pause')
    await store.togglePlayback('mute')
    expect(trayState(store)).toMatchObject({ canPause: false, canMute: false })
  })

  it('keeps temporary controls out of saved settings and applies them to new screens', async () => {
    const store = useWallpaperStore()
    await start()
    await store.togglePlayback('pause')
    await store.togglePlayback('mute')
    expect(api.invoke).not.toHaveBeenCalled()
    api.invoke.mockResolvedValue(true)
    await store.saveSettings({ ...store.settings, pause_battery: true })
    const policy = { ...defaults, battery: true, manual: true, muteAll: true }
    expect(api.emitTo).toHaveBeenLastCalledWith(label, AUTO_PAUSE, policy)
    expect(store.settings).not.toHaveProperty('manual')
    expect(store.settings).not.toHaveProperty('muteAll')
    store.selectTarget('B')
    const pending = store.applyWallpaper(cell)
    await vi.waitFor(() => expect(api.create).toHaveBeenCalled())
    const params = new URL(api.create.mock.calls[0][1].url, 'https://localhost').searchParams
    expect(JSON.parse(params.get('request')!).autoPause).toEqual(policy)
    api.listen.mock.calls[0][1]({ payload: {} })
    await pending
    await store.togglePlayback('pause')
    expect(store.paused).toBe(false)
    expect(store.muted).toBe(true)
  })

  it('rolls back session controls on failed delivery and allows retry', async () => {
    const store = useWallpaperStore()
    await start()
    api.emitTo.mockRejectedValueOnce(new Error('lost window'))
    await expect(store.togglePlayback('pause')).rejects.toThrow('lost window')
    expect(store.paused).toBe(false)
    expect(api.emitTo).toHaveBeenLastCalledWith(label, AUTO_PAUSE, defaults)
    await store.togglePlayback('pause')
    expect(store.paused).toBe(true)
  })
})

describe('pause exceptions', () => {
  it('persists executable names without saving capabilities, titles or changing queues', async () => {
    const store = useWallpaperStore()
    const queues = { A: { ids: ['one', 'two'], interval: 4, enabled: false } }
    api.invoke.mockResolvedValueOnce(
      JSON.stringify({ ...store.settings, queues, supports_pause_exceptions: true })
    )
    await store.loadSettings()
    api.invoke.mockResolvedValue(true)
    await store.setPauseException('  Player.EXE ', true)
    expect(store.settings.pause_exceptions).toEqual(['Player.EXE'])
    expect(store.settings.queues).toEqual(queues)
    expect(store.settings).not.toHaveProperty('supports_pause_exceptions')
    await expect(store.setPauseException('PLAYER.exe', true)).rejects.toThrow('例外')
    api.invoke.mockResolvedValueOnce(false)
    await expect(store.setPauseException('player.exe', false)).rejects.toThrow('设置')
    expect(store.settings.pause_exceptions).toEqual(['Player.EXE'])
    await store.setPauseException('player.exe', false)
    expect(store.settings.pause_exceptions).toEqual([])
    expect(api.emitTo).not.toHaveBeenCalled()
  })

  it('keeps a legacy DLL from accepting ineffective exceptions', async () => {
    const store = useWallpaperStore()
    expect(store.supportsExceptions).toBe(false)
    await expect(store.setPauseException('app.exe', true)).rejects.toThrow('dll')
    expect(api.invoke).not.toHaveBeenCalled()
  })
})

describe('language preferences', () => {
  it('switches only after saving, keeping the same queues and players', async () => {
    const store = useWallpaperStore()
    store.settings.queues.A = { ids: ['a', 'b'], interval: 20, enabled: false }
    const settings = { ...store.settings, language: 'en' as const }
    api.invoke.mockResolvedValueOnce(false)
    await expect(store.saveSettings(settings)).rejects.toThrow('设置')
    expect(locale.value).toBe('zh-CN')
    expect(store.targetLabel).toBe('屏幕 1 · 主屏')
    api.invoke.mockResolvedValueOnce(true)
    await store.saveSettings(settings)
    expect(api.invoke).toHaveBeenLastCalledWith('set_settings', { settings })
    expect(store.targetLabel).toBe('Display 1 · Primary')
    expect(store.settings.queues.A.ids).toEqual(['a', 'b'])
    expect(api.emitTo).not.toHaveBeenCalled()
  })

  it('uses the saved language and falls back for a legacy configuration', async () => {
    const store = useWallpaperStore()
    api.invoke.mockResolvedValueOnce(JSON.stringify({ ...store.settings, language: 'en' }))
    await store.loadSettings()
    expect(locale.value).toBe('en')
    api.invoke.mockResolvedValueOnce(JSON.stringify({ ...store.settings, language: undefined }))
    await store.loadSettings()
    expect(locale.value).toBe('zh-CN')
  })
})

describe('wallpaper library', () => {
  it('passes a directory ID for deletion, not the Windows path, and refreshes', async () => {
    const store = useWallpaperStore()
    api.invoke.mockResolvedValueOnce(true).mockResolvedValueOnce('{"files":{}}')
    await store.deleteWallpaper(cell)
    expect(api.invoke).toHaveBeenCalledWith('del_folder', { id: '1700000000' })
    expect(api.invoke).toHaveBeenLastCalledWith('read_resource_dir')
  })

  it('keeps valid entries when another configuration is corrupt', async () => {
    const store = useWallpaperStore()
    api.invoke
      .mockResolvedValueOnce(
        JSON.stringify({
          files: {
            [cell.path]: { 'config.json': 'good' },
            broken: { 'config.json': 'bad' }
          }
        })
      )
      .mockResolvedValueOnce(new TextEncoder().encode(JSON.stringify(cell.config)))
      .mockResolvedValueOnce(new TextEncoder().encode('{'))
    await store.loadWallpapers()
    expect(store.wpList).toEqual([
      { ...cell, config: { ...cell.config, favorite: false, tags: [] } }
    ])
    expect(store.loadError).toContain('1')
  })

  it('blocks deletion until playback stops', async () => {
    const store = useWallpaperStore()
    await start()
    api.getByLabel.mockResolvedValue({ destroy: api.destroy })
    await expect(store.deleteWallpaper(cell)).rejects.toThrow('停止')
    expect(api.invoke).not.toHaveBeenCalled()
    await store.stopWallpaper()
    expect(api.destroy).toHaveBeenCalled()
    expect(store.currentPath).toBe('')
  })
})

describe('player acknowledgements', () => {
  it('tracks early pause events and ignores stale windows after switching or stopping', async () => {
    const store = useWallpaperStore()
    const state = { maximized: true, fullscreen: false, battery: false, sources: [] }
    const pending = store.applyWallpaper(cell)
    await vi.waitFor(() => expect(api.listen).toHaveBeenCalled())
    const reply = api.listen.mock.calls[0][0]
    store.updatePause({ displayId: 'A', reply, state })
    expect(store.pauseFor('A')).toBeUndefined()
    api.listen.mock.calls[0][1]({ payload: {} })
    await pending
    expect(store.pauseFor('A')).toEqual(state)
    api.getByLabel.mockResolvedValue({ destroy: api.destroy })
    const switched = store.applyWallpaper(other)
    await vi.waitFor(() => expect(api.listen).toHaveBeenCalledTimes(2))
    const second = api.listen.mock.calls[1][0]
    api.listen.mock.calls[1][1]({ payload: {} })
    await switched
    store.updatePause({ displayId: 'A', reply, state })
    expect(store.pauseFor('A')).toBeUndefined()
    await store.stopWallpaper()
    store.updatePause({ displayId: 'A', reply: second, state })
    expect(store.pauseFor('A')).toBeUndefined()
  })

  it('uses the chosen output and does not change the default mute setting on a one-time override', async () => {
    const store = useWallpaperStore()
    store.selectTarget('B')
    api.getByLabel.mockResolvedValue({ destroy: api.destroy })
    for (const override of [false, undefined]) {
      const pending = store.applyWallpaper(cell, override)
      await vi.waitFor(() => expect(api.emitTo).toHaveBeenCalled())
      expect(api.emitTo).toHaveBeenCalledWith(
        playerLabel('B'),
        SWITCH,
        expect.objectContaining({ displayId: 'B', mute: override ?? true })
      )
      api.listen.mock.calls[0][1]({ payload: {} })
      await pending
      api.listen.mockClear()
      api.emitTo.mockClear()
    }
    expect(cell.config.option.mute).toBe(true)
  })

  it('only selects a wallpaper after confirmation and rejects concurrent applies', async () => {
    const store = useWallpaperStore()
    const pending = store.applyWallpaper(cell)
    await expect(store.applyWallpaper(cell)).rejects.toThrow('稍后')
    await vi.waitFor(() => expect(api.create).toHaveBeenCalled())
    const { url } = api.create.mock.calls[0][1]
    const request: PlaybackRequest = JSON.parse(
      new URL(url, 'https://localhost').searchParams.get('request')!
    )
    expect(api.listen.mock.calls[0][0]).toBe(request.reply)
    expect(request.autoPause).toEqual(defaults)
    expect(request.displayId).toBe('A')
    expect(api.create.mock.calls[0][0]).toBe(label)
    expect(api.create.mock.calls[0][1].fullscreen).toBe(false)
    expect(store.currentPath).toBe('')
    api.listen.mock.calls[0][1]({ payload: {} })
    await pending
    expect(store.currentPath).toBe(cell.path)
    expect(api.unlisten).toHaveBeenCalledOnce()
  })

  it.each([true, false])('handles a failed request with existing player = %s', async (existing) => {
    const store = useWallpaperStore()
    if (existing) await start()
    const previous = existing ? cell.path : ''
    api.getByLabel.mockResolvedValue(existing ? { destroy: api.destroy } : null)
    const pending = store.applyWallpaper(cell)
    await vi.waitFor(() => expect(existing ? api.emitTo : api.create).toHaveBeenCalled())
    if (existing) expect(api.emitTo).toHaveBeenCalledWith(label, SWITCH, expect.any(Object))
    const payload: PlaybackResult = { error: 'failed' }
    api.listen.mock.calls[0][1]({ payload })
    await expect(pending).rejects.toThrow('failed')
    expect(api.destroy).toHaveBeenCalledTimes(existing ? 0 : 1)
    expect(store.currentPath).toBe(previous)
    expect(store.applying).toBe(false)
  })

  it('sends a fullscreen change to the current player and keeps it on the next switch', async () => {
    const store = useWallpaperStore()
    await start()
    api.invoke.mockResolvedValue(true)
    await store.saveSettings({ ...store.settings, pause_fullscreen: false })
    const policy = { ...defaults, fullscreen: false }
    expect(api.emitTo).toHaveBeenCalledWith(label, AUTO_PAUSE, policy)
    api.getByLabel.mockResolvedValue({ destroy: api.destroy })
    const pending = store.applyWallpaper(cell)
    await vi.waitFor(() =>
      expect(api.emitTo).toHaveBeenCalledWith(
        label,
        SWITCH,
        expect.objectContaining({ autoPause: policy })
      )
    )
    api.listen.mock.calls[0][1]({ payload: {} })
    await pending
  })

  it('stores both rules without contacting an inactive player', async () => {
    const store = useWallpaperStore()
    api.invoke.mockResolvedValue(true)
    const settings = { ...store.settings, pause_fullscreen: false, auto_pause: false }
    await store.saveSettings(settings)
    expect(api.invoke).toHaveBeenCalledWith('set_settings', { settings })
    expect(api.emitTo).not.toHaveBeenCalled()
  })

  it('restores both pause rules on a write failure', async () => {
    const store = useWallpaperStore()
    await start()
    api.invoke.mockResolvedValue(false)
    await expect(store.saveSettings({ ...store.settings, auto_pause: false })).rejects.toThrow(
      '设置'
    )
    expect(api.emitTo).toHaveBeenNthCalledWith(1, label, AUTO_PAUSE, {
      ...defaults,
      maximized: false,
      fullscreen: true
    })
    expect(api.emitTo).toHaveBeenNthCalledWith(2, label, AUTO_PAUSE, {
      ...defaults,
      maximized: true,
      fullscreen: true
    })
    expect(store.settings.auto_pause).toBe(true)
  })
})

describe('multi-display playback', () => {
  const playlist = { ids: ['1700000000', '17000000009'], enabled: true, interval: 1 }

  async function loadLibrary(store: ReturnType<typeof useWallpaperStore>) {
    api.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'read_resource_dir')
        return JSON.stringify({
          files: {
            [cell.path]: { 'config.json': 'a' },
            [other.path]: { 'config.json': 'b' }
          }
        })
      if (cmd === 'get_file')
        return new TextEncoder().encode(JSON.stringify({ ...cell.config, option: { mute: false } }))
          .buffer
      if (cmd === 'set_settings') return true
      if (cmd === 'list_displays') return monitors
      throw new Error('invalid settings file')
    })
    await store.loadWallpapers()
    expect(store.wpList).toHaveLength(2)
  }

  function simulatePlayers() {
    const opened = new Set<string>()
    const replies = new Map<string, (event: { payload: PlaybackResult }) => void>()
    const requests: PlaybackRequest[] = []
    const fail = new Set<string>()
    api.listen.mockImplementation(async (event, callback) => {
      replies.set(event, callback)
      return () => replies.delete(event)
    })
    function accept(request: PlaybackRequest) {
      requests.push(request)
      const invalid = fail.has(request.displayId)
      replies.get(request.reply)!({ payload: invalid ? { error: 'unavailable' } : {} })
    }
    api.create.mockImplementation((label, { url }) => {
      opened.add(label)
      accept(JSON.parse(new URL(url, 'https://localhost').searchParams.get('request')!))
    })
    api.getByLabel.mockImplementation(async (label) =>
      opened.has(label)
        ? {
            destroy: async () => {
              opened.delete(label)
            }
          }
        : null
    )
    api.destroy.mockImplementation(async () => {})
    api.emitTo.mockImplementation(async (label, event, data) => {
      if (event === SWITCH) {
        expect(playerLabel(data.displayId)).toBe(label)
        accept(data)
      }
      if (event === REPOSITION) replies.get(data.reply)!({ payload: {} })
    })
    return { opened, requests, fail, store: useWallpaperStore() }
  }

  it('blocks writes until a successful settings retry and starts the recovered queue', async () => {
    setActivePinia(createPinia())
    const { store, requests } = simulatePlayers()
    await loadLibrary(store)
    await store.refreshDisplays()
    await expect(store.saveSettings({ ...store.settings, fps_limit: 24 })).rejects.toThrow('设置')
    await expect(store.loadSettings()).rejects.toThrow('invalid settings file')
    await expect(store.saveSettings({ ...store.settings, fps_limit: 24 })).rejects.toThrow('设置')
    await expect(store.saveQueue(playlist)).rejects.toThrow('设置')
    expect(api.invoke.mock.calls.map(([cmd]) => cmd)).not.toContain('set_settings')
    expect(requests).toHaveLength(0)
    api.invoke.mockResolvedValueOnce(JSON.stringify(store.settings))
    await store.loadSettings()
    await store.saveQueue(playlist)
    expect(requests).toHaveLength(1)
    expect(store.queueNextAt).toBeGreaterThan(Date.now())
    await store.saveQueue({ ...playlist, enabled: false })
  })

  it('enters mirror mode even if independent players already have the same video', async () => {
    const { store, requests } = simulatePlayers()
    await loadLibrary(store)
    await store.applyWallpaper(store.wpList[1])
    store.selectTarget('B')
    await store.applyWallpaper(store.wpList[1])
    store.selectTarget('all')
    await store.saveQueue(playlist)
    expect(requests.filter((r) => r.displayId === 'B').at(-1)).toMatchObject({
      id: playlist.ids[1],
      mute: true
    })
    expect(requests.filter((r) => r.displayId === 'A').at(-1)?.mute).toBe(false)
    api.invoke.mockResolvedValueOnce([...monitors, { ...monitors[1], id: 'C', x: 1920 }])
    await store.refreshDisplays()
    expect(requests.at(-1)).toMatchObject({ displayId: 'C', id: playlist.ids[1], mute: true })
    await store.saveQueue({ ...playlist, enabled: false })
    const count = requests.length
    await store.saveQueue(playlist)
    expect(requests).toHaveLength(count)
    await store.saveQueue({ ...playlist, enabled: false })
  })

  it('switches independently, updates both policies and protects the other screen from deletion', async () => {
    const { store, opened, requests } = simulatePlayers()
    await store.applyWallpaper(cell)
    store.selectTarget('B')
    expect(store.currentPath).toBe('')
    await store.applyWallpaper(other)
    expect(requests.map((r) => r.displayId)).toEqual(['A', 'B'])
    expect(opened.size).toBe(2)
    expect(store.playingOn(cell)).toBe('屏幕 1')
    await expect(store.deleteWallpaper(cell)).rejects.toThrow('停止')
    api.invoke.mockResolvedValue(true)
    await store.saveSettings({ ...store.settings, pause_battery: true, fps_limit: 24 })
    for (const id of ['A', 'B']) {
      expect(api.emitTo).toHaveBeenCalledWith(playerLabel(id), AUTO_PAUSE, {
        ...defaults,
        battery: true,
        fps: 24
      })
    }
    await store.stopWallpaper()
    expect(opened).toEqual(new Set([label]))
    store.selectTarget('A')
    expect(store.currentPath).toBe(cell.path)
  })

  it('mutes secondary copies, recovers after a partial group failure and retires players on span', async () => {
    const { store, opened, requests, fail } = simulatePlayers()
    store.selectTarget('all')
    await store.applyWallpaper({ ...cell, config: { ...cell.config, option: { mute: false } } })
    expect(requests.map((request) => request.mute)).toEqual([false, true])
    fail.add('B')
    await expect(store.applyWallpaper(other)).rejects.toThrow('unavailable')
    expect(store.currentPath).toBe(cell.path)
    expect(requests.at(-1)?.id).toBe('1700000000')
    fail.clear()
    store.selectTarget('span')
    await store.applyWallpaper(other)
    expect(opened).toEqual(new Set([playerLabel('span')]))
    store.selectTarget('A')
    await store.applyWallpaper(cell)
    expect(opened).toEqual(new Set([label]))
  })

  it.each(['B', 'all', 'span'])(
    'refits %s after a long gap, rechecks once and keeps the same player',
    async (id) => {
      vi.useFakeTimers()
      const { store, requests } = simulatePlayers()
      api.invoke.mockResolvedValue(monitors)
      store.selectTarget(id)
      await store.applyWallpaper(cell)
      const players = id === 'all' ? 2 : 1
      const moves = () => api.emitTo.mock.calls.filter(([, event]) => event === REPOSITION)
      await store.refreshDisplays()
      expect(moves()).toHaveLength(0)
      vi.setSystemTime(Date.now() + 31_000)
      await store.refreshDisplays()
      expect(moves()).toHaveLength(players)
      await vi.advanceTimersByTimeAsync(4999)
      expect(moves()).toHaveLength(players)
      await vi.advanceTimersByTimeAsync(1)
      await store.refreshDisplays()
      expect(moves()).toHaveLength(2 * players)
      expect(requests).toHaveLength(players)
    }
  )

  it('coalesces rapid native events even if a short sleep leaves the same geometry', async () => {
    vi.useFakeTimers()
    const { store, requests } = simulatePlayers()
    await store.applyWallpaper(cell)
    api.invoke.mockResolvedValue(monitors)
    store.displayChanged()
    store.displayChanged()
    await vi.advanceTimersByTimeAsync(250)
    expect(api.emitTo).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.emitTo).toHaveBeenCalledTimes(2)
    expect(requests).toHaveLength(1)
    store.displayChanged()
    store.$dispose()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(api.emitTo).toHaveBeenCalledTimes(2)
  })

  it('restores the manual assignment and mute override only on the same device', async () => {
    const { store, opened, requests } = simulatePlayers()
    store.selectTarget('B')
    await store.applyWallpaper(other, false)
    api.invoke.mockResolvedValueOnce([monitors[0], { ...monitors[1], id: 'C' }])
    await store.refreshDisplays()
    expect(opened.size).toBe(0)
    expect(store.activeFor('C')).toBeUndefined()
    api.invoke.mockResolvedValueOnce(monitors)
    await store.refreshDisplays()
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ displayId: 'B', id: '17000000009', mute: false })
    expect(store.targetId).toBe('A')
    store.selectTarget('B')
    await store.stopWallpaper()
    api.invoke.mockResolvedValueOnce([monitors[0]]).mockResolvedValueOnce(monitors)
    await store.refreshDisplays()
    await store.refreshDisplays()
    expect(requests).toHaveLength(2)
  })

  it.each(['all', 'span', 'delete', 'stop'])(
    'does not revive dormant assignments after %s',
    async (action) => {
      const { store, requests } = simulatePlayers()
      store.selectTarget('B')
      await store.applyWallpaper(other)
      api.invoke.mockResolvedValueOnce([monitors[0]])
      await store.refreshDisplays()
      if (action === 'delete') {
        api.invoke.mockResolvedValueOnce(true).mockResolvedValueOnce('{"files":{}}')
        await store.deleteWallpaper(other)
      } else if (action === 'stop') {
        store.selectTarget('all')
        expect(store.canStop).toBe(true)
        await store.stopWallpaper()
      } else {
        store.selectTarget(action)
        await store.applyWallpaper(cell)
      }
      api.invoke.mockResolvedValueOnce(monitors)
      await store.refreshDisplays()
      expect(requests.filter((r) => r.id === '17000000009')).toHaveLength(1)
      expect(store.activeFor('B')?.path).toBe(action === 'all' ? cell.path : undefined)
    }
  )

  it('does not lose assignments on a transient empty scan or one failed restore', async () => {
    const { store, opened, requests, fail } = simulatePlayers()
    store.selectTarget('B')
    await store.applyWallpaper(cell)
    api.invoke.mockResolvedValueOnce([])
    await store.refreshDisplays()
    expect(store.displayError).not.toBe('')
    expect(opened.size).toBe(1)
    api.invoke.mockResolvedValueOnce([monitors[0]]).mockResolvedValue(monitors)
    await store.refreshDisplays()
    fail.add('B')
    await store.refreshDisplays()
    expect(store.displayError).not.toBe('')
    fail.clear()
    await store.refreshDisplays()
    expect(store.displayError).toBe('')
    expect(requests).toHaveLength(3)
    expect(store.activeFor('B')?.path).toBe(cell.path)
  })

  it('recreates a missing native window without restarting other players', async () => {
    const { store, opened, requests } = simulatePlayers()
    store.selectTarget('all')
    await store.applyWallpaper(cell)
    opened.delete(playerLabel('B'))
    api.invoke.mockResolvedValueOnce([monitors[0], { ...monitors[1], width: 1500 }])
    await store.refreshDisplays()
    expect(requests.map((r) => r.displayId)).toEqual(['A', 'B', 'B'])
    expect(opened.size).toBe(2)
  })

  it('transfers mirror audio only after the former primary is muted, without reloading', async () => {
    const { store, requests } = simulatePlayers()
    store.selectTarget('all')
    await store.applyWallpaper(cell, false)
    const reversed = monitors.map((d) => ({ ...d, primary: !d.primary })).reverse()
    api.invoke.mockResolvedValue(reversed)
    api.emitTo.mockRejectedValueOnce(new Error('still audible'))
    await store.refreshDisplays()
    expect(store.displayError).toContain('audible')
    expect(api.emitTo).toHaveBeenCalledTimes(1)
    expect(store.activeFor('B')?.config.option.mute).toBe(true)
    api.emitTo.mockClear()
    await store.refreshDisplays()
    expect(api.emitTo.mock.calls.map(([, , data]) => [data.displayId, data.mute])).toEqual([
      ['A', true],
      ['B', false]
    ])
    expect(store.activeFor('B')?.config.option.mute).toBe(false)
    expect(requests).toHaveLength(2)
    expect(store.displayError).toBe('')
  })

  it('preserves a running queue deadline and the current item during a same-layout refit', async () => {
    vi.useFakeTimers()
    const { store, requests } = simulatePlayers()
    await loadLibrary(store)
    await store.saveQueue(playlist)
    const deadline = store.queueNextAt
    store.displayChanged()
    await vi.advanceTimersByTimeAsync(6000)
    expect(store.queueNextAt).toBe(deadline)
    expect(requests).toHaveLength(1)
    await store.saveQueue({ ...playlist, enabled: false })
  })

  it('repositions connected players, drops disconnected screens and restores mirrored outputs', async () => {
    const { store, opened } = simulatePlayers()
    store.selectTarget('all')
    await store.applyWallpaper(cell)
    store.selectTarget('B')
    api.invoke.mockResolvedValueOnce([monitors[0]])
    await store.refreshDisplays()
    expect(store.targetId).toBe('A')
    expect(opened).toEqual(new Set([label]))
    expect(api.emitTo).toHaveBeenCalledWith(
      label,
      REPOSITION,
      expect.objectContaining({ displayId: 'A' })
    )
    api.invoke.mockResolvedValueOnce(monitors)
    await store.refreshDisplays()
    expect(opened.size).toBe(2)
    expect(store.displayError).toBe('')
  })
})
