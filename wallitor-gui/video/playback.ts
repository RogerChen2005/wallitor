import { invoke } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  AUTO_PAUSE,
  PAUSE_STATUS,
  PING,
  REPOSITION,
  SWITCH,
  type PausePolicy,
  type PlaybackRequest,
  type PlaybackResult,
  type PowerStatus,
  type WindowCoverage
} from '@/ts/playback'
import { WallpaperPlayer } from './player'

const current = getCurrentWindow()
const target = current.label
const player = new WallpaperPlayer(
  (id) => invoke<ArrayBuffer>('get_media', { id }),
  ({ maximized, fullscreen }) =>
    invoke<WindowCoverage>('wallpaper_coverage', { maximized, fullscreen }),
  () => invoke<PowerStatus>('power_status'),
  (update) => {
    void emitTo('main', PAUSE_STATUS, update).catch(() => {})
  }
)

async function attach(displayId: string) {
  if (!(await invoke<boolean>('set_wallpaper', { displayId }))) {
    throw new Error('wallitor:attach')
  }
}

async function respond(reply: string, task: () => Promise<void>) {
  const result: PlaybackResult = {}
  try {
    await task()
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error)
  }
  await emitTo('main', reply, result)
}

async function start() {
  const params = new URLSearchParams(window.location.search)
  const first: PlaybackRequest = JSON.parse(params.get('request')!)
  await listen<PlaybackRequest>(
    SWITCH,
    ({ payload }) => respond(payload.reply, () => player.switchTo(payload)),
    { target }
  )
  await listen<PausePolicy>(AUTO_PAUSE, ({ payload }) => player.setAutoPause(payload), { target })
  await listen<string>(PING, ({ payload }) => emitTo('main', payload, {}), { target })
  await listen<Pick<PlaybackRequest, 'displayId' | 'mute' | 'reply'>>(
    REPOSITION,
    ({ payload }) =>
      respond(payload.reply, async () => {
        await attach(payload.displayId)
        player.setMuted(payload.mute)
        player.refreshCoverage()
      }),
    { target }
  )
  window.addEventListener('pagehide', () => player.dispose(), { once: true })
  await respond(first.reply, async () => {
    await attach(first.displayId)
    await current.show()
    await player.switchTo(first)
  })
}

void start().catch(async (error) => {
  console.error('Player initialization failed', error)
  await current.destroy()
})
