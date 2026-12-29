export interface wpConfig {
  favorite?: boolean
  tags?: string[]
  name: string
  info: Info
  option: Option
}
type WallpaperType = 'video' | 'Video' | 'html'
export interface Info {
  media_type: WallpaperType
  description: string
  created: number
  entry_point: string
}
export interface Option {
  mute: boolean
}
export interface Cell {
  img: string
  path: string
  config: wpConfig
}

export interface Resource {
  'config.json': string
  [filename: string]: string
}

export interface ResourceDir {
  files: {
    [resId: string]: Resource
  }
}

export interface WallpaperSample {
  file: string
  title: string
  description: string
  cover: string
}

export interface AddInfo {
  tags?: string[]
  name: string
  preview: string
  media: string
  sample?: boolean
  description: string
}

export interface EditInfo {
  tags?: string[]
  path: string
  name: string
  preview: string
  description: string
  mute: boolean
}

export interface RotationQueue {
  ids: string[]
  interval: number
  enabled: boolean
}

export type Language = 'zh-CN' | 'en'

export type PlaybackLayout = Record<string, { id: string; mute: boolean }>

export interface Settings {
  language: Language
  title_bar: 'win' | 'mac'
  auto_start: boolean
  restore_wallpapers: boolean
  last_playback: PlaybackLayout
  check_updates: boolean
  auto_pause: boolean
  pause_fullscreen: boolean
  pause_battery: boolean
  pause_exceptions: string[]
  fps_limit: number
  queues: Record<string, RotationQueue>
  version: string
}
