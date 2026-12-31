// Generated from wallpaper_api/catalog.rs. Run pnpm api:generate.
/** Wallitor HTML API v1. Wallitor 1.4.0+. Read-only snapshots provided by Rust. */
export {}

type Rect = Readonly<{ x: number, y: number, width: number, height: number }>
type Signal = readonly [number, number, number, number, number, number, number, number]
type Spectrum = readonly [...Signal, ...Signal, ...Signal, ...Signal]

export interface WallitorChannels {
  readonly clock: Readonly<{ unixMs: number }>
  readonly params: Readonly<Record<string, string | number | boolean>>
  readonly playback: Readonly<{ paused: boolean }>
  readonly 'playback.reason': 'playing' | 'manual' | 'fullscreen' | 'maximized' | 'battery' | 'unknown'
  readonly 'playback.fps': Readonly<{ target: number, actual: number | null }>
  readonly 'playback.viewport': Readonly<{ width: number, height: number, scaleFactor: number, zoom: number, visibleRect: Rect }>
  readonly layout: Readonly<{ viewport: Rect, timeOrigin: number, occupiedAreas: readonly Rect[] }>
  readonly cursor: Readonly<{ x: number, y: number }> | null
  readonly trail: Readonly<{ kind: 'custom', color: string, duration: number, opacity: number, count: number }>
  readonly 'system.theme': 'light' | 'dark'
  readonly 'system.language': string
  readonly 'system.load': Readonly<{ cpu: number, memory: number }>
  readonly 'system.power': Readonly<{ source: 'ac' | 'battery' | 'unknown', battery: number | null }>
  readonly 'audio.spectrum': Readonly<{ bands: Spectrum, level: number }>
  readonly 'desktop.icons': readonly Rect[]
  readonly 'system.accentColor': string
  readonly 'system.timeFormat': '12h' | '24h'
  readonly 'system.accessibility': Readonly<{ highContrast: boolean, reducedMotion: boolean }>
  readonly 'system.uptime': Readonly<{ seconds: number }>
  readonly 'display.workArea': Rect
  readonly 'audio.beat': Readonly<{ strength: number, bass: number }>
}
type Channel = keyof WallitorChannels
export type Snapshot<K extends Channel> =
  | Readonly<{ status: 'ready', value: WallitorChannels[K] }>
  | Readonly<{ status: 'pending' | 'denied' | 'unavailable' | 'paused' | 'unsupported', value: null }>

export interface WallitorAPI {
  readonly apiVersion: 1
  readonly get: <K extends Channel>(key: K) => Snapshot<K>
  readonly subscribe: <K extends Channel>(key: K, callback: (data: Snapshot<K>) => void) => () => void
}
declare global {
  interface Window {
    readonly wallitor?: WallitorAPI
  }
}
