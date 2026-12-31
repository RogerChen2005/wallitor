import runtime from './frame.js?raw'
import { channelList, type Snapshots, type HtmlDocument } from './wallpaperApi'
import type { PlaybackReason } from './autoPause'
import type { LayoutEvent } from '@/ts/playback'
import { projectFolder } from '@/ts/library'
import { projectDocument } from './project'
import {
  drawsCustomTrail,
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
<script data-fps="${fps}" data-params="${encodeURIComponent(JSON.stringify(params))}" data-channels="${channelList}">${runtime}</script>`
}

export function htmlSurface(
  data: ArrayBuffer,
  fps = 0,
  initial?: WallpaperParams,
  entry = '',
  api?: HtmlDocument['api']
) {
  const project = !!projectFolder(entry)
  const source = project
    ? projectDocument(data)
    : new TextDecoder('utf-8', { fatal: true }).decode(data)
  let frame = document.createElement('iframe')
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
  let port: MessagePort | undefined
  let disconnected = false
  let replacing = false
  let reason: PlaybackReason = 'playing'
  let actual: number | null = null
  let measuredAt = 0
  // Preview positions are local pointer events, never desktop samples.
  // Keep one-shot reads separate from subscriptions and old custom trails.
  let previewPointer = false
  let watchingPointer = false
  let previewPoint: { x: number; y: number } | null = null
  function publishPreviewPoint() {
    const status = !previewPointer ? 'denied' : reason !== 'playing' ? 'paused' : 'ready'
    deliver({ cursor: { status, value: status === 'ready' ? previewPoint : null } })
  }
  function connect(next?: MessagePort) {
    if (!next || port || disconnected) return
    port = next
    if (!api?.demand) return
    next.onmessage = ({ data }) => {
      if (disconnected || port !== next || !data) return
      if (data.type === 'wallitor:demand') {
        if (nativeInputs) return api.demand?.(data.watch, data.once)
        const { watch, once } = data
        if (!Array.isArray(watch) || !Array.isArray(once)) return
        const first = !watchingPointer && watch.includes('cursor')
        watchingPointer = watch.includes('cursor')
        if (first || once.includes('cursor')) publishPreviewPoint()
        api.demand?.(
          watch.filter((key) => key !== 'cursor'),
          once.filter((key) => key !== 'cursor')
        )
      } else if (data.type === 'wallitor:rate' && Number.isFinite(data.actual)) {
        measuredAt = performance.now()
        actual = data.actual
      }
    }
  }
  function disconnect() {
    disconnected = true
    api?.close()
    port?.close()
    port = undefined
  }
  const nativeInputs = !!api?.desktop
  function deliver(snapshots: Snapshots | null) {
    port?.postMessage({ type: 'wallitor:api', detail: snapshots })
    // Old wallpapers get private events backed by the very same Rust grant.
    // The browser clones each message separately, so an old listener can
    // neither mutate a v1 snapshot nor authorize itself via wallpaper options.
    if (!nativeInputs || !port) return
    for (const name of ['trail', 'cursor', 'layout']) {
      const sample = snapshots?.[name]
      if (snapshots && !sample) continue
      if (sample?.status === 'paused' && name !== 'cursor') continue
      const detail = sample?.status === 'ready' ? sample.value : null
      if (name === 'trail' && (detail as TrailOptions | null)?.opacity === 0) sendTrail(null)
      else port.postMessage({ type: 'wallitor:' + name, detail })
    }
  }
  let trail: TrailOptions | null = null
  let layout: LayoutEvent | null = null
  let zoom = 1
  let anchorX = 0.5
  let anchorY = 0.5
  function sendTrail(detail: TrailOptions | null) {
    port?.postMessage({ type: 'wallitor:trail', detail })
  }
  // Keep playback and layout events in FIFO order on the original port.
  function sendPlayback(type: 'wallitor:pause' | 'wallitor:resume') {
    if (port) port.postMessage({ type })
    else if (!disconnected) frame.contentWindow?.postMessage(type, '*')
  }
  function sendParams() {
    if (port) port.postMessage({ type: 'wallitor:params', detail: params })
    else if (!disconnected)
      frame.contentWindow?.postMessage({ type: 'wallitor:params', params }, '*')
    dirty = false
  }
  function sendFps() {
    if (port) port.postMessage({ type: 'wallitor:fps', detail: fps })
    else if (!disconnected) frame.contentWindow?.postMessage({ type: 'wallitor:fps', fps }, '*')
  }
  frame.srcdoc =
    prelude(Number(fps), params, project) + source.replace(/^\s*<!doctype html\s*>/i, '')
  let controller = new AbortController()

  return {
    paused: false,
    nativeInputs,
    get failed() {
      return disconnected
    },
    prepare(container: HTMLElement = document.body) {
      return new Promise<void>((resolve, reject) => {
        let loaded = false
        frame.onload = () => {
          if (loaded) disconnect()
          loaded = true
        }
        const aborted = () => reject(new Error('wallitor:playerClosed'))
        controller.signal.addEventListener('abort', aborted, { once: true })
        window.addEventListener(
          'message',
          (event) => {
            if (
              !frame.contentWindow ||
              event.source !== frame.contentWindow ||
              event.origin !== 'null'
            )
              return
            if (event.data === 'wallitor:port') {
              connect(event.ports?.[0])
              return
            }
            if (event.data === 'wallitor:ready') {
              ready = true
              if (trail) sendTrail(trail)
              if (dirty) sendParams()
              resolve()
            } else if (event.data === 'wallitor:failed') reject(new Error('wallitor:scriptFailed'))
            else return
            controller.signal.removeEventListener('abort', aborted)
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
    startApi() {
      if (!port) return api?.close()
      void api?.start(
        deliver,
        this.paused,
        async () => {
          // Destroy any JS references to previously delivered data. Reusing
          // the original srcdoc keeps the exact bytes bound to the Rust session
          // even if the project was edited on disk after initial verification.
          const container = frame.parentElement
          if (!container || disconnected) throw new Error('wallitor:playerClosed')
          const fresh = frame.cloneNode(false) as HTMLIFrameElement
          actual = null
          frame.onload = null
          port?.close()
          port = undefined
          watchingPointer = false
          previewPoint = null
          frame.remove()
          frame = fresh
          ready = false
          dirty = true
          replacing = true
          controller = new AbortController()
          const timeout = setTimeout(() => controller.abort(), 10000)
          try {
            await this.prepare(container)
            if (!port || disconnected) throw new Error('wallitor:playerClosed')
            sendFps()
            if (this.paused) sendPlayback('wallitor:pause')
            else if (layout) this.setLayout(layout)
          } catch (error) {
            this.dispose()
            throw error
          } finally {
            clearTimeout(timeout)
            replacing = false
          }
        },
        () => ({
          reason,
          target: fps,
          actual: actual !== null && performance.now() - measuredAt < 1800 ? actual : null
        }),
        () => ({ frame, zoom, x: anchorX, y: anchorY })
      )
    },
    refreshApi() {
      api?.refresh()
    },
    deliver,
    get cursorReady() {
      return !!port || (replacing && !disconnected)
    },
    setLayout(detail: LayoutEvent | null) {
      if (nativeInputs || (this.paused && detail)) return
      layout = detail
      port?.postMessage({ type: 'wallitor:layout', detail })
    },
    moveCursor(point: [number, number] | null) {
      if (nativeInputs || !port || !previewPointer || this.paused) return
      if (point && !point.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) return
      // Undo scale() around transform-origin so the wallpaper can draw at
      // detail.x * innerWidth, detail.y * innerHeight even when zoomed.
      const detail = point && {
        x: anchorX + (point[0] - anchorX) / zoom,
        y: anchorY + (point[1] - anchorY) / zoom
      }
      previewPoint = detail
      if (watchingPointer) publishPreviewPoint()
      if (trail) port.postMessage({ type: 'wallitor:cursor', detail })
    },
    setOptions(options: Required<Personalization>) {
      Object.assign(frame.style, wallpaperStyle(options))
      zoom = options.zoom
      anchorX = options.x / 100
      anchorY = options.y / 100
      api?.refresh()
      // Snapshot the plain fields even if the Vue preview uses a reactive proxy.
      const nextTrail = drawsCustomTrail(options.trail) ? { ...options.trail } : null
      if (!nativeInputs && JSON.stringify(nextTrail) !== JSON.stringify(trail)) {
        trail = nextTrail
        sendTrail(trail)
      }
      const allowed = options.pointer || !!nextTrail
      if (!nativeInputs && previewPointer !== allowed) {
        previewPointer = allowed
        previewPoint = null
        if (watchingPointer || !allowed) publishPreviewPoint()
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
      sendFps()
      if (this.paused) {
        port?.postMessage({ type: 'wallitor:metrics' })
        api?.refresh(true)
      }
    },
    pause(next: PlaybackReason = 'unknown') {
      if (this.paused && reason === next) return
      const wasPaused = this.paused
      reason = next
      actual = null
      this.paused = true
      previewPoint = null
      if (watchingPointer) publishPreviewPoint()
      api?.refresh(true)
      if (!wasPaused) sendPlayback('wallitor:pause')
      else port?.postMessage({ type: 'wallitor:metrics' })
    },
    async play() {
      this.paused = false
      reason = 'playing'
      if (watchingPointer) publishPreviewPoint()
      api?.refresh(false)
      sendPlayback('wallitor:resume')
    },
    dispose() {
      if (trail) sendTrail(null)
      disconnect()
      frame.onload = null
      ready = false
      controller.abort()
      frame.remove()
    }
  }
}
