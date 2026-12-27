import { emitTo, listen } from '@tauri-apps/api/event'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import {
  PLAYER,
  SWITCH,
  TIMEOUT,
  wallpaperId,
  type PausePolicy,
  type PlaybackRequest,
  type PlaybackResult
} from '@/ts/playback'
import type { Cell } from '@/ts/types'

// Reuse the attached WebView. A new window receives its first request via its URL
// so no command can arrive before its event handlers have been installed.
export async function switchWallpaper(cell: Cell, autoPause: PausePolicy, onClosed: () => void) {
  const existing = await WebviewWindow.getByLabel(PLAYER)
  const request: PlaybackRequest = {
    reply: `wallitor:result:${crypto.randomUUID()}`,
    id: wallpaperId(cell.path),
    filename: cell.config.info.entry_point,
    kind: cell.config.info.media_type === 'html' ? 'html' : 'video',
    mute: cell.config.option.mute,
    autoPause,
    deadline: Date.now() + TIMEOUT
  }

  let complete!: (result: PlaybackResult) => void
  const response = new Promise<PlaybackResult>((resolve) => {
    complete = resolve
  })
  const unlisten = await listen<PlaybackResult>(request.reply, ({ payload }) => complete(payload), {
    target: 'main'
  })
  const timer = setTimeout(() => complete({ error: '播放器响应超时，请重试' }), TIMEOUT + 1000)
  let created: WebviewWindow | undefined
  try {
    if (existing) {
      await emitTo(PLAYER, SWITCH, request)
    } else {
      const query = new URLSearchParams({ request: JSON.stringify(request) })
      created = new WebviewWindow(PLAYER, {
        title: PLAYER,
        url: `/video/index.html?${query}`,
        fullscreen: true,
        visible: false,
        focus: false,
        skipTaskbar: true,
        shadow: false,
        decorations: false,
        transparent: true
      })
      await created.once('tauri://error', ({ payload }) => {
        complete({ error: `无法创建播放器，${String(payload)}` })
      })
      await created.once('tauri://destroyed', () => {
        onClosed()
        complete({ error: '播放器已关闭' })
      })
    }

    const { error } = await response
    if (error) throw new Error(error)
  } catch (error) {
    // A failed replacement must never tear down the previously working wallpaper.
    if (created) await created.destroy().catch(() => {})
    throw error
  } finally {
    clearTimeout(timer)
    unlisten()
  }
}
