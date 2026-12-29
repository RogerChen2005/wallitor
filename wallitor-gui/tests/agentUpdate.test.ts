import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { executeAgentRequest } from '@/ts/agent'

const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  copy: vi.fn(),
  policy: vi.fn(),
  play: vi.fn()
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: async () => false }))
vi.mock('@tauri-apps/api/event', () => ({ emitTo: async () => {} }))
vi.mock('@/store/player', () => ({
  deliverPolicy: api.policy,
  reposition: async () => true,
  switchWallpaper: api.play,
  closePlayer: async () => {},
  playerLabel: (id: string) => id
}))

type Store = ReturnType<typeof useWallpaperStore>
const request = { requestId: 1, action: 'update' as const, id: '19' }

function createStore(
  restore = false,
  kind: 'Video' | 'video' | 'html' = 'video',
  htmlEntry = 'page.html'
) {
  const store = useWallpaperStore()
  api.play.mockImplementation(async (_, __, ___, ____, onRequest) => onRequest('request', false))
  api.copy.mockResolvedValue({ id: '19' })
  api.invoke.mockImplementation(async (cmd) => {
    if (cmd === 'get_settings') {
      return JSON.stringify({
        ...store.settings,
        last_playback: restore ? { B: { id: '19', mute: true } } : {}
      })
    }
    if (cmd === 'list_displays') return [{ id: 'A', primary: true }, { id: 'B' }]
    if (cmd === 'read_resource_dir')
      return JSON.stringify({ files: { 'C:\\resource\\19': { 'config.json': 'file' } } })
    if (cmd === 'get_file')
      return new TextEncoder().encode(
        JSON.stringify({
          name: 'Entry',
          info: {
            created: 1,
            description: '',
            media_type: kind,
            entry_point: kind === 'html' ? htmlEntry : 'movie.mp4'
          },
          option: { mute: true }
        })
      )
    if (cmd === 'set_settings') return true
    if (cmd === 'agent_execute') return api.copy()
    throw Error('Unexpected command ' + cmd)
  })
  return store
}

async function load(store: Store) {
  await store.refreshDisplays()
  await store.loadSettings()
  await store.loadWallpapers()
  expect(store.wpList).toHaveLength(1)
}

beforeEach(() => {
  vi.resetAllMocks()
  setActivePinia(createPinia())
  vi.stubGlobal('document', { querySelectorAll: () => [] })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Library and screen availability', () => {
  it('loads validated metadata and isolates malformed entries without reopening every config', async () => {
    const store = createStore()
    await load(store)
    const valid = store.wpList[0]!.config
    api.invoke.mockClear().mockResolvedValueOnce(
      JSON.stringify({
        files: { good: {}, badFolder: {}, badProperty: {} },
        configs: {
          good: valid,
          badFolder: { ...valid, folder: 1 },
          badProperty: { ...valid, properties: { pace: null } }
        },
        unreadable: 2
      })
    )
    expect(await store.loadWallpapers()).toBe(true)
    expect(store.wpList.map((item) => item.path)).toEqual(['good'])
    expect(store.loadError).toContain('4')
    expect(api.invoke).toHaveBeenCalledExactlyOnceWith('read_resource_dir')
  })

  it('preserves a committed favorite across either ordering of an overlapping scan', async () => {
    const store = createStore()
    await load(store)
    let finish!: (value: unknown) => void
    api.invoke.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    const saved = store.toggleFavorite(store.wpList[0]!)
    await store.loadWallpapers()
    finish(true)
    await saved
    expect(store.wpList[0]!.config.favorite).toBe(true)
    const item = store.wpList[0]!
    const snapshot = JSON.stringify({
      files: { [item.path]: {} },
      configs: { [item.path]: item.config }
    })
    api.invoke
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve
        })
      )
      .mockResolvedValueOnce(true)
    const reading = store.loadWallpapers()
    await store.toggleFavorite(item)
    finish(snapshot)
    await reading
    expect(store.wpList[0]!.config.favorite).toBe(false)
  })

  it('warns after a committed update on failed rescan and refuses to apply cached data', async () => {
    const store = createStore()
    await load(store)
    api.invoke.mockResolvedValueOnce({ id: '19' }).mockRejectedValueOnce('wallitor:readLibrary')
    await expect(executeAgentRequest(store, request)).resolves.toMatchObject({
      id: '19',
      warning: expect.stringContaining(t('readLibrary'))
    })
    expect(store.wpList).toHaveLength(1)
    api.invoke.mockRejectedValueOnce('wallitor:readLibrary')
    await expect(
      executeAgentRequest(store, { ...request, action: 'apply', display: 'A' })
    ).rejects.toThrow(t('readLibrary'))
    expect(api.play).not.toHaveBeenCalled()
    await store.loadWallpapers()
    expect(store.loadError).toBe('')
  })

  it('keeps library operations usable at cold start with zero displays and restores on reconnect', async () => {
    const store = createStore(true)
    api.invoke.mockResolvedValueOnce([])
    await load(store)
    expect(store.settingsReady).toBe(true)
    expect(store.targets).toEqual([])
    expect(store.displayError).toBe(t('noDisplays'))
    expect(store.settings.last_playback.B?.id).toBe('19')
    await expect(store.applyWallpaper(store.wpList[0]!)).rejects.toThrow(t('displayUnavailable'))
    api.invoke.mockResolvedValueOnce([])
    await expect(executeAgentRequest(store, { requestId: 3, action: 'displays' })).rejects.toThrow(
      t('noDisplays')
    )
    await expect(executeAgentRequest(store, request)).resolves.toEqual({ id: '19' })
    expect(api.play).not.toHaveBeenCalled()
    await store.refreshDisplays()
    expect(store.targetId).toBe('A')
    expect(store.activeFor('B')?.config.name).toBe('Entry')
  })

  it('does not return stale targets on transient enumeration errors and suspends after retry', async () => {
    vi.useFakeTimers()
    const store = createStore(true)
    await load(store)
    api.invoke
      .mockRejectedValueOnce('wallitor:layoutFailed')
      .mockRejectedValueOnce('wallitor:layoutFailed')
    await expect(executeAgentRequest(store, { requestId: 2, action: 'displays' })).rejects.toThrow(
      t('layoutFailed')
    )
    expect(store.displays).toEqual([])
    expect(api.policy).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(250)
    expect(api.policy).toHaveBeenLastCalledWith(
      'B',
      expect.objectContaining({ manual: true, muteAll: true })
    )
    expect(store.paused).toBe(false)
    expect(store.muted).toBe(false)
    await store.refreshDisplays()
    expect(api.policy).toHaveBeenLastCalledWith('B', expect.not.objectContaining({ manual: true }))
    expect(store.displays).toHaveLength(2)
    expect(store.displayError).toBe('')
  })

  it('mutes immediately on a confirmed empty topology and preserves manual pause across recovery', async () => {
    const store = createStore(true)
    await load(store)
    await store.togglePlayback('pause')
    api.invoke.mockResolvedValueOnce([])
    await store.refreshDisplays()
    expect(api.policy).toHaveBeenLastCalledWith(
      'B',
      expect.objectContaining({ manual: true, muteAll: true })
    )
    await store.refreshDisplays()
    expect(api.policy.mock.calls.at(-1)?.[1]).toMatchObject({ manual: true })
    expect(api.policy.mock.calls.at(-1)?.[1]).not.toHaveProperty('muteAll')
    expect(store.settings.last_playback.B?.id).toBe('19')
  })

  it('retries explicitly re-entered shortcut values after startup conflicts', async () => {
    const store = createStore()
    const shortcuts = { pause: 'Ctrl+KeyP' }
    api.invoke
      .mockResolvedValueOnce(JSON.stringify({ ...store.settings, shortcuts }))
      .mockRejectedValueOnce('wallitor:shortcutConflict')
    await store.loadSettings()
    expect(store.shortcutError).toBe(true)
    api.invoke.mockClear().mockResolvedValueOnce(undefined)
    await store.saveSettings({ ...store.settings, shortcuts })
    expect(api.invoke).toHaveBeenCalledWith('bind_shortcuts', { shortcuts })
    expect(store.shortcutError).toBe(false)
  })
})

describe('Agent media replacement and playback share one store lock', () => {
  it('checks a restored video on the second display before allowing a cold-start update', async () => {
    vi.useFakeTimers()
    const store = createStore(true, 'Video')
    const response = executeAgentRequest(store, request)
    const rejected = expect(response).rejects.toThrow(t('stopFirst'))
    await load(store)
    await vi.advanceTimersByTimeAsync(110)
    await rejected
    expect(store.targetId).toBe('A')
    expect(store.activeFor('B')).toBeDefined()
    expect(api.copy).not.toHaveBeenCalled()
    expect(store.busy).toBe(false)
  })

  it('rejects an in-flight switch and a paused video, then accepts after stopping', async () => {
    const store = createStore()
    await load(store)
    let complete!: () => void
    api.play.mockImplementationOnce(async (_, __, ___, ____, onRequest) => {
      onRequest('request', false)
      await new Promise<void>((resolve) => {
        complete = resolve
      })
    })
    const playing = store.applyWallpaper(store.wpList[0]!)
    await expect(executeAgentRequest(store, request)).rejects.toThrow(t('busy'))
    complete()
    await playing
    await store.togglePlayback('pause')
    await expect(executeAgentRequest(store, request)).rejects.toThrow(t('stopFirst'))
    expect(api.copy).not.toHaveBeenCalled()
    await store.stopWallpaper()
    await expect(executeAgentRequest(store, request)).resolves.toEqual({ id: '19' })
    expect(api.copy).toHaveBeenCalledOnce()
  })

  it('blocks playback, rotation and refits during a copy and unlocks after an error', async () => {
    const store = createStore()
    await load(store)
    let fail!: (e: Error) => void
    api.copy.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject
      })
    )
    const replacement = executeAgentRequest(store, request)
    await vi.waitFor(() => expect(store.busy).toBe(true))
    await expect(store.applyWallpaper(store.wpList[0]!)).rejects.toThrow(t('busy'))
    await expect(store.advanceQueue()).rejects.toThrow(t('busy'))
    api.invoke.mockClear()
    await store.refreshDisplays()
    expect(api.invoke).not.toHaveBeenCalled()
    expect(api.play).not.toHaveBeenCalled()
    fail(Error('Disk full'))
    await expect(replacement).rejects.toThrow('Disk full')
    expect(store.busy).toBe(false)
    await store.applyWallpaper(store.wpList[0]!)
    expect(api.play).toHaveBeenCalledOnce()
  })

  it.each(['project-M2/index.html', 'page.html'])(
    'permits revising in-memory %s without a playback change',
    async (entry) => {
      const store = createStore(true, 'html', entry)
      await load(store)
      expect(store.activeFor('B')).toBeDefined()
      await expect(executeAgentRequest(store, request)).resolves.toEqual({ id: '19' })
      expect(api.copy).toHaveBeenCalledOnce()
      expect(api.play).toHaveBeenCalledOnce()
      expect(store.busy).toBe(false)
    }
  )
})
