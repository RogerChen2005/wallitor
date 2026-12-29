import { AutoPause } from './autoPause'
import { htmlSurface } from './html'
import { VideoFrames } from './videoFrames'
import type {
  PausePolicy,
  PauseUpdate,
  PlaybackRequest,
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

interface Surface extends Pick<HTMLVideoElement, 'paused' | 'play' | 'pause'> {
  prepare(): Promise<void>
  show(): void
  setMuted?(mute: boolean): void
  setFps(fps: number): void
  dispose(): void
}

function videoSurface(data: ArrayBuffer, request: PlaybackRequest): Surface {
  const extension = request.filename.split('.').pop()!.toLowerCase()
  const video = document.createElement('video')
  const frames = new VideoFrames(video)
  video.loop = true
  video.muted = true
  video.src = URL.createObjectURL(new Blob([data], { type: formats[extension] }))
  return {
    get paused() {
      return video.paused
    },
    async play() {
      await video.play()
      frames.start()
    },
    pause() {
      frames.stop()
      video.pause()
    },
    setFps: (fps) => frames.setFps(fps),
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
      frames.dispose()
      video.pause()
      URL.revokeObjectURL(video.src)
      video.removeAttribute('src')
      video.load()
      video.remove()
    }
  }
}

export class WallpaperPlayer {
  private current?: Surface
  private autoPause?: AutoPause
  private muted = true
  private muteAll = false

  constructor(
    private readonly readMedia: (id: string) => Promise<ArrayBuffer>,
    private readonly getCoverage: (policy: Omit<PausePolicy, 'fps'>) => Promise<WindowCoverage>,
    private readonly getPower: () => Promise<PowerStatus>,
    private readonly notify?: (update: PauseUpdate) => void
  ) {}

  setAutoPause(policy: PausePolicy) {
    this.current?.setFps(policy.fps)
    this.autoPause?.setPolicy(policy)
    this.muteAll = !!policy.muteAll
    this.current?.setMuted?.(this.muted || this.muteAll)
  }

  refreshCoverage() {
    this.autoPause?.refresh()
  }

  setMuted(mute: boolean) {
    this.muted = mute
    this.current?.setMuted?.(mute || this.muteAll)
  }

  async switchTo(request: PlaybackRequest) {
    const { id, deadline } = request
    const timeout = new Error('wallitor:loadTimeout')
    const data = await this.readMedia(id)
    if (Date.now() >= deadline) throw timeout
    if (!data.byteLength) throw new Error('wallitor:emptyFile')
    const next =
      request.kind === 'html'
        ? htmlSurface(data, request.autoPause.fps)
        : videoSurface(data, request)
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // Keep the current wallpaper and its pause policy alive until the
      // candidate has started playback or acknowledged its first frame.
      await Promise.race([
        next.prepare(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(timeout), Math.max(0, deadline - Date.now()))
        })
      ])
      if (Date.now() >= deadline) throw timeout
      next.show()
      next.setFps(request.autoPause.fps)
    } catch (error) {
      next.dispose()
      throw error
    } finally {
      clearTimeout(timer)
    }

    this.dispose()
    this.current = next
    this.autoPause = new AutoPause(next, this.getCoverage, this.getPower, (state) =>
      this.notify?.({ displayId: request.displayId, reply: request.reply, state })
    )
    this.autoPause.setPolicy(request.autoPause)
    this.muteAll = !!request.autoPause.muteAll
    this.setMuted(request.mute)
  }

  dispose() {
    this.autoPause?.dispose()
    this.autoPause = undefined
    this.current?.dispose()
    this.current = undefined
  }
}
