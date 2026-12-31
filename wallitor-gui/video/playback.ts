import { invoke } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { videoUrl } from '@/ts/personalization'
import {
  AUTO_PAUSE,
  DESKTOP_STATUS,
  type DesktopBackend,
  type Area,
  type DesktopStatus,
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
import { readHtml } from './wallpaperApi'

const current = getCurrentWindow()
const target = current.label
let cursorSync = Promise.resolve()
const player = new WallpaperPlayer(
  (id, kind, expectedEntry) =>
    kind === 'video' ? Promise.resolve(videoUrl(id)) : readHtml(id, expectedEntry),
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
  },
  () => invoke<Area[]>('desktop_layout')
)

let backend: DesktopBackend | undefined
let latest: PlaybackRequest

// A status query is observational. A missing or older DLL must not turn
// successful playback into a failure, even if the diagnostic IPC fails.
async function reportHost() {
  const { displayId, reply } = latest
  try {
    const status = await invoke<DesktopStatus>('desktop_status', { displayId })
    await emitTo('main', DESKTOP_STATUS, { displayId, reply, status })
  } catch {
    // Failed attachments are already surfaced via the request acknowledgement.
  }
}

async function attach(displayId: string) {
  if (!(await invoke<boolean>('set_wallpaper', { displayId, backend }))) {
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
  backend = first.backend
  latest = first
  await listen('wallitor:inspect-host', reportHost, { target })
  await listen<PlaybackRequest>(
    SWITCH,
    ({ payload }) =>
      respond(payload.reply, async () => {
        await player.switchTo(payload)
        latest = payload
        void reportHost()
      }),
    { target }
  )
  await listen<PausePolicy>(AUTO_PAUSE, ({ payload }) => player.setAutoPause(payload), { target })
  await listen<OptionsUpdate>(
    OPTIONS,
    ({ payload }) => player.setOptions(payload.id, payload.option, payload.filename),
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
        try {
          if (await invoke<boolean>('set_wallpaper', { displayId, probe: true, backend })) return
          await attach(displayId)
          player.refreshCoverage()
        } finally {
          void reportHost()
        }
      }),
    { target }
  )
  await listen<Pick<PlaybackRequest, 'displayId' | 'mute' | 'reply' | 'backend' | 'scene'>>(
    REPOSITION,
    ({ payload }) =>
      checkPlayer(payload.reply, async () => {
        backend = payload.backend ?? backend
        try {
          await attach(payload.displayId)
        } finally {
          void reportHost()
        }
        player.setMuted(payload.mute)
        if (payload.scene) player.setScene(payload.scene)
        player.refreshCoverage()
      }),
    { target }
  )
  window.addEventListener('pagehide', () => player.dispose(), { once: true })
  await respond(first.reply, async () => {
    await attach(first.displayId)
    await current.show()
    await player.switchTo(first)
    void reportHost()
  })
}

void start().catch(async (error) => {
  console.error('Player initialization failed', error)
  await current.destroy()
})
