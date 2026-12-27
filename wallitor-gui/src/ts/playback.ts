export const PLAYER = 'wallitor_video_playback'
export const SWITCH = 'wallitor:switch'
export const AUTO_PAUSE = 'wallitor:auto-pause'
export const TIMEOUT = 30_000

export interface PlaybackRequest {
  reply: string
  path: string
  mute: boolean
  autoPause: boolean
  deadline: number
}

export interface PlaybackResult {
  error?: string
}
