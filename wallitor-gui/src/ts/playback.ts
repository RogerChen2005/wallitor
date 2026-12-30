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
  scene?: Scene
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
  filename: string
  option: Personalization
}

export interface Area {
  x: number
  y: number
  width: number
  height: number
}
export interface Scene {
  viewport: Area
  timeOrigin: number
}
export interface LayoutEvent extends Scene {
  occupiedAreas: Area[]
}

// One time origin per app session. Gaps and negative display coordinates
// are part of the scene. Device names never cross the sandbox boundary.
export function displayScene(displays: Display[], id: string, timeOrigin: number): Scene {
  const screen = displays.find((d) => d.id === id)
  const viewport = { x: 0, y: 0, width: 1, height: 1 }
  if (!screen || displays.length < 2) return { viewport, timeOrigin }
  const x = Math.min(...displays.map((d) => d.x))
  const y = Math.min(...displays.map((d) => d.y))
  const w = Math.max(...displays.map((d) => d.x + d.width)) - x
  const h = Math.max(...displays.map((d) => d.y + d.height)) - y
  if (w <= 0 || h <= 0) return { viewport, timeOrigin }
  return {
    timeOrigin,
    viewport: {
      x: (screen.x - x) / w,
      y: (screen.y - y) / h,
      width: screen.width / w,
      height: screen.height / h
    }
  }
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
