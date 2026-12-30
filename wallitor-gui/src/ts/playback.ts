import type { Personalization } from './personalization'

export const PLAYER = 'wallitor_video_playback'
export const OPTIONS = 'wallitor:options'
export const SWITCH = 'wallitor:switch'
export const REPOSITION = 'wallitor:reposition'
export const PING = 'wallitor:ping'
export const AUTO_PAUSE = 'wallitor:auto-pause'
export const PAUSE_STATUS = 'wallitor:pause-status'
export const DESKTOP_STATUS = 'wallitor:desktop-status'
export type DesktopBackend = 'auto' | 'workerw' | 'progman'
export interface DesktopStatus {
  backend: 'workerw' | 'progman' | 'unknown'
  attached: boolean
  possibleOcclusion: boolean
}
export interface DesktopUpdate {
  displayId: string
  reply: string
  status: DesktopStatus
}
export const TIMEOUT = 30_000

interface WindowConditions {
  maximized: boolean
  fullscreen: boolean
}

export interface WindowCoverage extends WindowConditions {
  mixed?: boolean
  sources?: CoverageSource[]
}

export interface CoverageSource {
  display: string
  kind: 'maximized' | 'fullscreen'
  pid: number
  title: string
  program: string
  class: string
}

export interface PauseState {
  manual?: boolean
  battery: boolean
  maximized: boolean
  fullscreen: boolean
  sources: CoverageSource[]
}

export interface PauseUpdate {
  displayId: string
  reply: string
  state: PauseState | null
}

export interface PausePolicy extends WindowConditions {
  battery: boolean
  fps: number
  // Temporary overrides. Do not write them to settings or wallpaper metadata.
  manual?: boolean
  muteAll?: boolean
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
  backend?: DesktopBackend
  reply: string
  displayId: string
  id: string
  filename: string
  kind: 'video' | 'html'
  mute: boolean
  option?: Personalization
  autoPause: PausePolicy
  deadline: number
}

export interface OptionsUpdate {
  id: string
  option: Personalization
}

export interface PlaybackResult {
  error?: string
  unhealthy?: boolean
}

export function wallpaperId(path: string): string {
  const id = path.split(/[\\/]/).pop()
  if (!id) throw new Error('wallitor:invalidDir')
  return id
}
