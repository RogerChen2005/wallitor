export const PLAYER = 'wallitor_video_playback'
export const SWITCH = 'wallitor:switch'
export const AUTO_PAUSE = 'wallitor:auto-pause'
export const TIMEOUT = 30_000

export interface PausePolicy {
  maximized: boolean
  fullscreen: boolean
}

export type WindowCoverage = PausePolicy

export interface PlaybackRequest {
  reply: string
  id: string
  filename: string
  kind: 'video' | 'html'
  mute: boolean
  autoPause: PausePolicy
  deadline: number
}

export interface PlaybackResult {
  error?: string
}

export function wallpaperId(path: string): string {
  const id = path.split(/[\\/]/).pop()
  if (!id) throw new Error('无效的壁纸目录')
  return id
}
