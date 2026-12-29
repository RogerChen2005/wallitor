import { invoke } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { videoUrl } from '@/ts/personalization'
import {
  AUTO_PAUSE,
  OPTIONS,
  PAUSE_STATUS,
  PING,
  REPOSITION,
  SWITCH,
  type OptionsUpdate,
  type PausePolicy,
  type PlaybackRequest,
  type PlaybackResult,
  type PowerStatus,
  type WindowCoverage
} from '@/ts/playback'
import { WallpaperPlayer } from './player'

const current = getCurrentWindow()
const target = current.label
let cursorSync = Promise.resolve()
const player = new WallpaperPlayer(
  (id, kind) =>
    kind === 'video' ? Promise.resolve(videoUrl(id)) : invoke<ArrayBuffer>('get_media', { id }),
  ({ maximized, fullscreen }) =>
    invoke<WindowCoverage>('wallpaper_coverage', { maximized, fullscreen }),
  () => invoke<PowerStatus>('power_status'),
  (update) => {
    void emitTo('main', PAUSE_STATUS, update).catch(() => {})
  },
  (fps) => {
    // Applying two wallpapers in quick succession must leave only the latest
    // subscription active, even if the first IPC reply is slow.
    cursorSync = cursorSync.then(() => invoke<void>('set_cursor_trail', { fps })).catch(() => {})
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

function checkPlayer(reply: string, task: () => Promise<void>) {
  if (!player.healthy) return emitTo('main', reply, { unhealthy: true } satisfies PlaybackResult)
  return respond(reply, task)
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
  await listen<OptionsUpdate>(
    OPTIONS,
    ({ payload }) => player.setOptions(payload.id, payload.option),
    { target }
  )
  await listen<[number, number] | null>(
    'wallitor-cursor',
    ({ payload }) => player.moveCursor(payload),
    { target }
  )
  await listen<string>(
    PING,
    ({ payload }) =>
      checkPlayer(payload, async () => {
        // Explorer can replace WorkerW even if we missed TaskbarCreated and
        // the display layout is unchanged. Never move a healthy window.
        const displayId = first.displayId
        if (await invoke<boolean>('set_wallpaper', { displayId, probe: true })) return
        await attach(displayId)
        player.refreshCoverage()
      }),
    { target }
  )
  await listen<Pick<PlaybackRequest, 'displayId' | 'mute' | 'reply'>>(
    REPOSITION,
    ({ payload }) =>
      checkPlayer(payload.reply, async () => {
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
