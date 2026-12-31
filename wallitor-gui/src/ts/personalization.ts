import { convertFileSrc } from '@tauri-apps/api/core'

export interface TrailOptions {
  kind: 'off' | 'light' | 'stars' | 'fireflies' | 'custom'
  color: string
  duration: number
  opacity: number
  count: number
}

// Previously, enabling a visible custom trail was the only pointer grant.
// It still grants access while in use, without persisting a new permission.
export function drawsCustomTrail(trail: TrailOptions) {
  return trail.kind === 'custom' && trail.opacity > 0
}

export type WallpaperParams = Record<string, number | string | boolean>

export interface Personalization {
  icon_mode?: 'off' | 'dim' | 'custom'
  sync_displays?: boolean
  pointer?: boolean
  volume?: number
  speed?: number
  fit?: 'cover' | 'contain' | 'fill' | 'none'
  zoom?: number
  x?: number
  y?: number
  trail?: TrailOptions
  params?: WallpaperParams
}

function clamp(value: number | undefined, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(value, max))
    : fallback
}

// Only flat values cross into a wallpaper's sandbox. Keep limits aligned with
// the native importer even when a portable config has been edited externally.
export function normalizeParams(input?: WallpaperParams): WallpaperParams {
  const params: WallpaperParams = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return params
  let count = 0
  for (const [key, value] of Object.entries(input)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key) || key === 'constructor' || key === 'prototype')
      continue
    if (
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      (typeof value === 'string' && value.length <= 256)
    ) {
      params[key] = value
      if (++count === 64) break
    }
  }
  return params
}

export function normalizePersonalization(input?: Personalization): Required<Personalization> {
  const { volume, speed, fit, zoom, x, y, trail, params } = input ?? {}
  const kind = trail?.kind
  return {
    icon_mode:
      input?.icon_mode === 'custom' || input?.icon_mode === 'dim' ? input.icon_mode : 'off',
    sync_displays: input?.sync_displays === true,
    pointer: input?.pointer === true,
    volume: clamp(volume, 0, 100, 100),
    speed: clamp(speed, 0.25, 4, 1),
    fit: fit === 'contain' || fit === 'fill' || fit === 'none' ? fit : 'cover',
    zoom: clamp(zoom, 1, 3, 1),
    x: clamp(x, 0, 100, 50),
    y: clamp(y, 0, 100, 50),
    trail: {
      kind:
        kind === 'light' || kind === 'stars' || kind === 'fireflies' || kind === 'custom'
          ? kind
          : 'off',
      color:
        typeof trail?.color === 'string' && /^#[0-9a-f]{6}$/i.test(trail.color)
          ? trail.color
          : '#70caff',
      duration: Math.round(clamp(trail?.duration, 100, 1500, 420)),
      opacity: clamp(trail?.opacity, 0, 100, 80),
      count: Math.round(clamp(trail?.count, 4, 64, 16))
    },
    params: normalizeParams(params)
  }
}

export function wallpaperStyle({ fit, zoom, x, y }: Required<Personalization>) {
  const anchor = `${x}% ${y}%`
  return {
    objectFit: fit,
    objectPosition: anchor,
    transformOrigin: anchor,
    transform: zoom === 1 ? 'none' : `scale(${zoom})`
  }
}

// Only the library ID goes over the wire. A single hex segment also works
// for pre-existing portable libraries with non-ASCII directory names.
export function videoUrl(id: string) {
  const bytes = new TextEncoder().encode(id)
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return convertFileSrc(key, 'wallitor-video')
}
