import { AutoPause, type PauseSurface } from './autoPause'
import { htmlSurface } from './html'
import type { HtmlDocument } from './wallpaperApi'
import { VideoFrames } from './videoFrames'
import { TrailRenderer } from './trail'
import { DesktopLayout, type LayoutReader, type PublishLayout } from './desktopLayout'
import { normalizePersonalization, type Personalization } from '@/ts/personalization'
import type {
  PausePolicy,
  PauseUpdate,
  PlaybackRequest,
  Scene,
  PowerStatus,
  WindowCoverage
} from '@/ts/playback'

const formats: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  ts: 'video/mp2t',
  flv: 'video/x-flv'
}

interface Surface extends PauseSurface {
  readonly failed?: boolean
  prepare(): Promise<void>
  show(): void
  setMuted?(mute: boolean): void
  setFps(fps: number): void
  setOptions(options: Required<Personalization>): void
  readonly cursorReady?: boolean
  readonly nativeInputs?: boolean
  startApi?(): void
  refreshApi?(): void
  setLayout?: PublishLayout
  moveCursor?(point: [number, number] | null): void
  dispose(): void
}

function videoSurface(data: ArrayBuffer | string, request: PlaybackRequest): Surface {
  const extension = request.filename.split('.').pop()!.toLowerCase()
  const video = document.createElement('video')
  const frames = new VideoFrames(video)
  let disposed = false
  let fps = 0
  video.loop = true
  video.muted = true
  if (typeof data === 'string') {
    video.crossOrigin = 'anonymous'
    video.src = data
  } else {
    video.src = URL.createObjectURL(new Blob([data], { type: formats[extension] }))
  }
  return {
    get failed() {
      // A later Range read or decode can fail after play() has resolved.
      return !!video.error
    },
    get paused() {
      return video.paused
    },
    async play() {
      await video.play()
      if (!disposed && !video.paused) frames.setFps(fps)
    },
    pause() {
      video.pause()
      // The paused video already holds a still frame. Don't also retain a
      // full-screen canvas on every covered monitor while the user is away.
      frames.dispose()
    },
    setFps(value) {
      fps = value
      if (!video.paused) frames.setFps(fps)
    },
    setOptions(options) {
      video.playbackRate = options.speed
      video.volume = options.volume / 100
      frames.setLayout(options)
    },
    async prepare() {
      await video.play().catch(() => {
        throw new Error('wallitor:videoFailed')
      })
      if (!video.videoWidth || !video.videoHeight) throw new Error('wallitor:noVideo')
    },
    show() {
      document.body.append(video)
    },
    setMuted(mute) {
      video.muted = mute
    },
    dispose() {
      disposed = true
      frames.dispose()
      video.pause()
      if (typeof data !== 'string') URL.revokeObjectURL(video.src)
      video.removeAttribute('src')
      video.load()
      video.remove()
    }
  }
}

export class WallpaperPlayer {
  private current?: Surface
  private currentId?: string
  private options = normalizePersonalization()
  private pending?: { id: string; filename: string; options: Required<Personalization> }
  private filename?: string
  private layout?: DesktopLayout
  private scene?: Scene
  private trail?: TrailRenderer
  private trailFps = 0
  private fps = 0
  private paused = false
  private autoPause?: AutoPause
  private cancelPending?: () => void
  private muted = true
  private muteAll = false
  private awaitingDecision = false

  constructor(
    private readonly readMedia: (
      id: string,
      kind: PlaybackRequest['kind'],
      filename: string
    ) => Promise<ArrayBuffer | string | HtmlDocument>,
    private readonly getCoverage: (policy: Omit<PausePolicy, 'fps'>) => Promise<WindowCoverage>,
    private readonly getPower: () => Promise<PowerStatus>,
    private readonly notify?: (update: PauseUpdate) => void,
    private readonly sampleCursor?: (fps: number) => void,
    private readonly readLayout?: LayoutReader
  ) {}

  get healthy() {
    return !!this.current && !this.current.failed && !!this.autoPause?.healthy
  }

  setOptions(id: string, option: Personalization, filename: string) {
    if (!filename) return
    const options = normalizePersonalization(option)
    if (this.pending?.id === id && this.pending.filename === filename)
      this.pending.options = options
    if (!this.current || this.currentId !== id || filename !== this.filename) return
    this.options = options
    this.current.setOptions(options)
    this.configureLayout()
    this.configureTrail()
  }

  setScene(scene: Scene) {
    this.scene = scene
    this.current?.refreshApi?.()
    this.configureLayout()
  }

  private configureLayout() {
    const surface = this.current
    if (
      !surface ||
      !this.readLayout ||
      this.awaitingDecision ||
      (surface.nativeInputs
        ? this.options.icon_mode !== 'dim'
        : this.options.icon_mode === 'off' && !this.options.sync_displays)
    ) {
      this.layout?.clear()
      this.layout = undefined
      return
    }
    this.layout ??= new DesktopLayout(
      document.body,
      this.readLayout,
      surface.nativeInputs ? undefined : surface.setLayout?.bind(surface)
    )
    this.layout.configure(this.options, this.scene, this.paused)
  }

  private configureTrail() {
    const { trail } = this.options
    const custom = trail.kind === 'custom'
    const enabled =
      this.current &&
      !this.paused &&
      trail.kind !== 'off' &&
      trail.opacity > 0 &&
      (!custom || (!this.current.nativeInputs && this.current.cursorReady))
    const fps = enabled ? Math.min(this.fps || 30, 30) : 0
    if (enabled && !custom) {
      this.trail ??= new TrailRenderer(document.body)
      this.trail.configure(trail, fps)
    } else {
      this.trail?.clear()
      this.trail = undefined
    }
    if (fps === this.trailFps) return
    this.trailFps = fps
    this.sampleCursor?.(fps)
  }

  moveCursor(point: [number, number] | null) {
    if (!this.trailFps) return
    if (this.options.trail.kind === 'custom') return this.current?.moveCursor?.(point)
    if (point) this.trail?.move(...point)
    else this.trail?.clear()
  }

  setAutoPause(policy: PausePolicy) {
    this.fps = policy.fps
    this.muteAll = !!policy.muteAll
    this.current?.setFps(policy.fps)
    this.autoPause?.setPolicy(policy)
    this.syncMute()
    this.configureTrail()
  }

  refreshCoverage() {
    this.moveCursor(null)
    this.autoPause?.refresh()
  }

  setMuted(mute: boolean) {
    this.muted = mute
    this.syncMute()
  }

  private syncMute() {
    this.current?.setMuted?.(this.awaitingDecision || this.muted || this.muteAll)
  }

  async switchTo(request: PlaybackRequest) {
    const { id, deadline } = request
    this.cancelPending?.()
    const timeout = new Error('wallitor:loadTimeout')
    const closed = new Error('wallitor:playerClosed')
    let reject!: (error: Error) => void
    const interrupted = new Promise<never>((_, fail) => {
      reject = fail
    })
    const cancel = () => reject(closed)
    const pending = {
      id,
      filename: request.filename,
      options: normalizePersonalization(request.option)
    }
    this.pending = pending
    this.cancelPending = cancel
    const timer = setTimeout(() => reject(timeout), Math.max(0, deadline - Date.now()))
    const checkCurrent = () => {
      // A read or decoder can finish in the same turn as cancellation.
      if (this.cancelPending !== cancel) throw closed
      if (Date.now() >= deadline) throw timeout
    }
    let next: Surface | undefined
    let loading: Promise<ArrayBuffer | string | HtmlDocument> | undefined
    try {
      checkCurrent()
      loading = this.readMedia(id, request.kind, request.filename)
      const media = await Promise.race([loading, interrupted])
      const data = typeof media === 'object' && 'api' in media ? media.data : media
      checkCurrent()
      if (typeof data !== 'string' && !data.byteLength) throw new Error('wallitor:emptyFile')
      if (request.kind === 'html') {
        if (typeof data === 'string') throw new Error('wallitor:mismatch')
        const api = typeof media === 'object' && 'api' in media ? media.api : undefined
        next = htmlSurface(
          data,
          request.autoPause.fps,
          pending.options.params,
          request.filename,
          api
        )
      } else {
        next = videoSurface(data, request)
      }
      // Keep the current wallpaper and its pause policy alive until the
      // candidate has started playback or acknowledged its first frame.
      await Promise.race([next.prepare(), interrupted])
      checkCurrent()
      if (next.failed) throw new Error('wallitor:videoFailed')
      next.setOptions(pending.options)
      next.show()
      next.setFps(request.autoPause.fps)
    } catch (error) {
      if (next) next.dispose()
      else if (loading) {
        // A timeout or superseding switch can precede the native read reply.
        void loading.then(
          (value) => {
            if (typeof value === 'object' && 'api' in value) value.api.close()
          },
          () => {}
        )
      }
      throw error
    } finally {
      clearTimeout(timer)
      if (this.cancelPending === cancel) this.cancelPending = undefined
      if (this.pending === pending) this.pending = undefined
    }

    this.dispose()
    this.current = next
    this.currentId = id
    this.filename = request.filename
    this.scene = request.scene
    this.options = pending.options
    this.fps = request.autoPause.fps
    this.muteAll = !!request.autoPause.muteAll
    this.muted = request.mute
    // Preserve the muted preload through the first coverage/power sample.
    // A mirror hand-off or global unmute may also arrive while it is pending.
    this.awaitingDecision = true
    this.autoPause = new AutoPause(
      next,
      this.getCoverage,
      this.getPower,
      (state) => {
        this.paused = !!state
        this.configureLayout()
        this.configureTrail()
        this.notify?.({ displayId: request.displayId, reply: request.reply, state })
      },
      () => {
        this.awaitingDecision = false
        next.startApi?.()
        this.configureLayout()
        this.syncMute()
      },
      next.nativeInputs ? next.pause.bind(next) : undefined
    )
    this.autoPause.setPolicy(request.autoPause)
    this.configureTrail()
  }

  dispose() {
    this.cancelPending?.()
    this.cancelPending = undefined
    this.pending = undefined
    this.autoPause?.dispose()
    this.autoPause = undefined
    this.layout?.clear()
    this.layout = undefined
    this.filename = undefined
    this.scene = undefined
    this.current?.dispose()
    this.current = undefined
    this.currentId = undefined
    this.paused = false
    this.configureTrail()
  }
}
