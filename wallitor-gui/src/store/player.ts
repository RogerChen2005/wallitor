import { t, errorMessage } from '@/i18n'
import { emitTo, listen } from '@tauri-apps/api/event'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import {
  AUTO_PAUSE,
  PLAYER,
  PING,
  REPOSITION,
  SWITCH,
  TIMEOUT,
  wallpaperId,
  type DesktopBackend,
  type Scene,
  type PausePolicy,
  type PlaybackRequest,
  type PlaybackResult
} from '@/ts/playback'
import type { Cell } from '@/ts/types'
import { withPropertyDefaults } from '@/ts/properties'

// Device names contain backslashes, which are invalid in Tauri window labels.
// Encode the device name rather than using its position in a changing list.
export function playerLabel(displayId: string) {
  const key =
    displayId === 'span'
      ? 'span'
      : 'm' +
        Array.from(new TextEncoder().encode(displayId), (byte) =>
          byte.toString(16).padStart(2, '0')
        ).join('')
  return PLAYER + '-' + key
}

export class PlayerTimeout extends Error {}
export class PlayerUnhealthy extends Error {}

const CONTROL_TIMEOUT = 5000

// Include lookup, listener registration and IPC delivery in the deadline.
// Tauri calls cannot be cancelled. Guard their continuations so a late lookup
// cannot operate on a window which now belongs to another request.
async function bounded<T>(
  run: (signal: AbortSignal, deadline: number) => Promise<T>,
  duration = CONTROL_TIMEOUT
) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PlayerTimeout(t('playerTimeout'))), duration)
  })
  try {
    return await Promise.race([run(controller.signal, Date.now() + duration), timeout])
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

async function acknowledge(
  send: (
    reply: string,
    fail: (message: string) => void,
    signal: AbortSignal,
    deadline: number
  ) => Promise<void | false>,
  duration = CONTROL_TIMEOUT
) {
  return bounded(async (signal, deadline) => {
    const reply = 'wallitor:result:' + crypto.randomUUID()
    let complete!: (result: PlaybackResult) => void
    const response = new Promise<PlaybackResult>((resolve) => {
      complete = resolve
    })
    const unlisten = await listen<PlaybackResult>(reply, ({ payload }) => complete(payload), {
      target: 'main'
    })
    if (signal.aborted) {
      unlisten()
      return false
    }
    signal.addEventListener('abort', unlisten, { once: true })
    if ((await send(reply, (error) => complete({ error }), signal, deadline)) === false)
      return false
    const { error, unhealthy } = await response
    if (unhealthy) throw new PlayerUnhealthy(errorMessage('wallitor:videoFailed'))
    if (error) throw new Error(errorMessage(error))
    return true
  }, duration)
}

export async function deliverPolicy(displayId: string, policy: PausePolicy) {
  await bounded(() => emitTo(playerLabel(displayId), AUTO_PAUSE, policy))
}

export async function pingPlayer(displayId: string) {
  await acknowledge((reply) => emitTo(playerLabel(displayId), PING, reply))
}

export async function reposition(
  displayId: string,
  mute: boolean,
  backend?: DesktopBackend,
  scene?: Scene
) {
  return acknowledge(async (reply, _, signal) => {
    // Explorer can tear down a child HWND before the destroyed event arrives.
    const label = playerLabel(displayId)
    if (!(await WebviewWindow.getByLabel(label)) || signal.aborted) return false
    await emitTo(label, REPOSITION, { displayId, mute, reply, backend, scene })
  })
}

export async function closePlayer(displayId: string) {
  await bounded(async (signal) => {
    const window = await WebviewWindow.getByLabel(playerLabel(displayId))
    if (!signal.aborted) await window?.destroy()
  })
}

// Send the first request via the URL so it cannot arrive before the listener.
export async function switchWallpaper(
  displayId: string,
  cell: Cell,
  autoPause: PausePolicy,
  onClosed: () => void,
  onRequest: (reply: string, existing: boolean) => void,
  backend?: DesktopBackend,
  scene?: Scene
) {
  const label = playerLabel(displayId)
  let created: WebviewWindow | undefined
  let unwatch: (() => void) | undefined
  try {
    await acknowledge(async (reply, fail, signal, deadline) => {
      const existing = await WebviewWindow.getByLabel(label)
      if (signal.aborted) return
      onRequest(reply, !!existing)
      const request: PlaybackRequest = {
        scene,
        backend,
        reply,
        displayId,
        id: wallpaperId(cell.path),
        filename: cell.config.info.entry_point,
        kind: cell.config.info.media_type === 'html' ? 'html' : 'video',
        mute: cell.config.option.mute,
        option: withPropertyDefaults(cell.config),
        autoPause,
        deadline: deadline - 1000
      }
      if (existing) return emitTo(label, SWITCH, request)

      const query = new URLSearchParams({ request: JSON.stringify(request) })
      created = new WebviewWindow(label, {
        title: label,
        url: `/video/index.html?${query}`,
        // The native host maps physical monitor coordinates into WorkerW.
        fullscreen: false,
        resizable: false,
        visible: false,
        focus: false,
        skipTaskbar: true,
        shadow: false,
        decorations: false,
        transparent: true
      })
      await created.once('tauri://error', ({ payload }) =>
        fail(t('createPlayer', { reason: String(payload) }))
      )
      if (signal.aborted) return
      unwatch = await created.once('tauri://destroyed', () => {
        onClosed()
        fail(t('playerClosed'))
      })
      if (signal.aborted) unwatch()
    }, TIMEOUT + 1000)
  } catch (error) {
    unwatch?.()
    // Destruction itself may be stuck behind the same unresponsive UI thread.
    if (created) void created.destroy().catch(() => {})
    throw error
  }
}
