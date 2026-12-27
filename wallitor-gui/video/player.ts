import { AutoPause } from './autoPause'
import type { PlaybackRequest } from '@/ts/playback'

const formats: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  ts: 'video/mp2t',
  flv: 'video/x-flv'
}

function release(video: HTMLVideoElement) {
  video.pause()
  URL.revokeObjectURL(video.src)
  video.removeAttribute('src')
  video.load()
  video.remove()
}

export class WallpaperPlayer {
  private current?: HTMLVideoElement
  private autoPause?: AutoPause

  constructor(
    private readonly readFile: (path: string) => Promise<ArrayBuffer>,
    private readonly anyMaximized: () => Promise<boolean>
  ) {}

  setAutoPause(enabled: boolean) {
    this.autoPause?.setEnabled(enabled)
  }

  async switchTo(request: PlaybackRequest) {
    const { path, deadline } = request
    const timeout = new Error('加载视频超时，请重试')
    const data = await this.readFile(path)
    if (Date.now() >= deadline) throw timeout
    if (!data.byteLength) throw new Error('视频文件为空')
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    const next = document.createElement('video')
    next.loop = true
    next.muted = true
    next.src = URL.createObjectURL(new Blob([data], { type: formats[extension] }))

    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // play() resolves when playback has started. Keep the current element
      // and its pause policy alive until the candidate has decoded successfully.
      await Promise.race([
        next.play().catch(() => {
          throw new Error('视频无法播放，请检查文件或编码格式')
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(timeout), Math.max(0, deadline - Date.now()))
        })
      ])
      if (Date.now() >= deadline) throw timeout
      if (!next.videoWidth || !next.videoHeight) {
        throw new Error('文件中没有可播放的视频画面')
      }
    } catch (error) {
      release(next)
      throw error
    } finally {
      clearTimeout(timer)
    }

    this.dispose()
    this.current = next
    next.muted = request.mute
    document.body.append(next)
    this.autoPause = new AutoPause(next, this.anyMaximized)
    this.setAutoPause(request.autoPause)
  }

  dispose() {
    this.autoPause?.dispose()
    if (this.current) release(this.current)
    this.current = undefined
  }
}
