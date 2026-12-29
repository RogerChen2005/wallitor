import { t, errorMessage, locale } from '@/i18n'
import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { invoke } from '@tauri-apps/api/core'
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart'
import { wallpaperId, type PausePolicy, type Display, type PowerStatus } from '@/ts/playback'
import type { Resource, ResourceDir, wpConfig, Cell, Settings } from '@/ts/types'
import { createDesktop, isGroup } from './displays'
import { createDisplayRefresh } from './displayRefresh'
import { createRotation } from './rotation'
import { cleanTags } from '@/ts/library'

function releaseCovers(items: Cell[]) {
  for (const { img } of items) if (img) URL.revokeObjectURL(img)
}

async function loadCell([path, files]: [string, Resource]): Promise<Cell> {
  const data = await invoke<ArrayBuffer>('get_file', { path: files['config.json'] })
  const config: wpConfig = JSON.parse(new TextDecoder().decode(data))
  config.tags = Array.isArray(config.tags)
    ? cleanTags(config.tags.filter((tag) => typeof tag === 'string'))
    : []
  config.favorite = config.favorite === true
  if (
    typeof config.name !== 'string' ||
    !config.name ||
    typeof config.info?.entry_point !== 'string' ||
    !config.info.entry_point ||
    /[\\/:]/.test(config.info.entry_point) ||
    !['html', 'video', 'Video'].includes(config.info.media_type) ||
    (config.info.media_type === 'html') !== /\.html?$/i.test(config.info.entry_point) ||
    typeof config.info.description !== 'string' ||
    !Number.isFinite(config.info.created) ||
    typeof config.option?.mute !== 'boolean'
  ) {
    throw new Error(t('badConfig'))
  }

  const preview = Object.keys(files).find((name) => /^preview\.(jpe?g|png|gif|webp)$/i.test(name))
  let img = ''
  if (preview) {
    const cover = await invoke<ArrayBuffer>('get_file', { path: files[preview] }).catch(() => null)
    if (cover) img = URL.createObjectURL(new Blob([cover]))
  }
  return { path, config, img }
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
  const loadError = computed(() =>
    unreadable.value ? t('unreadable', { count: unreadable.value }) : errorMessage(failure.value)
  )
  const settings = ref<Settings>({
    title_bar: 'win',
    auto_pause: true,
    pause_fullscreen: true,
    auto_start: false,
    pause_battery: false,
    pause_exceptions: [],
    fps_limit: 0,
    queues: {},
    language: 'zh-CN',
    version: '1.2.1'
  })

  const paused = ref(false)
  const muted = ref(false)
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
      ...(manual && { manual }),
      ...(muteAll && { muteAll })
    }
  }

  const desktop = createDesktop(
    () => pausePolicy(settings.value),
    () => !!(settings.value.queues.all || settings.value.queues.span)
  )
  const power = ref<PowerStatus>({ onBattery: null, percent: null })
  let libraryReady = false
  const settingsReady = ref(false)
  const supportsExceptions = ref(false)
  let busy = false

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

  const rotation = createRotation({
    settings,
    library: wpList,
    target: desktop.targetId,
    connected: (id) =>
      isGroup(id)
        ? desktop.displays.value.length > 0
        : desktop.displays.value.some((display) => display.id === id),
    ready: () => libraryReady && settingsReady.value,
    busy: () => busy || applying.value || loading.value,
    pathFor: desktop.pathFor,
    apply: desktop.applyQueued,
    persist: (queues) => persist({ ...settings.value, queues }),
    onBattery: async () => {
      await refreshPower()
      return power.value.onBattery === true
    }
  })

  function checkIdle() {
    if (applying.value || busy || rotation.queueBusy.value) throw new Error(t('busy'))
  }

  async function togglePlayback(control: 'pause' | 'mute') {
    checkIdle()
    const nextPaused = control === 'pause' ? !paused.value : paused.value
    const nextMuted = control === 'mute' ? !muted.value : muted.value
    busy = true
    try {
      await desktop.setPolicy(pausePolicy(settings.value, nextPaused, nextMuted))
      paused.value = nextPaused
      muted.value = nextMuted
      rotation.setPaused(nextPaused)
    } catch (error) {
      // One screen failing must not leave the others in a different mode.
      await desktop.setPolicy(pausePolicy(settings.value)).catch(() => {})
      throw error
    } finally {
      busy = false
    }
  }

  const displayRefresh = createDisplayRefresh(async (force) => {
    if (busy || applying.value || rotation.queueBusy.value) return false
    try {
      const displays = await invoke<Display[]>('list_displays')
      if (busy || applying.value || rotation.queueBusy.value) return false
      busy = true
      try {
        await desktop.update(displays, force)
      } finally {
        busy = false
        rotation.sync()
      }
    } catch (error) {
      desktop.displayError.value = error
    }
    return true
  })
  onScopeDispose(displayRefresh.dispose)

  let generation = 0
  async function loadWallpapers() {
    const current = ++generation
    loading.value = true
    failure.value = ''
    unreadable.value = 0
    try {
      const resource: ResourceDir = JSON.parse(await invoke<string>('read_resource_dir'))
      const entries = Object.entries(resource.files)
      const loaded = await Promise.allSettled(entries.map(loadCell))
      const items = loaded.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : []
      )
      if (current !== generation) {
        releaseCovers(items)
        return
      }
      releaseCovers(wpList.value)
      wpList.value = items
      libraryReady = true
      rotation.sync()
      unreadable.value = entries.length - items.length
    } catch (error) {
      if (current === generation) failure.value = error
    } finally {
      if (current === generation) loading.value = false
    }
  }

  async function deleteWallpaper(cell: Cell) {
    checkIdle()
    if (desktop.isPlaying(cell)) throw new Error(t('stopFirst'))
    const id = wallpaperId(cell.path)
    busy = true
    try {
      if (!(await invoke<boolean>('del_folder', { id }))) throw new Error(t('deleteFailed'))
      desktop.forget(cell.path)
      try {
        await rotation.forget(id)
      } finally {
        await loadWallpapers()
      }
    } finally {
      busy = false
    }
  }

  async function toggleFavorite(cell: Cell) {
    checkIdle()
    const value = !cell.config.favorite
    busy = true
    try {
      await invoke('set_favorite', { id: wallpaperId(cell.path), value })
      cell.config.favorite = value
    } finally {
      busy = false
    }
  }

  async function stopWallpaper() {
    checkIdle()
    const id = desktop.targetId.value
    busy = true
    try {
      await rotation.stopConflicts(id)
      await desktop.stop(id)
    } finally {
      busy = false
    }
  }

  async function applyWallpaper(cell: Cell, mute = cell.config.option.mute) {
    checkIdle()
    const id = desktop.targetId.value
    applying.value = true
    try {
      const { config } = cell
      await desktop.apply(id, {
        ...cell,
        config: { ...config, option: { mute: config.info.media_type === 'html' || mute } }
      })
      await rotation.stopConflicts(id)
    } finally {
      applying.value = false
    }
  }

  async function loadSettings() {
    settingsReady.value = false
    const {
      supports_pause_exceptions,
      ...loaded
    }: Settings & { supports_pause_exceptions?: boolean } = JSON.parse(
      await invoke<string>('get_settings')
    )
    supportsExceptions.value = !!supports_pause_exceptions
    loaded.pause_exceptions ??= []
    if (loaded.language !== 'en') loaded.language = 'zh-CN'
    locale.value = loaded.language
    loaded.auto_start = await isEnabled().catch(() => loaded.auto_start)
    await desktop.setPolicy(pausePolicy(loaded))
    settings.value = loaded
    settingsReady.value = true
    rotation.sync()
  }

  async function saveSettings(next: Settings) {
    checkIdle()
    requireSettings()
    const previous = settings.value
    const changeStartup = next.auto_start !== previous.auto_start
    const policy = pausePolicy(next)
    const oldPolicy = pausePolicy(previous)
    const changed = JSON.stringify(policy) !== JSON.stringify(oldPolicy)
    busy = true
    try {
      if (changeStartup) await (next.auto_start ? enable() : disable())
      try {
        if (changed) await desktop.setPolicy(policy)
        await persist({ ...next, queues: previous.queues })
      } catch (error) {
        if (changed) await desktop.setPolicy(oldPolicy).catch(() => {})
        if (changeStartup) await (previous.auto_start ? enable() : disable())
        throw error
      }
    } finally {
      busy = false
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
    tags,
    toggleFavorite,
    loading,
    applying,
    loadError,
    settings,
    settingsReady,
    supportsExceptions,
    setPauseException,
    power,
    refreshPower,
    displays: desktop.displays,
    updatePause: desktop.updatePause,
    pauseFor: desktop.pauseFor,
    activeFor: desktop.activeFor,
    targets: desktop.targets,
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
    applyWallpaper,
    stopWallpaper,
    loadSettings,
    saveSettings
  }
})
