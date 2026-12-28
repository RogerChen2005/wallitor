export const PLAYER = 'wallitor_video_playback'
export const SWITCH = 'wallitor:switch'
export const REPOSITION = 'wallitor:reposition'
export const AUTO_PAUSE = 'wallitor:auto-pause'
export const TIMEOUT = 30_000

interface WindowConditions {
  maximized: boolean
  fullscreen: boolean
}

export interface WindowCoverage extends WindowConditions {
  mixed?: boolean
}

export interface PausePolicy extends WindowConditions {
  battery: boolean
  fps: number
}

export interface PowerStatus {
  onBattery: boolean | null
  percent: number | null
}

export interface Display {
  id: string
  primary: boolean
  x: number
  y: number
  width: number
  height: number
}

export interface PlaybackRequest {
  reply: string
  displayId: string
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
  if (!id) throw new Error('wallitor:invalidDir')
  return id
}
