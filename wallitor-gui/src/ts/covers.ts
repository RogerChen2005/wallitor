import { invoke } from '@tauri-apps/api/core'
import { wallpaperId } from './playback'
import { videoUrl } from './personalization'
import type { Cell } from './types'

// Share work between tiles, the inspector and the display map. Bound concurrent
// decoders, especially when scrolling through a large library of videos.
const pending = new WeakMap<Cell, Promise<void>>()
const retired = new WeakSet<Cell>()
const waiting: Array<() => void> = []
let slots = 3

async function thumbnail(frame: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, 480 / width, 320 / height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw Error('canvas')
  context.drawImage(frame, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('thumbnail'))), 'image/jpeg', 0.86)
  )
}

async function capture(id: string, cell: Cell) {
  const entryPoint = cell.config.info.entry_point
  const video = document.createElement('video')
  video.crossOrigin = 'anonymous'
  video.muted = true
  video.preload = 'auto'
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('preview timeout')), 10000)
      video.onerror = () => {
        clearTimeout(timeout)
        reject(Error('codec'))
      }
      video.onloadedmetadata = () => {
        if (video.duration > 1) video.currentTime = Math.min(4, video.duration * 0.15)
      }
      video.onloadeddata = () => {
        if (!video.seeking) {
          clearTimeout(timeout)
          resolve()
        }
      }
      video.onseeked = () => {
        clearTimeout(timeout)
        resolve()
      }
      video.src = videoUrl(id)
    })
    const blob = await thumbnail(video, video.videoWidth, video.videoHeight)
    const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()))
    if (!retired.has(cell))
      await invoke('save_video_cover', { id, entryPoint, bytes }).catch(() => {})
    return blob
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

async function generate(cell: Cell) {
  if (slots > 0) slots--
  else await new Promise<void>((resolve) => waiting.push(resolve))
  try {
    if (retired.has(cell) || cell.img) return
    const id = wallpaperId(cell.path)
    const video = cell.config.info.media_type !== 'html'
    if (!cell.cover && !video) return
    // The native reader prefers a user cover and falls back to the video cache.
    const bytes = await invoke<ArrayBuffer>('get_thumbnail', { id })
    if (retired.has(cell)) return
    let blob: Blob
    if (bytes.byteLength) {
      blob = new Blob([bytes])
      if (bytes.byteLength > 160000) {
        const image = await createImageBitmap(blob)
        try {
          blob = await thumbnail(image, image.width, image.height)
        } finally {
          image.close()
        }
      }
    } else if (video) blob = await capture(id, cell)
    else return
    if (!retired.has(cell)) cell.img = URL.createObjectURL(blob)
  } finally {
    const next = waiting.shift()
    if (next) next()
    else slots++
  }
}

export function loadCover(cell: Cell) {
  if (!pending.has(cell))
    pending.set(
      cell,
      generate(cell).catch(() => {
        // Retry only when a tile or preview requests this cover again.
        pending.delete(cell)
      })
    )
  return pending.get(cell)
}

export function releaseCovers(items: Cell[]) {
  for (const item of items) {
    retired.add(item)
    if (item.img) URL.revokeObjectURL(item.img)
  }
}
