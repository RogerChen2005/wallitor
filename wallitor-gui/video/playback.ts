import { invoke } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  AUTO_PAUSE,
  PLAYER,
  SWITCH,
  type PausePolicy,
  type PlaybackRequest,
  type PlaybackResult,
  type WindowCoverage
} from '@/ts/playback'
import { WallpaperPlayer } from './player'

const player = new WallpaperPlayer(
  (id) => invoke<ArrayBuffer>('get_media', { id }),
  () => invoke<WindowCoverage>('wallpaper_coverage')
)

async function apply(request: PlaybackRequest, initial = false) {
  const result: PlaybackResult = {}
  try {
    if (initial) {
      if (!(await invoke<boolean>('set_wallpaper'))) throw new Error('无法将播放器挂载到桌面')
      await getCurrentWindow().show()
    }
    await player.switchTo(request)
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error)
  }
  await emitTo('main', request.reply, result)
}

async function start() {
  const params = new URLSearchParams(window.location.search)
  const first: PlaybackRequest = JSON.parse(params.get('request')!)
  await listen<PlaybackRequest>(SWITCH, ({ payload }) => apply(payload), { target: PLAYER })
  await listen<PausePolicy>(AUTO_PAUSE, ({ payload }) => player.setAutoPause(payload), {
    target: PLAYER
  })
  window.addEventListener('pagehide', () => player.dispose(), { once: true })
  await apply(first, true)
}

void start().catch(async (error) => {
  console.error('播放器初始化失败', error)
  await getCurrentWindow().destroy()
})
