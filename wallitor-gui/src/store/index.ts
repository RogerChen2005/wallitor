import { ref } from 'vue'
import { defineStore } from 'pinia'
import { invoke } from '@tauri-apps/api/core'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { emitTo } from '@tauri-apps/api/event'
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart'
import { AUTO_PAUSE, PLAYER, wallpaperId, type PausePolicy } from '@/ts/playback'
import type { Resource, ResourceDir, wpConfig, Cell, Settings } from '@/ts/types'
import { switchWallpaper } from './player'

function pausePolicy(settings: Settings): PausePolicy {
  return { maximized: settings.auto_pause, fullscreen: settings.pause_fullscreen }
}

function releaseCovers(items: Cell[]) {
  for (const { img } of items) if (img) URL.revokeObjectURL(img)
}

async function loadCell([path, files]: [string, Resource]): Promise<Cell> {
  const data = await invoke<ArrayBuffer>('get_file', { path: files['config.json'] })
  const config: wpConfig = JSON.parse(new TextDecoder().decode(data))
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
    throw new Error('壁纸配置不完整')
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
  const currentPath = ref('')
  const loading = ref(false)
  const applying = ref(false)
  const loadError = ref('')
  const settings = ref<Settings>({
    title_bar: 'win',
    auto_pause: true,
    pause_fullscreen: true,
    auto_start: false,
    version: '1.0.1'
  })

  let generation = 0
  async function loadWallpapers() {
    const current = ++generation
    loading.value = true
    loadError.value = ''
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
      if (items.length < entries.length)
        loadError.value = `有 ${entries.length - items.length} 个壁纸配置无法读取`
    } catch (error) {
      if (current === generation) loadError.value = String(error)
    } finally {
      if (current === generation) loading.value = false
    }
  }

  let busy = false
  function checkIdle() {
    if (applying.value || busy) throw new Error('正在处理壁纸，请稍后再试')
  }

  async function deleteWallpaper(cell: Cell) {
    checkIdle()
    if (currentPath.value === cell.path) throw new Error('请先停止播放或切换到其他壁纸')
    const id = wallpaperId(cell.path)
    busy = true
    try {
      if (!(await invoke<boolean>('del_folder', { id }))) throw new Error('删除失败')
      await loadWallpapers()
    } finally {
      busy = false
    }
  }

  async function stopWallpaper() {
    checkIdle()
    busy = true
    try {
      const player = await WebviewWindow.getByLabel(PLAYER)
      await player?.destroy()
      currentPath.value = ''
    } finally {
      busy = false
    }
  }

  async function applyWallpaper(cell: Cell) {
    checkIdle()
    applying.value = true
    try {
      await switchWallpaper(cell, pausePolicy(settings.value), () => {
        currentPath.value = ''
      })
      currentPath.value = cell.path
    } finally {
      applying.value = false
    }
  }

  async function loadSettings() {
    settings.value = JSON.parse(await invoke<string>('get_settings'))
    settings.value.auto_start = await isEnabled()
  }

  async function saveSettings(next: Settings) {
    const previous = settings.value
    const changeStartup = next.auto_start !== previous.auto_start
    const changePause =
      currentPath.value &&
      (next.auto_pause !== previous.auto_pause ||
        next.pause_fullscreen !== previous.pause_fullscreen)
    if (applying.value) throw new Error('请等壁纸切换完成后再保存')
    if (changeStartup) await (next.auto_start ? enable() : disable())
    try {
      if (changePause) await emitTo(PLAYER, AUTO_PAUSE, pausePolicy(next))
      if (!(await invoke<boolean>('set_settings', { settings: next }))) {
        throw new Error('无法写入设置文件')
      }
      settings.value = { ...next }
    } catch (error) {
      if (changeStartup) await (previous.auto_start ? enable() : disable())
      if (changePause) await emitTo(PLAYER, AUTO_PAUSE, pausePolicy(previous))
      throw error
    }
  }

  return {
    wpList,
    currentPath,
    loading,
    applying,
    loadError,
    settings,
    loadWallpapers,
    deleteWallpaper,
    applyWallpaper,
    stopWallpaper,
    loadSettings,
    saveSettings
  }
})
