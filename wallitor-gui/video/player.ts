import { AutoPause } from './autoPause'
import { htmlSurface } from './html'
import type { PausePolicy, PlaybackRequest, WindowCoverage } from '@/ts/playback'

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
  dispose(): void
}

function videoSurface(data: ArrayBuffer, request: PlaybackRequest): Surface {
  const extension = request.filename.split('.').pop()!.toLowerCase()
  const video = document.createElement('video')
  video.loop = true
  video.muted = true
  video.src = URL.createObjectURL(new Blob([data], { type: formats[extension] }))
  return {
    get paused() {
      return video.paused
    },
    play: () => video.play(),
    pause: () => video.pause(),
    async prepare() {
      await video.play().catch(() => {
        throw new Error('视频无法播放，请检查文件或编码格式')
      })
      if (!video.videoWidth || !video.videoHeight) throw new Error('文件中没有可播放的视频画面')
    },
    show() {
      video.muted = request.mute
      document.body.append(video)
    },
    dispose() {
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

  constructor(
    private readonly readMedia: (id: string) => Promise<ArrayBuffer>,
    private readonly getCoverage: () => Promise<WindowCoverage>
  ) {}

  setAutoPause(policy: PausePolicy) {
    this.autoPause?.setPolicy(policy)
  }

  async switchTo(request: PlaybackRequest) {
    const { id, deadline } = request
    const timeout = new Error('加载壁纸超时，请重试')
    const data = await this.readMedia(id)
    if (Date.now() >= deadline) throw timeout
    if (!data.byteLength) throw new Error('壁纸文件为空')
    const next = request.kind === 'html' ? htmlSurface(data) : videoSurface(data, request)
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
    } catch (error) {
      next.dispose()
      throw error
    } finally {
      clearTimeout(timer)
    }

    this.dispose()
    this.current = next
    this.autoPause = new AutoPause(next, this.getCoverage)
    this.setAutoPause(request.autoPause)
  }

  dispose() {
    this.autoPause?.dispose()
    this.autoPause = undefined
    this.current?.dispose()
    this.current = undefined
  }
}
