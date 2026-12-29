import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { executeAgentRequest } from '@/ts/agent'

const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  copy: vi.fn(),
  play: vi.fn()
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@tauri-apps/plugin-autostart', () => ({ isEnabled: async () => false }))
vi.mock('@tauri-apps/api/event', () => ({ emitTo: async () => {} }))
vi.mock('@/store/player', () => ({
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
