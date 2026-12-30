import type { Personalization } from './personalization'

export interface WallpaperProperty {
  label: string
  type: 'range' | 'toggle' | 'select' | 'color'
  default: number | boolean | string
  min?: number
  max?: number
  step?: number
  options?: string[]
}
export interface wpConfig {
  project_files?: string[]
  folder?: string
  properties?: Record<string, WallpaperProperty>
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
export interface Option extends Personalization {
  mute: boolean
}
export interface Cell {
  cover?: string
  img: string
  path: string
  config: wpConfig
}

export interface Resource {
  'config.json': string
  [filename: string]: string
}

export interface ResourceDir {
  configs?: Record<string, wpConfig>
  unreadable?: number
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
  mode?: 'sequential' | 'shuffle' | 'schedule'
  times?: Record<string, string>
  ids: string[]
  interval: number
  enabled: boolean
}

export type Language = 'zh-CN' | 'en'
export type LibraryLayout = 'comfortable' | 'compact' | 'list'
export type LibrarySort = 'newest' | 'oldest' | 'name'

export type PlaybackLayout = Record<string, { id: string; mute: boolean }>

export interface Settings {
  desktop_backend?: import('./playback').DesktopBackend
  silent_update?: boolean
  shortcuts?: Partial<Record<'pause' | 'mute' | 'next' | 'open', string>>
  language: Language
  title_bar: 'win' | 'mac'
  ui_font: string
  library_layout: LibraryLayout
  library_sort: LibrarySort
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
