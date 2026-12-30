import runtime from './frame.js?raw'
import type { LayoutEvent } from '@/ts/playback'
import { projectFolder } from '@/ts/library'
import { projectDocument } from './project'
import {
  normalizeParams,
  wallpaperStyle,
  type TrailOptions,
  type WallpaperParams,
  type Personalization
} from '@/ts/personalization'

// No network or IPC in the opaque child. A project creates its own object
// URLs, scoped to the lifetime of this document.
function prelude(fps: number, params: WallpaperParams, project: boolean) {
  const assets = project ? 'blob:' : ''
  return `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'unsafe-inline' ${assets}; style-src 'unsafe-inline' ${assets}; img-src data: blob:; font-src data: ${assets}; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'">
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}</style>
<script data-fps="${fps}" data-params="${encodeURIComponent(JSON.stringify(params))}">${runtime}</script>`
}

export function htmlSurface(data: ArrayBuffer, fps = 0, initial?: WallpaperParams, entry = '') {
  const project = !!projectFolder(entry)
  const source = project
    ? projectDocument(data)
    : new TextDecoder('utf-8', { fatal: true }).decode(data)
  const frame = document.createElement('iframe')
  frame.sandbox.add('allow-scripts')
  frame.allow = [
    'camera',
    'microphone',
    'geolocation',
    'display-capture',
    'clipboard-read',
    'clipboard-write',
    'fullscreen',
    'payment',
    'usb',
    'serial',
    'hid',
    'autoplay'
  ]
    .map((feature) => `${feature} 'none'`)
    .join('; ')
  frame.referrerPolicy = 'no-referrer'
  frame.tabIndex = -1
  Object.assign(frame.style, {
    opacity: '0',
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    border: '0'
  })
  let params = normalizeParams(initial)
  let ready = false
  let dirty = false
  // The port belongs to the original sandbox document. A replacement page
  // in the same iframe must never inherit a stream of pointer positions.
  let cursor: MessagePort | undefined
  let trail: TrailOptions | null = null
  let zoom = 1
  let anchorX = 0.5
  let anchorY = 0.5
  function sendTrail(detail: TrailOptions | null) {
    cursor?.postMessage({ type: 'wallitor:trail', detail })
  }
  // Keep playback and layout events in FIFO order on the original port.
  function sendPlayback(type: 'wallitor:pause' | 'wallitor:resume') {
    if (cursor) cursor.postMessage({ type })
    else frame.contentWindow?.postMessage(type, '*')
  }
  function sendParams() {
    frame.contentWindow?.postMessage({ type: 'wallitor:params', params }, '*')
    dirty = false
  }
  frame.srcdoc =
    prelude(Number(fps), params, project) + source.replace(/^\s*<!doctype html\s*>/i, '')
  const controller = new AbortController()

  return {
    paused: false,
    prepare(container: HTMLElement = document.body) {
      return new Promise<void>((resolve, reject) => {
        window.addEventListener(
          'message',
          (event) => {
            if (
              !frame.contentWindow ||
              event.source !== frame.contentWindow ||
              event.origin !== 'null'
            )
              return
            if (event.data === 'wallitor:ready') {
              ready = true
              cursor = event.ports?.[0]
              if (trail) sendTrail(trail)
              if (dirty) sendParams()
              resolve()
            } else if (event.data === 'wallitor:failed') reject(new Error('wallitor:scriptFailed'))
            else return
            controller.abort()
          },
          { signal: controller.signal }
        )
        container.append(frame)
      })
    },
    show() {
      frame.style.opacity = '1'
    },
    get cursorReady() {
      return !!cursor
    },
    setLayout(detail: LayoutEvent | null) {
      if (this.paused && detail) return
      cursor?.postMessage({ type: 'wallitor:layout', detail })
    },
    moveCursor(point: [number, number] | null) {
      if (!cursor || !trail || this.paused) return
      if (point && !point.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) return
      // Undo scale() around transform-origin so the wallpaper can draw at
      // detail.x * innerWidth, detail.y * innerHeight even when zoomed.
      const detail = point && {
        x: anchorX + (point[0] - anchorX) / zoom,
        y: anchorY + (point[1] - anchorY) / zoom
      }
      cursor.postMessage({ type: 'wallitor:cursor', detail })
    },
    setOptions(options: Required<Personalization>) {
      Object.assign(frame.style, wallpaperStyle(options))
      zoom = options.zoom
      anchorX = options.x / 100
      anchorY = options.y / 100
      // Snapshot the plain fields even if the Vue preview uses a reactive proxy.
      const nextTrail =
        options.trail.kind === 'custom' && options.trail.opacity > 0 ? { ...options.trail } : null
      if (JSON.stringify(nextTrail) !== JSON.stringify(trail)) {
        trail = nextTrail
        sendTrail(trail)
      }
      const next = normalizeParams(options.params)
      if (JSON.stringify(params) === JSON.stringify(next)) return
      params = next
      // A preview can be edited before the iframe's runtime is listening.
      if (ready) sendParams()
      else dirty = true
    },
    setFps(next: number) {
      if (fps === next) return
      fps = next
      frame.contentWindow?.postMessage({ type: 'wallitor:fps', fps }, '*')
    },
    pause() {
      this.paused = true
      sendPlayback('wallitor:pause')
    },
    async play() {
      this.paused = false
      sendPlayback('wallitor:resume')
    },
    dispose() {
      if (trail) sendTrail(null)
      cursor?.close()
      cursor = undefined
      ready = false
      controller.abort()
      frame.remove()
    }
  }
}
