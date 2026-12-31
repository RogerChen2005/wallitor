import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useWallpaperStore } from '@/store'
import { useLibraryView } from '@/store/libraryView'
import { noFolder } from '@/ts/library'
import { locale } from '@/i18n'
import {
  AUTO_PAUSE,
  OPTIONS,
  PING,
  REPOSITION,
  SWITCH,
  type PlaybackRequest,
  type PlaybackResult
} from '@/ts/playback'
import type { Cell } from '@/ts/types'
import { playerLabel } from '@/store/player'
import { trayState } from '@/ts/tray'
import { diagnosticReport, recordDiagnostic } from '@/ts/diagnostics'

const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  emitTo: vi.fn(),
  listen: vi.fn(),
  unlisten: vi.fn(),
  getByLabel: vi.fn(),
  destroy: vi.fn(),
  create: vi.fn(),
  once: vi.fn()
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: api.listen, emitTo: api.emitTo }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class {
    static getByLabel = api.getByLabel
    constructor(label: string, options: { url: string }) {
      api.create(label, options)
    }
    once = api.once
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

it('keeps host diagnostics with the acknowledged player and strips external metadata', async () => {
  const store = useWallpaperStore()
  const pending = store.applyWallpaper(cell)
  await vi.waitFor(() => expect(api.create).toHaveBeenCalled())
  const { reply, backend } = JSON.parse(
    new URL(api.create.mock.calls[0][1].url, 'https://example.test').searchParams.get('request')!
  )
  expect(backend).toBe('auto')
  const status = {
    backend: 'workerw' as const,
    attached: true,
    possibleOcclusion: true,
    title: 'do not export'
  }
  store.updateHost({ displayId: 'A', reply, status })
  api.listen.mock.calls[0][1]({ payload: {} })
  await pending
  store.updateHost({ displayId: 'A', reply: 'stale', status: { ...status, attached: false } })
  expect(store.hostFor('A')?.attached).toBe(true)
  const report = diagnosticReport(store)
  expect(JSON.stringify(report)).not.toContain(status.title)
  expect(report.displays[0]!.host?.possibleOcclusion).toBe(true)
})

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
  api.invoke.mockImplementation(async (cmd) => cmd === 'set_settings')
})

afterEach(() => vi.useRealTimers())

describe('library preferences', () => {
  it.each([undefined, 'unknown'])('defaults legacy preference values (%s)', async (value) => {
    const store = useWallpaperStore()
    api.invoke.mockResolvedValueOnce(
      JSON.stringify({ ...store.settings, library_layout: value, library_sort: value })
    )
    await store.loadSettings()
    expect(store.settings).toMatchObject({ library_layout: 'comfortable', library_sort: 'newest' })
  })

  it('uses the default font for legacy settings and keeps the previous font on failed writes', async () => {
    const store = useWallpaperStore()
    api.invoke.mockResolvedValueOnce(JSON.stringify({ ...store.settings, ui_font: undefined }))
    await store.loadSettings()
    expect(store.settings.ui_font).toBe('')
    await store.saveSettings({ ...store.settings, ui_font: '思源黑体 SC' })
    expect(api.invoke).toHaveBeenLastCalledWith('set_settings', {
      settings: expect.objectContaining({ ui_font: '思源黑体 SC' })
    })
    api.invoke.mockResolvedValueOnce(false)
    await expect(store.saveSettings({ ...store.settings, ui_font: '' })).rejects.toThrow()
    expect(store.settings.ui_font).toBe('思源黑体 SC')
    await store.saveSettings({ ...store.settings, ui_font: '' })
    expect(store.settings.ui_font).toBe('')
  })

  it('commits layout and sort together only after a successful settings write', async () => {
    const store = useWallpaperStore()
    const preferences = { library_layout: 'list', library_sort: 'name' } as const
    api.invoke.mockResolvedValueOnce(false)
    await expect(store.saveSettings({ ...store.settings, ...preferences })).rejects.toThrow()
    expect(store.settings).toMatchObject({ library_layout: 'comfortable', library_sort: 'newest' })
    await store.saveSettings({ ...store.settings, ...preferences })
    expect(api.invoke).toHaveBeenLastCalledWith('set_settings', {
      settings: expect.objectContaining(preferences)
    })
    expect(store.settings).toMatchObject(preferences)
  })

  it('combines sidebar filters, resets them together and sorts without reordering the library', () => {
    const store = useWallpaperStore()
    const library = useLibraryView()
    store.wpList = [
      { ...cell, config: { ...cell.config, name: 'View 10', folder: 'Sky' } },
      { ...other, config: { ...other.config, name: 'View 2', folder: 'Sky', favorite: true } },
      { ...cell, path: 'unfiled', config: { ...cell.config, name: 'Mountain', favorite: true } }
    ]
    library.query = 'view'
    library.filters = { type: 'video', folder: 'Sky', favorites: true, tag: '' }
    library.sort = 'name'
    expect(library.folders).toEqual(['Sky'])
    expect(library.items.map((item) => item.path)).toEqual([other.path])
    library.resetFilters()
    expect(library.filtered).toBe(false)
    expect(library.items.map((item) => item.path)).toEqual(['unfiled', other.path, cell.path])
    expect(store.wpList.map((item) => item.path)).toEqual([cell.path, other.path, 'unfiled'])
  })

  it('keeps temporary sorting until the saved default sort changes', async () => {
    const store = useWallpaperStore()
    const library = useLibraryView()
    expect(library.sort).toBe('newest')
    library.sort = 'oldest'
    expect(store.settings.library_sort).toBe('newest')
    expect(api.invoke).not.toHaveBeenCalled()
    await store.saveSettings({ ...store.settings, library_layout: 'compact' })
    expect(library.sort).toBe('oldest')
    await store.saveSettings({ ...store.settings, library_sort: 'name' })
    expect(library.sort).toBe('name')
  })
})

describe('library pages', () => {
  beforeEach(() => {
    useWallpaperStore().wpList = [
      { ...cell, config: { ...cell.config, name: 'Clouds', folder: 'Sky', tags: ['Blue'] } },
      {
        ...other,
        config: { ...other.config, name: 'Stars', folder: 'Sky', tags: ['Night'], favorite: true }
      },
      {
        ...cell,
        path: 'loose',
        config: { ...cell.config, name: 'Forest', tags: ['Green'], favorite: true }
      }
    ]
  })

  it('keeps searches, filters and temporary sorting independent across pages', () => {
    const library = useLibraryView()
    const favorites = useLibraryView({ favorites: true })
    const folder = useLibraryView({ folder: 'Sky' })
    library.query = 'Clouds'
    favorites.filters.tag = 'Green'
    folder.sort = 'name'
    expect(library.items.map((item) => item.path)).toEqual([cell.path])
    expect(favorites.items.map((item) => item.path)).toEqual(['loose'])
    expect(folder.items.map((item) => item.path)).toEqual([cell.path, other.path])
    expect(folder.filtered).toBe(false)
    expect(favorites.sort).toBe('newest')
    expect(library.sort).toBe('newest')
    expect(favorites.tags).toEqual(['Green', 'Night'])
    expect(folder.tags).toEqual(['Blue', 'Night'])
  })

  it('keeps click order and appends filtered matches in display order', () => {
    const library = useLibraryView()
    library.selection.add(cell.path)
    library.filters.favorites = true
    library.sort = 'name'
    library.selectMatches()
    expect(library.picked.map((item) => item.config.name)).toEqual(['Clouds', 'Forest', 'Stars'])

    library.resetFilters()
    library.selection.delete(cell.path)
    library.selection.add(cell.path)
    expect(library.picked.map((item) => item.config.name)).toEqual(['Forest', 'Stars', 'Clouds'])
  })

  it('resolves picks against the refreshed collection and drops missing entries', async () => {
    const store = useWallpaperStore()
    const library = useLibraryView()
    library.selection.add('loose')
    library.selection.add(other.path)
    library.selection.add(cell.path)
    store.wpList = [cell, { ...cell, path: 'loose' }]
    await nextTick()
    expect(library.picked.map((item) => item.path)).toEqual(['loose', cell.path])
    expect(library.picked[0]).toBe(store.wpList[1])
    expect(library.selection.has(other.path)).toBe(false)
  })

  it('clears filters without leaving favorites, a folder or the unfiled collection', () => {
    for (const [scope, paths] of [
      [{ favorites: true }, [other.path, 'loose']],
      [{ folder: 'Sky' }, [cell.path, other.path]],
      [{ folder: noFolder }, ['loose']]
    ] as const) {
      const page = useLibraryView(scope)
      page.query = 'missing'
      page.filters.type = 'html'
      expect(page.items).toEqual([])
      page.resetFilters()
      expect(page.filtered).toBe(false)
      expect(page.items.map((item) => item.path)).toEqual(paths)
    }
  })

  it('updates mounted pages and tags after moving or unfavoriting a wallpaper', async () => {
    const store = useWallpaperStore()
    const sky = useLibraryView({ folder: 'Sky' })
    const unfiled = useLibraryView({ folder: noFolder })
    const favorites = useLibraryView({ favorites: true })
    expect(sky.items).toHaveLength(2)
    expect(unfiled.items).toHaveLength(1)
    expect(favorites.items).toHaveLength(2)
    const stars = store.wpList[1]!
    await store.moveWallpapers([stars], '')
    expect(sky.items.map((item) => item.path)).toEqual([cell.path])
    expect(sky.tags).toEqual(['Blue'])
    expect(unfiled.items.map((item) => item.path)).toEqual([other.path, 'loose'])
    expect(favorites.items).toHaveLength(2)
    await store.toggleFavorite(stars)
    expect(favorites.items.map((item) => item.path)).toEqual(['loose'])
    expect(favorites.tags).toEqual(['Green'])
    expect(unfiled.items).toHaveLength(2)
  })
})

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
    api.invoke.mockClear()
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
  it('deduplicates confirmed paths, skips missing and replaced entries, and continues past individual failures', async () => {
    const store = useWallpaperStore()
    const locked = { ...cell, path: cell.path + '2' }
    const denied = { ...cell, path: cell.path + '3' }
    const missing = { ...cell, path: cell.path + '4' }
    const changed = { ...cell, path: cell.path + '5' }
    const replacement = {
      ...changed,
      config: { ...cell.config, info: { ...cell.config.info, entry_point: 'new.mp4' } }
    }
    const retained = [locked, denied, replacement]
    store.wpList = [cell, other, ...retained]
    api.invoke
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce('wallitor:deleteFile')
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(
        JSON.stringify({
          files: Object.fromEntries(retained.map((item) => [item.path, {}])),
          configs: Object.fromEntries(retained.map((item) => [item.path, item.config]))
        })
      )
    const result = await store.deleteWallpapers([
      cell,
      locked,
      missing,
      changed,
      { ...cell },
      denied,
      other
    ])
    expect(result).toEqual({
      deleted: [cell, other],
      skipped: [missing, changed],
      failed: [locked, denied]
    })
    expect(api.invoke.mock.calls).toEqual([
      ['del_folder', { id: '1700000000' }],
      ['del_folder', { id: '17000000002' }],
      ['del_folder', { id: '17000000003' }],
      ['del_folder', { id: '17000000009' }],
      ['read_resource_dir']
    ])
    expect(store.wpList.map((item) => item.path)).toEqual(retained.map((item) => item.path))
    expect(store.busy).toBe(false)
  })

  it('prevents concurrent playback, settings changes, scans and duplicate deletion until the final scan finishes', async () => {
    const store = useWallpaperStore()
    store.wpList = [cell, other]
    let finish!: (value: string) => void
    const scan = new Promise<string>((resolve) => {
      finish = resolve
    })
    api.invoke.mockResolvedValueOnce(true).mockReturnValueOnce(scan)
    const deleting = store.deleteWallpapers([cell])
    expect(store.busy).toBe(true)
    await expect(store.deleteWallpapers([other])).rejects.toThrow('稍后')
    await expect(store.deleteWallpaper(other)).rejects.toThrow('稍后')
    await expect(store.loadSettings()).rejects.toThrow('稍后')
    await expect(store.applyWallpaper(other)).rejects.toThrow('稍后')
    expect(await store.loadWallpapers()).toBe(false)
    expect(api.invoke).toHaveBeenCalledTimes(2)
    finish('{"files":{}}')
    expect((await deleting).deleted).toEqual([cell])
    expect(store.busy).toBe(false)
  })

  it('does not remove entries from an in-flight scan or a stale library', async () => {
    const store = useWallpaperStore()
    store.wpList = [cell]
    api.invoke.mockRejectedValueOnce('wallitor:readLibrary')
    const scan = store.loadWallpapers()
    await expect(store.deleteWallpapers([cell])).rejects.toThrow('稍后')
    expect(await scan).toBe(false)
    await expect(store.deleteWallpapers([cell])).rejects.toThrow('资源库')
    expect(api.invoke.mock.calls).toEqual([['read_resource_dir']])
  })

  it('keeps confirmed deletions, schedules and cover cleanup consistent even if persistence and refresh fail', async () => {
    const store = useWallpaperStore()
    const removed = { ...cell, img: 'blob:removed' }
    const retained = { ...other, img: 'blob:retained' }
    store.wpList = [removed, retained]
    store.settings.queues.B = {
      mode: 'schedule',
      enabled: true,
      interval: 1,
      ids: ['1700000000', '17000000009'],
      times: { '1700000000': '08:00', '17000000009': '10:00' }
    }
    const release = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    try {
      api.invoke
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false)
        .mockRejectedValueOnce('wallitor:readLibrary')
      const result = await store.deleteWallpapers([removed])
      expect(result.deleted).toEqual([removed])
      expect(result.failed).toEqual([])
      expect(result.warning).toContain('设置')
      expect(result.warning).toContain('资源库')
      expect(store.layoutSaveFailed).toBe(true)
      expect(store.wpList).toEqual([retained])
      expect(store.settings.queues.B).toMatchObject({
        ids: ['17000000009'],
        times: { '17000000009': '10:00' },
        enabled: false
      })
      expect(store.settings.queues.B.times).toEqual({ '17000000009': '10:00' })
      expect(release.mock.calls).toEqual([['blob:removed']])
      await store.rememberLayout()
      expect(store.layoutSaveFailed).toBe(false)
      expect(api.invoke).toHaveBeenLastCalledWith('set_settings', { settings: store.settings })
    } finally {
      release.mockRestore()
    }
  })

  it('passes a directory ID for deletion, not the Windows path, and refreshes', async () => {
    const store = useWallpaperStore()
    api.invoke.mockResolvedValueOnce(true).mockResolvedValueOnce('{"files":{}}')
    await store.deleteWallpaper(cell)
    expect(api.invoke).toHaveBeenCalledWith('del_folder', { id: '1700000000' })
    expect(api.invoke).toHaveBeenLastCalledWith('read_resource_dir')
  })

  it('renames every file in one write and keeps metadata when a refresh returns a stale snapshot', async () => {
    const store = useWallpaperStore()
    const entries = [cell, other].map((item) => ({
      ...item,
      config: { ...item.config, folder: 'Sky' }
    }))
    store.wpList = entries
    const stale = JSON.stringify({
      files: Object.fromEntries(entries.map((item) => [item.path, { 'config.json': 'config' }])),
      configs: Object.fromEntries(entries.map((item) => [item.path, item.config]))
    })
    let finish!: (resource: string) => void
    api.invoke.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        finish = resolve
      })
    )
    const loading = store.loadWallpapers()
    await store.toggleFavorite(store.wpList[0]!)
    await store.moveWallpapers([...store.wpList, store.wpList[0]!], '  Night  ')
    expect(api.invoke).toHaveBeenLastCalledWith('move_wallpapers', {
      ids: ['1700000000', '17000000009'],
      folder: 'Night'
    })
    finish(stale)
    expect(await loading).toBe(true)
    expect(store.wpList.map((item) => item.config.folder)).toEqual(['Night', 'Night'])
    expect(store.wpList[0]?.config.favorite).toBe(true)
    expect(store.busy).toBe(false)
  })

  it.each([
    ['before', 'A.mp4', 35],
    ['after', 'A.mp4', 35],
    ['before', 'replacement.mp4', 80],
    ['after', 'replacement.mp4', 80]
  ] as const)(
    'keeps the right volume when a save finishes %s a refresh of %s',
    async (order, entry, volume) => {
      const store = useWallpaperStore()
      const config = { ...cell.config, option: { mute: false, volume: 80 } }
      store.wpList = [{ ...cell, config }]
      const source = store.wpList[0]!
      const snapshot = JSON.stringify({
        files: { [cell.path]: { 'config.json': 'config' } },
        configs: { [cell.path]: { ...config, info: { ...config.info, entry_point: entry } } }
      })
      let finish!: () => void
      const pending = new Promise<void>((resolve) => {
        finish = resolve
      })
      const saveFirst = order === 'before'
      api.invoke
        .mockReturnValueOnce(saveFirst ? pending.then(() => snapshot) : snapshot)
        .mockReturnValueOnce(saveFirst ? undefined : pending)
      const loading = store.loadWallpapers()
      const saving = store.saveStyle(source, { mute: false, volume: 35 })
      await (saveFirst ? saving : loading)
      finish()
      await Promise.all([loading, saving])
      expect(source.config.option.volume).toBe(35)
      expect(store.wpList[0]?.config.info.entry_point).toBe(entry)
      expect(store.wpList[0]?.config.option.volume).toBe(volume)
    }
  )

  it('does not replay a denied pointer grant into a concurrent library scan', async () => {
    const store = useWallpaperStore()
    const config = {
      ...cell.config,
      info: { ...cell.config.info, media_type: 'html' as const, entry_point: 'index.html' },
      option: { mute: true, pointer: false }
    }
    store.wpList = [{ ...cell, config }]
    const source = store.wpList[0]!
    let finish!: (snapshot: string) => void
    const scan = new Promise<string>((resolve) => {
      finish = resolve
    })
    api.invoke.mockReturnValueOnce(scan).mockRejectedValueOnce(new Error('write failed'))
    const loading = store.loadWallpapers()
    await expect(store.saveStyle(source, { mute: true, pointer: true })).rejects.toThrow(
      'write failed'
    )
    finish(
      JSON.stringify({
        files: { [cell.path]: { 'config.json': 'config' } },
        configs: { [cell.path]: config }
      })
    )
    await loading
    expect(source.config.option.pointer).toBe(false)
    expect(store.wpList[0]?.config.option.pointer).toBe(false)
  })

  it('leaves the entire selection in place on a failed folder write', async () => {
    const store = useWallpaperStore()
    store.wpList = [cell, other].map((item) => ({
      ...item,
      config: { ...item.config, folder: 'Sky' }
    }))
    api.invoke.mockRejectedValueOnce(new Error('write failed'))
    await expect(store.moveWallpapers(store.wpList, 'Night')).rejects.toThrow('write failed')
    expect(store.wpList.map((item) => item.config.folder)).toEqual(['Sky', 'Sky'])
    expect(store.busy).toBe(false)
  })

  it('validates folder names by Unicode code point and skips empty selections', async () => {
    const store = useWallpaperStore()
    store.wpList = [{ ...cell, config: { ...cell.config } }]
    const name = '🌌'.repeat(100)
    await store.moveWallpapers([], name)
    await expect(store.moveWallpapers(store.wpList, name + 'x')).rejects.toThrow()
    await expect(store.moveWallpapers(store.wpList, 'a\u0000b')).rejects.toThrow()
    expect(api.invoke).not.toHaveBeenCalled()
    await store.moveWallpapers(store.wpList, name)
    expect(store.wpList[0]?.config.folder).toBe(name)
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
    api.invoke.mockClear()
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
    // A player can report a pause after creation but before its acknowledgement.
    await vi.waitFor(() => expect(api.create).toHaveBeenCalled())
    const reply = api.listen.mock.calls[0][0]
    store.updatePause({ displayId: 'A', reply, state })
    expect(store.pauseFor('A')).toBeUndefined()
    api.listen.mock.calls[0][1]({ payload: {} })
    await pending
    expect(store.pauseFor('A')).toEqual(state)
    api.getByLabel.mockResolvedValue({ destroy: api.destroy })
    const switched = store.applyWallpaper(other)
    await vi.waitFor(() =>
      expect(api.emitTo).toHaveBeenCalledWith(label, SWITCH, expect.any(Object))
    )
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
    const failSwitch = new Map<string, string>()
    const failClose = new Set<string>()
    const unhealthy = new Set<string>()
    api.listen.mockImplementation(async (event, callback) => {
      replies.set(event, callback)
      return () => replies.delete(event)
    })
    function accept(request: PlaybackRequest) {
      requests.push(request)
      const invalid =
        fail.has(request.displayId) || failSwitch.get(request.displayId) === request.id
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
              if (failClose.has(label)) throw new Error('close failed')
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
      if (event === PING && unhealthy.has(label))
        replies.get(data)!({ payload: { unhealthy: true } })
    })
    return { opened, requests, fail, failSwitch, failClose, unhealthy, store: useWallpaperStore() }
  }

  async function mirroredHtml(pointerOnly = false) {
    const players = simulatePlayers()
    const { store } = players
    const id = playlist.ids[0]
    const grants = pointerOnly
      ? { pointer: true }
      : { pointer: true, icon_mode: 'custom', sync_displays: true, trail: { kind: 'custom' } }
    async function scan(entry: string) {
      const config = {
        ...cell.config,
        info: { ...cell.config.info, media_type: 'html', entry_point: entry },
        option: { mute: true, ...(entry === 'old.html' && grants) }
      }
      api.invoke.mockResolvedValueOnce(
        JSON.stringify({ files: { [cell.path]: {} }, configs: { [cell.path]: config } })
      )
      await store.loadWallpapers()
    }
    await scan('old.html')
    store.selectTarget('all')
    await store.applyWallpaper(store.wpList[0])
    api.emitTo.mockClear()
    const update = () =>
      store.guardedWallpaperUpdate(id, async () => {
        await scan('new.html')
        return { id }
      })
    return { ...players, id, grants, update }
  }

  it.each([false, true])(
    'revokes the running HTML generation without restarting either display (retry %s)',
    async (retry) => {
      const { store, id, update, requests, opened } = await mirroredHtml()
      if (retry) api.emitTo.mockRejectedValueOnce(new Error('temporary delivery failure'))
      await expect(update()).resolves.toEqual({ id })
      expect(store.wpList[0].config.info.entry_point).toBe('new.html')
      expect(api.emitTo).toHaveBeenCalledTimes(retry ? 3 : 2)
      for (const display of ['A', 'B']) {
        const option = {
          mute: true,
          pointer: false,
          icon_mode: 'off',
          sync_displays: false,
          trail: { kind: 'off' }
        }
        expect(api.emitTo).toHaveBeenCalledWith(playerLabel(display), OPTIONS, {
          id,
          filename: 'old.html',
          option
        })
        expect(store.activeFor(display)?.config.option).toEqual(option)
      }
      expect(opened.size).toBe(2)
      expect(requests).toHaveLength(2)
    }
  )

  it('revokes independent pointer access on both mirrors after a source change', async () => {
    const { store, update } = await mirroredHtml(true)
    await update()
    for (const display of ['A', 'B']) {
      expect(store.activeFor(display)?.config.option.pointer).toBe(false)
      expect(api.emitTo).toHaveBeenCalledWith(
        playerLabel(display),
        OPTIONS,
        expect.objectContaining({ option: expect.objectContaining({ pointer: false }) })
      )
    }
  })

  it('stops only the mirror that cannot receive revocation and saves the remaining layout', async () => {
    const { store, opened, id, update, requests } = await mirroredHtml()
    api.emitTo.mockImplementation(async (target, event) => {
      if (target === label && event === OPTIONS) throw new Error('delivery failed')
    })
    await expect(update()).resolves.toEqual({ id, warning: expect.stringContaining('Stopped') })
    expect(opened).toEqual(new Set([playerLabel('B')]))
    expect(store.activeFor('A')).toBeUndefined()
    expect(store.activeFor('B')?.config.option.icon_mode).toBe('off')
    expect(store.settings.last_playback).toEqual({ B: { id, mute: true } })
    api.invoke.mockResolvedValueOnce(monitors)
    await store.refreshDisplays()
    expect(requests).toHaveLength(2)
  })

  it('keeps both warnings and the actual grants when revocation and close fail', async () => {
    const { store, opened, id, failClose, grants } = await mirroredHtml()
    failClose.add(label)
    api.emitTo.mockImplementation(async (target, event) => {
      if (target === label && event === OPTIONS) throw new Error('delivery failed')
    })
    const result = await store.guardedWallpaperUpdate(id, async () => ({
      id,
      warning: 'Rescan failed.'
    }))
    expect(result.id).toBe(id)
    expect(result.warning).toContain('Rescan failed.')
    expect(result.warning).toContain('Exit Wallitor')
    expect(store.activeFor('A')?.config.option).toMatchObject(grants)
    expect(store.activeFor('B')?.config.option.icon_mode).toBe('off')
    expect(opened.size).toBe(2)
  })

  it.each(['A', 'all', 'span'])(
    'restores %s on restart with mute overrides and clears it on stop',
    async (id) => {
      const { store } = simulatePlayers()
      await loadLibrary(store)
      store.selectTarget(id)
      await store.applyWallpaper(store.wpList[1], true)
      const saved = JSON.stringify(store.settings)
      expect(store.settings.last_playback).toEqual({ [id]: { id: playlist.ids[1], mute: true } })
      expect(saved).not.toContain('resource')
      store.$dispose()
      setActivePinia(createPinia())
      const next = simulatePlayers()
      api.invoke.mockResolvedValueOnce(saved)
      await next.store.loadSettings()
      await loadLibrary(next.store)
      expect(next.requests).toHaveLength(0)
      await next.store.refreshDisplays()
      expect(next.requests.map((r) => r.displayId)).toEqual(id === 'all' ? ['A', 'B'] : [id])
      expect(next.requests.every((r) => r.id === playlist.ids[1] && r.mute)).toBe(true)
      await loadLibrary(next.store)
      expect(next.requests).toHaveLength(id === 'all' ? 2 : 1)
      next.store.selectTarget(id)
      await next.store.stopWallpaper()
      expect(next.store.settings.last_playback).toEqual({})
    }
  )

  it('resumes the selected queue item and saves the next one', async () => {
    vi.useFakeTimers()
    const { store, requests } = simulatePlayers()
    const last_playback = { A: { id: playlist.ids[1], mute: false } }
    api.invoke.mockResolvedValueOnce(
      JSON.stringify({ ...store.settings, last_playback, queues: { A: playlist } })
    )
    await store.loadSettings()
    await loadLibrary(store)
    await vi.advanceTimersByTimeAsync(100)
    expect(requests.map((r) => r.id)).toEqual([playlist.ids[1]])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(store.settings.last_playback.A.id).toBe(playlist.ids[0])
    store.$dispose()
  })

  it('restores unrelated screens after a settings retry without replacing a manual choice', async () => {
    setActivePinia(createPinia())
    const { store, requests } = simulatePlayers()
    await loadLibrary(store)
    await store.refreshDisplays()
    await expect(store.loadSettings()).rejects.toThrow()
    await store.applyWallpaper(store.wpList[0], false)
    const saved = { id: playlist.ids[1], mute: true }
    api.invoke.mockResolvedValueOnce(
      JSON.stringify({
        ...store.settings,
        queues: { A: playlist },
        last_playback: { A: saved, B: saved }
      })
    )
    await store.loadSettings()
    expect(store.queue.enabled).toBe(false)
    expect(store.settings.last_playback).toEqual({
      A: { id: playlist.ids[0], mute: false },
      B: saved
    })
    expect(requests.map((r) => [r.displayId, r.id])).toEqual([
      ['A', playlist.ids[0]],
      ['B', playlist.ids[1]]
    ])
    await store.applyWallpaper(store.wpList[0], true)
    expect(store.settings.last_playback.B).toEqual(saved)
  })

  it('keeps unrelated saved assignments during library cleanup before any screen is found', async () => {
    setActivePinia(createPinia())
    const { store, requests } = simulatePlayers()
    const last_playback = {
      A: { id: playlist.ids[0], mute: false },
      B: { id: playlist.ids[1], mute: true }
    }
    api.invoke.mockResolvedValueOnce(JSON.stringify({ ...store.settings, last_playback }))
    await store.loadSettings()
    await loadLibrary(store)
    api.invoke.mockResolvedValueOnce(true)
    await store.deleteWallpaper(store.wpList[0])
    expect(store.settings.last_playback).toEqual({ B: last_playback.B })
    expect(requests).toHaveLength(0)
    await store.refreshDisplays()
    expect(requests).toMatchObject([{ displayId: 'B', id: playlist.ids[1], mute: true }])
  })

  it('saves all affected queues and disconnected layouts together and never removes a failed item', async () => {
    setActivePinia(createPinia())
    const { store } = simulatePlayers()
    const [first, second] = playlist.ids
    const saved = { id: second, mute: true }
    const third = { ...cell, path: cell.path + '3' }
    const id = '17000000003'
    const queues = {
      A: {
        ...playlist,
        ids: [first, second, id],
        mode: 'schedule',
        times: { [first]: '06:00', [second]: '12:00', [id]: '18:00' }
      },
      B: { ...playlist, ids: [id, second, 'unreadable'] }
    }
    api.invoke.mockResolvedValueOnce(
      JSON.stringify({
        ...store.settings,
        queues,
        last_playback: { A: { id: first, mute: false }, B: saved }
      })
    )
    await store.loadSettings()
    await loadLibrary(store)
    store.wpList.push(third)
    api.invoke.mockClear()
    api.invoke
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(
        JSON.stringify({ files: { [other.path]: {} }, configs: { [other.path]: other.config } })
      )
    const result = await store.deleteWallpapers([cell, other, third])
    expect(result).toEqual({ deleted: [cell, third], skipped: [], failed: [other] })
    expect(store.settings.last_playback).toEqual({ B: saved })
    expect(store.settings.queues.A).toEqual({
      ...queues.A,
      ids: [second],
      times: { [second]: '12:00' },
      enabled: false
    })
    expect(store.settings.queues.B).toEqual({ ...queues.B, ids: [second, 'unreadable'] })
    expect(api.invoke.mock.calls.map(([cmd]) => cmd)).toEqual([
      'del_folder',
      'del_folder',
      'del_folder',
      'set_settings',
      'read_resource_dir'
    ])
    expect(api.invoke.mock.calls[3][1]).toEqual({ settings: store.settings })
  })

  it.each(['B', 'all', 'span'])(
    'rechecks active players on %s before batch deletion',
    async (target) => {
      const { store } = simulatePlayers()
      await loadLibrary(store)
      store.selectTarget(target)
      await store.applyWallpaper(cell)
      store.selectTarget('A')
      api.invoke.mockClear()
      const skipped = await store.deleteWallpapers([cell, cell])
      expect(skipped).toEqual({ deleted: [], skipped: [cell], failed: [] })
      expect(api.invoke).not.toHaveBeenCalled()
      api.invoke.mockResolvedValueOnce(true)
      const result = await store.deleteWallpapers([cell, other])
      expect(result).toEqual({ deleted: [other], skipped: [cell], failed: [] })
      expect(api.invoke.mock.calls[0]).toEqual(['del_folder', { id: playlist.ids[1] }])
      expect(store.isPlaying(cell)).toBe(true)
    }
  )

  it.each(['retry', 'stop', 'opt-out', 'replace'])(
    'retains unreadable assignments until a successful scan or explicit change (%s)',
    async (action) => {
      const { store, requests } = simulatePlayers()
      const saved = { id: playlist.ids[1], mute: true }
      api.invoke.mockResolvedValueOnce(
        JSON.stringify({ ...store.settings, last_playback: { B: saved } })
      )
      await store.loadSettings()
      api.invoke
        .mockResolvedValueOnce(
          JSON.stringify({
            files: { [cell.path]: { 'config.json': 'a' }, [other.path]: { 'config.json': 'b' } }
          })
        )
        .mockResolvedValueOnce(new TextEncoder().encode(JSON.stringify(cell.config)).buffer)
        .mockRejectedValueOnce(new Error('temporary read failure'))
      await store.loadWallpapers()
      expect(store.wpList).toHaveLength(1)
      await store.applyWallpaper(store.wpList[0], false)
      expect(store.settings.last_playback.B).toEqual(saved)
      if (action === 'stop') {
        store.selectTarget('B')
        expect(store.canStop).toBe(true)
        await store.stopWallpaper()
      } else if (action === 'opt-out') {
        await store.saveSettings({ ...store.settings, restore_wallpapers: false })
        await store.saveSettings({ ...store.settings, restore_wallpapers: true })
      } else if (action === 'replace') {
        store.selectTarget('span')
        await store.applyWallpaper(store.wpList[0])
      }
      await loadLibrary(store)
      await loadLibrary(store)
      const attempts = requests.filter((r) => r.displayId === 'B')
      if (action === 'retry') {
        expect(attempts).toHaveLength(1)
        expect(attempts[0]).toMatchObject(saved)
      } else {
        expect(attempts).toHaveLength(0)
        expect(store.settings.last_playback.B).toBeUndefined()
      }
    }
  )

  it.each(['A', 'all', 'span'])(
    'uses rescanned project metadata only on the next player creation for %s',
    async (target) => {
      const { store, requests, opened } = simulatePlayers()
      const scan = async (entry: string, volume: number) => {
        const config = {
          ...cell.config,
          info: { ...cell.config.info, media_type: 'html', entry_point: entry },
          option: { mute: true, volume }
        }
        api.invoke
          .mockResolvedValueOnce(JSON.stringify({ files: { [cell.path]: { 'config.json': 'a' } } }))
          .mockResolvedValueOnce(new TextEncoder().encode(JSON.stringify(config)).buffer)
        await store.loadWallpapers()
      }
      await scan('old.html', 50)
      store.selectTarget(target)
      await store.applyWallpaper(store.wpList[0])
      const count = requests.length
      await scan('project-M2/index.html', 70)
      expect(requests).toHaveLength(count)
      const id = target === 'span' ? target : 'A'
      opened.delete(playerLabel(id))
      api.invoke.mockResolvedValueOnce([monitors[0]])
      await store.refreshDisplays()
      expect(requests.at(-1)).toMatchObject({
        displayId: id,
        filename: 'project-M2/index.html',
        option: { volume: 70 },
        mute: true
      })
    }
  )

  it('keeps disconnected targets, skips unknown IDs and clears records on opt-out', async () => {
    const { store, requests } = simulatePlayers()
    api.invoke.mockResolvedValueOnce([monitors[0]])
    await store.refreshDisplays()
    const last_playback = {
      A: { id: '../unknown', mute: true },
      B: { id: playlist.ids[0], mute: false }
    }
    api.invoke.mockResolvedValueOnce(
      JSON.stringify({ ...store.settings, last_playback, check_updates: false })
    )
    await store.loadSettings()
    await loadLibrary(store)
    expect(requests).toHaveLength(0)
    await store.refreshDisplays()
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ displayId: 'B', mute: false })
    await store.saveSettings({ ...store.settings, restore_wallpapers: false })
    expect(store.settings.last_playback).toEqual({})
    await store.applyWallpaper(store.wpList[1])
    expect(store.settings.last_playback).toEqual({})
    await store.saveSettings({ ...store.settings, restore_wallpapers: true })
    expect(store.settings.last_playback.B.id).toBe(playlist.ids[0])
    expect(store.settings.last_playback.A.id).toBe(playlist.ids[1])
    expect(store.settings.check_updates).toBe(false)
  })

  it('preserves playback when saving fails and lets the user retry', async () => {
    const { store } = simulatePlayers()
    api.invoke.mockResolvedValueOnce(false)
    await store.applyWallpaper(cell)
    expect(store.activeFor('A')?.path).toBe(cell.path)
    expect(store.layoutSaveFailed).toBe(true)
    await store.rememberLayout()
    expect(store.layoutSaveFailed).toBe(false)
    expect(store.settings.last_playback.A.id).toBe(playlist.ids[0])
  })

  it('still starts explicitly enabled queues with layout restoration disabled', async () => {
    vi.useFakeTimers()
    const { store, requests } = simulatePlayers()
    const prefs = {
      ...store.settings,
      restore_wallpapers: false,
      queues: { A: playlist },
      last_playback: { B: { id: playlist.ids[1], mute: true } }
    }
    api.invoke.mockResolvedValueOnce(JSON.stringify(prefs))
    await store.loadSettings()
    await loadLibrary(store)
    await vi.advanceTimersByTimeAsync(10)
    expect(requests.map((r) => r.displayId)).toEqual(['A'])
    expect(requests[0].id).toBe(playlist.ids[0])
    store.$dispose()
  })

  it('backs off failed media restores and lets a manual refit retry immediately', async () => {
    vi.useFakeTimers()
    const { store, requests, fail } = simulatePlayers()
    const prefs = { ...store.settings, last_playback: { B: { id: playlist.ids[1], mute: false } } }
    fail.add('B')
    api.invoke.mockResolvedValueOnce(JSON.stringify(prefs))
    await store.loadSettings()
    await loadLibrary(store)
    await store.refreshDisplays()
    await store.refreshDisplays()
    expect(requests).toHaveLength(2)
    fail.clear()
    store.displayChanged()
    await vi.advanceTimersByTimeAsync(250)
    expect(store.activeFor('B')?.path).toBe(other.path)
    expect(store.displayError).toBe('')
    store.$dispose()
  })

  it('recreates a destroyed player promptly but ignores stale events and deliberate stops', async () => {
    vi.useFakeTimers()
    const { store, opened, requests } = simulatePlayers()
    await store.applyWallpaper(cell)
    const destroyed = api.once.mock.calls.find(([event]) => event === 'tauri://destroyed')![1]
    api.invoke.mockImplementation(async (cmd) => (cmd === 'list_displays' ? monitors : true))
    opened.delete(label)
    destroyed()
    await vi.advanceTimersByTimeAsync(500)
    expect(requests).toHaveLength(2)
    destroyed()
    expect(store.activeFor('A')?.path).toBe(cell.path)
    await store.stopWallpaper()
    api.once.mock.calls
      .filter(([event]) => event === 'tauri://destroyed')
      .at(-1)![1]()
    await vi.advanceTimersByTimeAsync(6000)
    expect(requests).toHaveLength(2)
    store.$dispose()
  })

  it.each([true, false])(
    'ignores late destruction on a reused label after initial success = %s',
    async (success) => {
      const { store, opened, fail } = simulatePlayers()
      if (success) await store.applyWallpaper(cell)
      else {
        fail.add('A')
        await expect(store.applyWallpaper(cell)).rejects.toThrow('unavailable')
        fail.clear()
      }
      const oldClose = api.once.mock.calls.find(([event]) => event === 'tauri://destroyed')![1]
      opened.delete(label)
      await store.applyWallpaper(other)
      oldClose()
      expect(store.activeFor('A')?.path).toBe(other.path)
    }
  )

  it('replaces an unresponsive webview after a lightweight probe times out', async () => {
    vi.useFakeTimers()
    const { store, requests } = simulatePlayers()
    await store.applyWallpaper(cell)
    api.invoke.mockResolvedValue(monitors)
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(10_000)
      await store.refreshDisplays()
    }
    expect(api.emitTo).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10_000)
    const checking = store.refreshDisplays()
    await vi.advanceTimersByTimeAsync(5100)
    await checking
    expect(api.emitTo).toHaveBeenCalledWith(label, PING, expect.any(String))
    expect(requests).toHaveLength(2)
    expect(store.activeFor('A')?.path).toBe(cell.path)
  })

  it('recreates a responsive player reporting failed media with the saved mute override', async () => {
    vi.useFakeTimers()
    const { store, requests, unhealthy } = simulatePlayers()
    await loadLibrary(store)
    await store.applyWallpaper(store.wpList[0], true)
    await loadLibrary(store)
    unhealthy.add(label)
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(10_000)
      await store.refreshDisplays()
    }
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ id: playlist.ids[0], mute: true })
    expect(store.displayError).toBe('')
  })

  it('limits exported events and omits media paths, titles and program names', async () => {
    const { store, requests } = simulatePlayers()
    await store.applyWallpaper(cell)
    store.settings.pause_exceptions = ['Private.exe']
    store.updatePause({
      displayId: 'A',
      reply: requests[0].reply,
      state: {
        maximized: true,
        fullscreen: false,
        battery: false,
        sources: [
          {
            display: 'A',
            pid: 42,
            title: 'Private document',
            program: 'Private.exe',
            class: 'Test',
            kind: 'maximized'
          }
        ]
      }
    })
    for (let i = 0; i < 125; i++) recordDiagnostic('update', 'ok')
    const report = diagnosticReport(store)
    expect(report.events).toHaveLength(120)
    expect(report.displays[0]).toMatchObject({ paused: true, media: 'video' })
    expect(JSON.stringify(report)).not.toMatch(/Private|resource|1700000000|A\.mp4/)
  })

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

  it.each([
    ['manual', 'schedule'],
    ['battery', 'schedule'],
    ['manual', 'sequential'],
    ['battery', 'sequential'],
    ['manual', 'shuffle'],
    ['battery', 'shuffle']
  ] as const)(
    'adopts a delayed mirror after a %s pause in %s mode without skipping the current item',
    async (pause, mode) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2026, 3, 7, 9))
      const { store, requests } = simulatePlayers()
      await loadLibrary(store)
      await store.applyWallpaper(store.wpList[0], false)
      store.selectTarget('B')
      await store.applyWallpaper(store.wpList[0], false)
      store.selectTarget('all')
      if (pause === 'manual') await store.togglePlayback('pause')
      else {
        await store.saveSettings({ ...store.settings, pause_battery: true })
        api.invoke.mockResolvedValueOnce(true).mockResolvedValueOnce({ onBattery: true })
      }
      await store.saveQueue({
        ...playlist,
        mode,
        times:
          mode === 'schedule'
            ? { [playlist.ids[0]]: '00:00', [playlist.ids[1]]: '12:00' }
            : undefined
      })
      expect(requests).toHaveLength(2)
      if (pause === 'manual') await store.togglePlayback('pause')
      else api.invoke.mockResolvedValueOnce({ onBattery: false })
      await vi.advanceTimersByTimeAsync(15_000)
      expect(store.activeFor('B')?.config.option.mute).toBe(true)
      expect(store.settings.last_playback).toEqual({ all: { id: playlist.ids[0], mute: false } })
      api.invoke.mockResolvedValueOnce([...monitors, { ...monitors[1], id: 'C', x: 1920 }])
      await store.refreshDisplays()
      expect(requests.at(-1)).toMatchObject({ displayId: 'C', id: playlist.ids[0], mute: true })
      const count = requests.length
      await store.togglePlayback('pause')
      await store.togglePlayback('pause')
      if (pause === 'battery') api.invoke.mockResolvedValueOnce({ onBattery: false })
      await vi.advanceTimersByTimeAsync(0)
      expect(requests).toHaveLength(count)
      store.$dispose()
    }
  )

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

  it('keeps the real video protected after rollback fails until a confirmed switch restores it', async () => {
    vi.useFakeTimers()
    const { store, requests, failSwitch } = simulatePlayers()
    await loadLibrary(store)
    store.selectTarget('all')
    await store.applyWallpaper(store.wpList[0])
    failSwitch.set('B', playlist.ids[1])
    failSwitch.set('A', playlist.ids[0])
    await expect(store.applyWallpaper(store.wpList[1])).rejects.toThrow()
    await store.refreshDisplays()
    expect(store.displayError).not.toBe('')
    expect(store.activeFor('A')?.path).toBe(other.path)
    const update = vi.fn()
    await expect(store.guardedWallpaperUpdate(playlist.ids[1], update)).rejects.toThrow('停止')
    await expect(store.deleteWallpaper(store.wpList[1])).rejects.toThrow('停止')
    expect(update).not.toHaveBeenCalled()
    expect(api.invoke.mock.calls.map(([cmd]) => cmd)).not.toContain('del_folder')
    const count = requests.length
    failSwitch.clear()
    await store.refreshDisplays()
    expect(requests.slice(count)).toMatchObject([{ displayId: 'A', id: playlist.ids[0] }])
    expect(store.currentPath).toBe(cell.path)
    expect(store.displayError).toBe('')
    store.$dispose()
  })

  it.each(['A', 'B'])('rolls back a new span after failing to close screen %s', async (id) => {
    const { store, opened, failClose } = simulatePlayers()
    await loadLibrary(store)
    store.selectTarget('all')
    await store.applyWallpaper(store.wpList[0])
    store.selectTarget('span')
    failClose.add(playerLabel(id))
    await expect(store.applyWallpaper(store.wpList[1])).rejects.toThrow('close failed')
    expect(opened).toEqual(new Set([label, playerLabel('B')]))
    expect(store.activeFor('span')).toBeUndefined()
    expect(store.activeFor('A')?.path).toBe(cell.path)
    expect(store.activeFor('B')?.config.option.mute).toBe(true)
    expect(store.settings.last_playback).toEqual({ all: { id: playlist.ids[0], mute: false } })
  })

  it('retains the queue and deadline when closing a player fails', async () => {
    vi.useFakeTimers()
    const { store, failClose } = simulatePlayers()
    await loadLibrary(store)
    await store.saveQueue(playlist)
    const deadline = store.queueNextAt
    failClose.add(label)
    await expect(store.stopWallpaper()).rejects.toThrow('close failed')
    expect(store.queue.enabled).toBe(true)
    expect(store.queueNextAt).toBe(deadline)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(store.currentPath).toBe(other.path)
    store.$dispose()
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
