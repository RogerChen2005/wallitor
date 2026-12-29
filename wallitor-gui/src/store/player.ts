import { t, errorMessage } from '@/i18n'
import { emitTo, listen } from '@tauri-apps/api/event'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import {
  PLAYER,
  PING,
  REPOSITION,
  SWITCH,
  TIMEOUT,
  wallpaperId,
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

async function acknowledge(
  send: (reply: string, fail: (message: string) => void) => Promise<void>,
  timeout = TIMEOUT
) {
  const reply = 'wallitor:result:' + crypto.randomUUID()
  let complete!: (result: PlaybackResult) => void
  const response = new Promise<PlaybackResult>((resolve) => {
    complete = resolve
  })
  const unlisten = await listen<PlaybackResult>(reply, ({ payload }) => complete(payload), {
    target: 'main'
  })
  const fail = (error: string) => complete({ error })
  let expired = false
  const timer = setTimeout(() => {
    expired = true
    fail(t('playerTimeout'))
  }, timeout + 1000)
  try {
    await send(reply, fail)
    const { error } = await response
    if (expired) throw new PlayerTimeout(t('playerTimeout'))
    if (error) throw new Error(errorMessage(error))
  } finally {
    clearTimeout(timer)
    unlisten()
  }
}

export async function pingPlayer(displayId: string) {
  await acknowledge((reply) => emitTo(playerLabel(displayId), PING, reply), 4000)
}

export async function reposition(displayId: string, mute: boolean) {
  // Explorer can tear down a child HWND before the destroyed event arrives.
  if (!(await WebviewWindow.getByLabel(playerLabel(displayId)))) return false
  await acknowledge(
    (reply) => emitTo(playerLabel(displayId), REPOSITION, { displayId, mute, reply }),
    4000
  )
  return true
}

export async function closePlayer(displayId: string) {
  const window = await WebviewWindow.getByLabel(playerLabel(displayId))
  await window?.destroy()
}

// Send the first request via the URL so it cannot arrive before the listener.
export async function switchWallpaper(
  displayId: string,
  cell: Cell,
  autoPause: PausePolicy,
  onClosed: () => void,
  onRequest: (reply: string, existing: boolean) => void
) {
  const label = playerLabel(displayId)
  const existing = await WebviewWindow.getByLabel(label)
  let created: WebviewWindow | undefined
  try {
    await acknowledge(async (reply, fail) => {
      onRequest(reply, !!existing)
      const request: PlaybackRequest = {
        reply,
        displayId,
        id: wallpaperId(cell.path),
        filename: cell.config.info.entry_point,
        kind: cell.config.info.media_type === 'html' ? 'html' : 'video',
        mute: cell.config.option.mute,
        option: withPropertyDefaults(cell.config),
        autoPause,
        deadline: Date.now() + TIMEOUT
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
      await created.once('tauri://destroyed', () => {
        onClosed()
        fail(t('playerClosed'))
      })
    })
  } catch (error) {
    if (created) await created.destroy().catch(() => {})
    throw error
  }
}
