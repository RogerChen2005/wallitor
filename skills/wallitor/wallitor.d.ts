/** Wallitor HTML API v1. Wallitor 1.4.0+. Read-only snapshots provided by Rust. */
export {}

type Rect = Readonly<{ x: number, y: number, width: number, height: number }>
type Signal = readonly [number, number, number, number, number, number, number, number]
type Spectrum = readonly [...Signal, ...Signal, ...Signal, ...Signal]

export interface WallitorChannels {
  readonly clock: Readonly<{ unixMs: number }>
  readonly params: Readonly<Record<string, string | number | boolean>>
  readonly playback: Readonly<{ paused: boolean }>
  readonly 'system.theme': 'light' | 'dark'
  readonly 'system.language': string
  readonly 'system.load': Readonly<{ cpu: number, memory: number }>
  readonly 'system.power': Readonly<{ source: 'ac' | 'battery' | 'unknown', battery: number | null }>
  readonly 'audio.spectrum': Readonly<{ bands: Spectrum, level: number }>
  readonly 'desktop.icons': readonly Rect[]
  readonly layout: Readonly<{ viewport: Rect, timeOrigin: number, occupiedAreas: readonly Rect[] }>
  readonly cursor: Readonly<{ x: number, y: number }> | null
  readonly trail: Readonly<{
    kind: 'custom', color: string, duration: number, opacity: number, count: number
  }>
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
