import { t, errorMessage, locale } from '@/i18n'
import { computed, onScopeDispose, ref, shallowRef, toRaw } from 'vue'
import { defineStore } from 'pinia'
import { version } from '../../package.json'
import { invoke } from '@tauri-apps/api/core'
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart'
import { wallpaperId, type PausePolicy, type Display, type PowerStatus } from '@/ts/playback'
import type { Resource, ResourceDir, wpConfig, Cell, Settings } from '@/ts/types'
import { createDesktop, isGroup } from './displays'
import { createDisplayRefresh } from './displayRefresh'
import { createRotation } from './rotation'
import { normalizeUiFont } from '@/ts/uiFont'
import { cleanTags, isValidFolderName, projectFolder } from '@/ts/library'
import { recordDiagnostic } from '@/ts/diagnostics'

import { releaseCovers } from '@/ts/covers'

async function loadCell([path, files]: [string, Resource], snapshot?: wpConfig): Promise<Cell> {
  const config: wpConfig =
    snapshot ??
    JSON.parse(
      new TextDecoder().decode(
        await invoke<ArrayBuffer>('get_file', { path: files['config.json'] })
      )
    )
  config.tags = Array.isArray(config.tags)
    ? cleanTags(config.tags.filter((tag) => typeof tag === 'string'))
    : []
  config.favorite = config.favorite === true
  if (
    typeof config.name !== 'string' ||
    !config.name ||
    (config.folder != null && typeof config.folder !== 'string') ||
    (config.properties != null &&
      (typeof config.properties !== 'object' ||
        Array.isArray(config.properties) ||
        Object.values(config.properties).some(
          (p) =>
            !p ||
            typeof p.label !== 'string' ||
            !['range', 'toggle', 'color', 'select'].includes(p.type) ||
            (p.type === 'select' && !Array.isArray(p.options))
        ))) ||
    typeof config.info?.entry_point !== 'string' ||
    !config.info.entry_point ||
    (/[\\/:]/.test(config.info.entry_point) && !projectFolder(config.info.entry_point)) ||
    !['html', 'video', 'Video'].includes(config.info.media_type) ||
    (config.info.media_type === 'html') !== /\.html?$/i.test(config.info.entry_point) ||
    typeof config.info.description !== 'string' ||
    !Number.isFinite(config.info.created) ||
    typeof config.option?.mute !== 'boolean'
  ) {
    throw new Error(t('badConfig'))
  }

  const preview = Object.keys(files).find((name) => /^preview\.(jpe?g|png|gif|webp)$/i.test(name))
  return { path, config, img: '', cover: preview }
}

export const useWallpaperStore = defineStore('wallpaper', () => {
  const wpList = ref<Cell[]>([])
  const tags = computed(() =>
    cleanTags(wpList.value.flatMap((cell) => cell.config.tags ?? [])).sort((a, b) =>
      a.localeCompare(b, locale.value)
    )
  )
  const loading = ref(false)
  const applying = ref(false)
  const failure = shallowRef<unknown>('')
  const unreadable = ref(0)
  const loadError = computed(() => {
    if (failure.value) {
      const error = errorMessage(failure.value)
      return wpList.value.length ? t('staleLibrary', { error }) : error
    }
    return unreadable.value ? t('unreadable', { count: unreadable.value }) : ''
  })
  const settings = ref<Settings>({
    title_bar: 'win',
    ui_font: '',
    desktop_backend: 'auto',
    library_layout: 'comfortable',
    library_sort: 'newest',
    auto_pause: true,
    pause_fullscreen: true,
    auto_start: false,
    restore_wallpapers: true,
    last_playback: {},
    check_updates: true,
    pause_battery: false,
    pause_exceptions: [],
    fps_limit: 0,
    queues: {},
    language: 'zh-CN',
    version
  })

  const paused = ref(false)
  const muted = ref(false)
  const screensAvailable = ref(false)
  let suspended = false
  function pausePolicy(
    settings: Settings,
    manual = paused.value,
    muteAll = muted.value
  ): PausePolicy {
    return {
      maximized: settings.auto_pause,
      fullscreen: settings.pause_fullscreen,
      battery: settings.pause_battery,
      fps: settings.fps_limit,
      ...((manual || suspended) && { manual: true }),
      ...((muteAll || suspended) && { muteAll: true })
    }
  }

  const desktop = createDesktop(
    () => pausePolicy(settings.value),
    () => !!(settings.value.queues.all || settings.value.queues.span),
    () => displayRefresh.playerLost(),
    () => settings.value.desktop_backend
  )
  const power = ref<PowerStatus>({ onBattery: null, percent: null })
  let libraryReady = false
  let layoutReady = false
  const layoutSaveFailed = ref(false)
  const settingsReady = ref(false)
  const supportsExceptions = ref(false)
  const shortcutError = ref(false)
  const updating = ref(false)
  const busy = ref(false)
  let deleting = false

  async function refreshPower() {
    power.value = await invoke<PowerStatus>('power_status')
  }

  function requireSettings() {
    if (!settingsReady.value) throw new Error(t('settingsRequired'))
  }

  async function persist(next: Settings) {
    requireSettings()
    if (!(await invoke<boolean>('set_settings', { settings: next }))) {
      throw new Error(t('writeSettings'))
    }
    settings.value = next
    locale.value = next.language
  }

  // Playback has already succeeded when we get here. A settings write failure
  // should warn the user without rolling back a working player or queue.
  async function rememberLayout() {
    if (!settingsReady.value || (!settings.value.restore_wallpapers && !layoutSaveFailed.value))
      return
    const last_playback = settings.value.restore_wallpapers ? desktop.snapshot() : {}
    // After a deletion the in-memory settings already exclude the removed
    // IDs. A failed write still needs retrying even when the snapshot matches.
    if (
      !layoutSaveFailed.value &&
      JSON.stringify(last_playback) === JSON.stringify(settings.value.last_playback)
    )
      return
    try {
      await persist({ ...settings.value, last_playback })
      layoutSaveFailed.value = false
    } catch {
      layoutSaveFailed.value = true
      recordDiagnostic('settings', 'failed')
    }
  }

  async function retryLayoutSave() {
    if (busy.value || applying.value || rotation.queueBusy.value) return
    busy.value = true
    try {
      await rememberLayout()
    } finally {
      busy.value = false
    }
  }

  const rotation = createRotation({
    settings,
    library: wpList,
    target: desktop.targetId,
    connected: (id) =>
      screensAvailable.value &&
      (isGroup(id)
        ? desktop.displays.value.length > 0
        : desktop.displays.value.some((display) => display.id === id)),
    ready: () => screensAvailable.value && layoutReady && settingsReady.value,
    busy: () => busy.value || applying.value || loading.value,
    pathFor: desktop.pathFor,
    apply: async (id, cell) => {
      await desktop.applyQueued(id, cell)
      await rememberLayout()
    },
    persist: (queues) => persist({ ...settings.value, queues }),
    onBattery: async () => {
      await refreshPower()
      return power.value.onBattery === true
    }
  })

  // Settings, display discovery and the library scan can finish in any order.
  // Seed assignments once. Retry unresolved IDs after a partial library scan.
  async function syncLayout() {
    if (!settingsReady.value || !libraryReady) return
    if (busy.value || applying.value || rotation.queueBusy.value) return
    if (!layoutReady) {
      // Library operations can save settings even while all screens are absent.
      const manual = desktop.seedRestore(settings.value)
      layoutReady = true
      if (manual.length) {
        busy.value = true
        try {
          for (const id of manual) await rotation.stopConflicts(id)
          await rememberLayout()
        } finally {
          busy.value = false
        }
      }
    }
    if (!screensAvailable.value || suspended) return
    if (desktop.restore()) {
      applying.value = true
      try {
        await desktop.update(desktop.displays.value)
        recordDiagnostic('restore', 'ok')
      } catch (error) {
        desktop.displayError.value = error
        recordDiagnostic('restore', 'failed')
      } finally {
        applying.value = false
      }
    }
    rotation.sync()
  }

  function checkIdle() {
    if (applying.value || busy.value || rotation.queueBusy.value) throw new Error(t('busy'))
  }

  async function guardedWallpaperUpdate(
    id: string,
    write: () => Promise<{ id: string; path?: string; warning?: string }>
  ) {
    checkIdle()
    if (
      !libraryReady ||
      !settingsReady.value ||
      loading.value ||
      failure.value ||
      (!layoutReady && screensAvailable.value)
    )
      throw new Error(t('notReady'))
    const cell = wpList.value.find((item) => wallpaperId(item.path) === id)
    if (!cell) throw new Error(t('missingWallpaper'))
    // HTML (including a whole directory project) runs from an in-memory
    // snapshot. Video range reads still need the original file.
    if (cell.config.info.media_type !== 'html' && desktop.isPlaying(cell))
      throw new Error(t('stopFirst'))
    // Hold the same lock as playback, hotplug and rotation through the copy,
    // entry-point swap, library refresh and revocation of old permissions.
    busy.value = true
    try {
      const result = await write()
      if (cell.config.info.media_type !== 'html') return result
      const { stopped, unconfirmed } = await desktop.revoke(id)
      if (stopped) await rememberLayout()
      if (!stopped && !unconfirmed) return result
      // The source is already committed. Preserve any earlier rescan warning.
      const warning = unconfirmed
        ? 'Could not revoke permissions or close a previous player. Exit Wallitor to stop sharing.'
        : 'Stopped a previous player to revoke permissions. Reapply the wallpaper to resume.'
      return { ...result, warning: [result.warning, warning].filter(Boolean).join(' ') }
    } finally {
      busy.value = false
    }
  }

  async function togglePlayback(control: 'pause' | 'mute') {
    checkIdle()
    const nextPaused = control === 'pause' ? !paused.value : paused.value
    const nextMuted = control === 'mute' ? !muted.value : muted.value
    busy.value = true
    try {
      await desktop.setPolicy(pausePolicy(settings.value, nextPaused, nextMuted))
      paused.value = nextPaused
      muted.value = nextMuted
      rotation.setPaused(nextPaused || !screensAvailable.value || suspended)
    } catch (error) {
      // One screen failing must not leave the others in a different mode.
      await desktop.setPolicy(pausePolicy(settings.value)).catch(() => {})
      throw error
    } finally {
      busy.value = false
    }
  }

  // Keep the last layout internally for reconnection. A failed enumeration
  // must never make its stale targets selectable or reset the saved queues.
  let retryingDisplays = false
  const displayRefresh = createDisplayRefresh(async (force) => {
    if (busy.value || applying.value || rotation.queueBusy.value) return false
    let displays: Display[] | undefined
    let failure: unknown = 'wallitor:noDisplays'
    try {
      displays = await invoke<Display[]>('list_displays')
    } catch (error) {
      failure = error
    }
    if (busy.value || applying.value || rotation.queueBusy.value) return false
    busy.value = true
    try {
      if (!displays?.length) {
        screensAvailable.value = false
        desktop.displayError.value = failure
        rotation.setPaused(true)
        recordDiagnostic('displays', 'failed')
        // Retry transient driver failures before interrupting playback.
        if (!displays && !retryingDisplays && !suspended) {
          retryingDisplays = true
          displayRefresh.notify()
        } else if (!suspended || retryingDisplays) {
          suspended = true
          retryingDisplays = true
          await desktop.setPolicy(pausePolicy(settings.value))
          retryingDisplays = false
        }
        return true
      }
      retryingDisplays = false
      screensAvailable.value = true
      await desktop.update(displays, force)
      if (suspended) {
        suspended = false
        try {
          await desktop.setPolicy(pausePolicy(settings.value))
        } catch (error) {
          suspended = true
          await desktop.setPolicy(pausePolicy(settings.value)).catch(() => {})
          throw error
        }
      }
    } catch (error) {
      desktop.displayError.value = error
      recordDiagnostic('displays', 'failed')
    } finally {
      busy.value = false
      if (screensAvailable.value && !suspended) {
        rotation.setPaused(paused.value)
        await syncLayout()
      }
    }
    return true
  })
  onScopeDispose(displayRefresh.dispose)

  let generation = 0
  // Scans and metadata writes can complete in either order. Keep committed
  // changes when an older snapshot arrives after the write.
  type Metadata = Pick<wpConfig, 'favorite' | 'folder'> & {
    style?: { entry: string; option: wpConfig['option'] }
  }
  const changesDuringScan = new Map<string, Metadata>()
  function applyMetadata(cell: Cell, { style, ...fields }: Metadata) {
    Object.assign(cell.config, fields)
    // A replacement under the same library ID can have different properties.
    if (style && style.entry === cell.config.info.entry_point) cell.config.option = style.option
  }
  function updateMetadata(cell: Cell, change: Metadata) {
    applyMetadata(cell, change)
    if (loading.value)
      changesDuringScan.set(cell.path, { ...changesDuringScan.get(cell.path), ...change })
  }
  function updateSingle(cell: Cell, change: Metadata) {
    updateMetadata(cell, change)
    // The scan may already have replaced the cell while the write was pending.
    const current = wpList.value.find((item) => item.path === cell.path)
    if (current && current !== cell) applyMetadata(current, change)
  }
  async function loadWallpapers() {
    if (deleting) return false
    return scanWallpapers()
  }
  async function scanWallpapers() {
    const current = ++generation
    changesDuringScan.clear()
    loading.value = true
    failure.value = ''
    unreadable.value = 0
    try {
      const resource: ResourceDir = JSON.parse(await invoke<string>('read_resource_dir'))
      const entries = Object.entries(resource.files)
      const loaded = await Promise.allSettled(
        entries.map((entry) => loadCell(entry, resource.configs?.[entry[0]]))
      )
      const items = loaded.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : []
      )
      if (current !== generation) {
        releaseCovers(items)
        return false
      }
      releaseCovers(wpList.value)
      for (const item of items) {
        const saved = changesDuringScan.get(item.path)
        if (saved) applyMetadata(item, saved)
      }
      wpList.value = items
      desktop.syncLibrary(wpList.value)
      libraryReady = true
      unreadable.value = (resource.unreadable ?? 0) + entries.length - items.length
      recordDiagnostic('library', unreadable.value ? 'missing' : 'ok')
      await syncLayout()
      return true
    } catch (error) {
      if (current === generation) {
        failure.value = error
        recordDiagnostic('library', 'failed')
      }
      return false
    } finally {
      if (current === generation) loading.value = false
    }
  }

  async function reconcileDeletion(deleted: Cell[]) {
    const paths = new Set(deleted.map((cell) => cell.path))
    const ids = new Set(Array.from(paths, wallpaperId))
    for (const path of paths) desktop.forget(path)
    // Retire any in-flight thumbnails up front. Even a failed rescan cannot
    // put deleted cards back into the library or restore them on hotplug.
    releaseCovers(wpList.value.filter((cell) => paths.has(cell.path)))
    wpList.value = wpList.value.filter((cell) => !paths.has(cell.path))
    desktop.syncLibrary(wpList.value)
    const queuesChanged = rotation.forget(ids)
    const saved = Object.entries(settings.value.last_playback)
    const remaining = saved.filter(([, item]) => !ids.has(item.id))
    const warnings: string[] = []
    if (queuesChanged || remaining.length !== saved.length) {
      const last_playback = Object.fromEntries(remaining)
      settings.value.last_playback = last_playback
      try {
        await persist({ ...settings.value, last_playback })
      } catch (error) {
        layoutSaveFailed.value = true
        recordDiagnostic('settings', 'failed')
        warnings.push(errorMessage(error) || t('writeSettings'))
      }
    }
    if (!(await scanWallpapers())) warnings.push(loadError.value || t('readLibrary'))
    return warnings.join(' ')
  }

  async function removeWallpapers(cells: Cell[], single: boolean) {
    checkIdle()
    if (loading.value) throw new Error(t('busy'))
    if (failure.value) throw new Error(loadError.value)
    requireSettings()
    const deleted: Cell[] = []
    const skipped: Cell[] = []
    const failed: Cell[] = []
    const current = new Map(wpList.value.map((cell) => [cell.path, cell]))
    const candidates = new Map(cells.map((cell) => [cell.path, cell]))
    deleting = true
    busy.value = true
    try {
      for (const [path, cell] of candidates) {
        const item = current.get(path)
        // A confirmation can outlive a rescan or a content replacement.
        const stale = item
          ? item.config.info.entry_point !== cell.config.info.entry_point ||
            item.config.info.created !== cell.config.info.created
          : !single || libraryReady
        const playing = desktop.isPlaying(cell)
        if (playing || stale) {
          if (single) throw new Error(t(playing ? 'stopFirst' : 'missingWallpaper'))
          skipped.push(cell)
          continue
        }
        try {
          const id = wallpaperId(path)
          if (!(await invoke<boolean>('del_folder', { id }))) throw new Error(t('deleteFailed'))
          deleted.push(cell)
        } catch (error) {
          if (single) throw error
          failed.push(cell)
        }
      }
      const warning = deleted.length ? await reconcileDeletion(deleted) : ''
      return { deleted, skipped, failed, ...(warning && { warning }) }
    } finally {
      deleting = false
      busy.value = false
    }
  }

  async function deleteWallpaper(cell: Cell) {
    await removeWallpapers([cell], true)
  }

  function deleteWallpapers(cells: Cell[]) {
    return removeWallpapers(cells, false)
  }

  async function toggleFavorite(cell: Cell) {
    checkIdle()
    const value = !cell.config.favorite
    busy.value = true
    try {
      await invoke('set_favorite', { id: wallpaperId(cell.path), value })
      updateSingle(cell, { favorite: value })
    } finally {
      busy.value = false
    }
  }

  async function moveWallpapers(cells: Cell[], folder: string) {
    checkIdle()
    const name = folder.trim()
    if (!isValidFolderName(name)) throw new Error(t('badFolder'))
    const paths = new Set(cells.map((cell) => cell.path))
    if (!paths.size) return
    const ids = Array.from(paths, wallpaperId)
    busy.value = true
    try {
      await invoke('move_wallpapers', { ids, folder: name })
      for (const cell of wpList.value) {
        if (paths.has(cell.path)) updateMetadata(cell, { folder: name })
      }
    } finally {
      busy.value = false
    }
  }

  async function stopWallpaper() {
    checkIdle()
    const id = desktop.targetId.value
    busy.value = true
    try {
      await desktop.stop(id)
      await rotation.stopConflicts(id)
      await rememberLayout()
      recordDiagnostic('playback', 'stopped')
    } finally {
      busy.value = false
    }
  }

  async function applyWallpaper(cell: Cell, mute = cell.config.option.mute) {
    checkIdle()
    if (!screensAvailable.value) throw new Error(t('displayUnavailable'))
    if (failure.value) throw new Error(loadError.value)
    const id = desktop.targetId.value
    applying.value = true
    try {
      const { config } = cell
      await desktop.apply(id, {
        ...cell,
        config: {
          ...config,
          option: { ...config.option, mute: config.info.media_type === 'html' || mute }
        }
      })
      await rotation.stopConflicts(id)
      await rememberLayout()
      recordDiagnostic('playback', 'ok')
    } catch (error) {
      recordDiagnostic('playback', 'failed')
      throw error
    } finally {
      applying.value = false
    }
  }

  async function saveStyle(cell: Cell, option: Cell['config']['option']) {
    checkIdle()
    const entry = cell.config.info.entry_point
    busy.value = true
    updating.value = true
    try {
      await invoke('set_wallpaper_options', {
        id: wallpaperId(cell.path),
        expectedEntry: entry,
        option
      })
      updateSingle(cell, { style: { entry, option } })
      await desktop.setStyle(cell, option)
    } finally {
      busy.value = false
      updating.value = false
    }
  }

  async function loadSettings() {
    if (deleting) throw new Error(t('busy'))
    settingsReady.value = false
    const {
      supports_pause_exceptions,
      ...loaded
    }: Settings & { supports_pause_exceptions?: boolean } = JSON.parse(
      await invoke<string>('get_settings')
    )
    supportsExceptions.value = !!supports_pause_exceptions
    loaded.pause_exceptions ??= []
    loaded.last_playback ??= {}
    loaded.restore_wallpapers ??= true
    loaded.check_updates ??= true
    loaded.silent_update ??= false
    loaded.shortcuts ??= {}
    if (Object.keys(loaded.shortcuts).length) {
      shortcutError.value = false
      await invoke('bind_shortcuts', { shortcuts: loaded.shortcuts }).catch(() => {
        shortcutError.value = true
      })
    }
    if (loaded.language !== 'en') loaded.language = 'zh-CN'
    loaded.ui_font = normalizeUiFont(loaded.ui_font)
    loaded.desktop_backend ??= 'auto'
    if (loaded.library_layout !== 'compact' && loaded.library_layout !== 'list')
      loaded.library_layout = 'comfortable'
    if (loaded.library_sort !== 'oldest' && loaded.library_sort !== 'name')
      loaded.library_sort = 'newest'
    locale.value = loaded.language
    loaded.auto_start = await isEnabled().catch(() => loaded.auto_start)
    await desktop.setPolicy(pausePolicy(loaded))
    settings.value = loaded
    settingsReady.value = true
    recordDiagnostic('settings', 'ok')
    await syncLayout()
  }

  async function saveSettings(next: Settings) {
    checkIdle()
    requireSettings()
    const previous = settings.value
    const changeStartup = next.auto_start !== previous.auto_start
    const policy = pausePolicy(next)
    const oldPolicy = pausePolicy(previous)
    const changed = JSON.stringify(policy) !== JSON.stringify(oldPolicy)
    const shortcutsChanged =
      JSON.stringify(next.shortcuts) !== JSON.stringify(previous.shortcuts) ||
      (shortcutError.value && toRaw(next.shortcuts) !== toRaw(previous.shortcuts))
    busy.value = true
    updating.value = true
    try {
      if (changeStartup) await (next.auto_start ? enable() : disable())
      try {
        if (shortcutsChanged) {
          await invoke('bind_shortcuts', { shortcuts: next.shortcuts })
          shortcutError.value = false
        }
        if (changed) await desktop.setPolicy(policy)
        const last_playback = next.restore_wallpapers
          ? previous.restore_wallpapers && !layoutSaveFailed.value
            ? previous.last_playback
            : desktop.snapshot()
          : {}
        await persist({ ...next, queues: previous.queues, last_playback })
        if (previous.desktop_backend !== next.desktop_backend) displayRefresh.notify()
        if (!next.restore_wallpapers) desktop.discardPending()
        layoutSaveFailed.value = false
      } catch (error) {
        if (shortcutsChanged)
          await invoke('bind_shortcuts', { shortcuts: previous.shortcuts ?? {} }).catch(() => {
            shortcutError.value = true
          })
        if (changed) await desktop.setPolicy(oldPolicy).catch(() => {})
        if (changeStartup) await (previous.auto_start ? enable() : disable())
        throw error
      }
    } finally {
      busy.value = false
      updating.value = false
    }
  }

  async function setPauseException(program: string, ignore: boolean) {
    if (ignore && !supportsExceptions.value) throw new Error(t('incompatible'))
    const name = program.trim()
    const current = settings.value.pause_exceptions
    const matches = (value: string) => value.toLowerCase() === name.toLowerCase()
    if (ignore && current.some(matches)) throw new Error(t('alreadyIgnored'))
    const pause_exceptions = ignore
      ? [...current, name]
      : current.filter((value) => !matches(value))
    await saveSettings({ ...settings.value, pause_exceptions })
  }

  return {
    wpList,
    busy,
    guardedWallpaperUpdate,
    tags,
    toggleFavorite,
    moveWallpapers,
    saveStyle,
    loading,
    applying,
    loadError,
    settings,
    settingsReady,
    shortcutError,
    updating,
    layoutSaveFailed,
    rememberLayout: retryLayoutSave,
    supportsExceptions,
    setPauseException,
    power,
    refreshPower,
    displays: computed(() => (screensAvailable.value ? desktop.displays.value : [])),
    updatePause: desktop.updatePause,
    updateHost: desktop.updateHost,
    hostFor: desktop.hostFor,
    inspectHosts: desktop.inspectHosts,
    pauseFor: desktop.pauseFor,
    activeFor: desktop.activeFor,
    targets: computed(() => (screensAvailable.value ? desktop.targets.value : [])),
    targetId: desktop.targetId,
    targetLabel: desktop.targetLabel,
    selectTarget: desktop.selectTarget,
    displayError: computed(() => errorMessage(desktop.displayError.value)),
    refreshDisplays: displayRefresh.refresh,
    displayChanged: displayRefresh.notify,
    paused,
    muted,
    togglePlayback,
    hasPlayers: desktop.hasPlayers,
    hasVideo: desktop.hasVideo,
    trayTarget: rotation.trayTarget,
    isPlaying: desktop.isPlaying,
    playingOn: desktop.playingOn,
    currentPath: desktop.currentPath,
    canStop: desktop.canStop,
    queue: rotation.queue,
    queueItems: rotation.queueItems,
    queueBusy: rotation.queueBusy,
    queueNextAt: rotation.queueNextAt,
    queueError: rotation.queueError,
    saveQueue: rotation.saveQueue,
    advanceQueue: rotation.advanceQueue,
    loadWallpapers,
    deleteWallpaper,
    deleteWallpapers,
    applyWallpaper,
    stopWallpaper,
    loadSettings,
    saveSettings
  }
})
