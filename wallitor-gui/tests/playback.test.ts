import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AutoPause } from '../video/autoPause'
import { WallpaperPlayer } from '../video/player'
import { TIMEOUT, type PlaybackRequest } from '@/ts/playback'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function mockVideo() {
  return {
    paused: true,
    videoWidth: 1920,
    videoHeight: 1080,
    muted: false,
    src: '',
    play: vi.fn(async function (this: { paused: boolean }) {
      this.paused = false
    }),
    pause: vi.fn(function (this: { paused: boolean }) {
      this.paused = true
    }),
    remove: vi.fn(),
    removeAttribute: vi.fn(),
    load: vi.fn()
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('automatic pause', () => {
  it('resumes when disabled, including after repeated enable requests', async () => {
    const video = mockVideo()
    video.paused = false
    const check = vi.fn(async () => true)
    const pause = new AutoPause(video, check)
    pause.setEnabled(true)
    pause.setEnabled(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.paused).toBe(true)
    pause.setEnabled(false)
    await vi.advanceTimersByTimeAsync(2000)
    expect(video.paused).toBe(false)
    expect(check).toHaveBeenCalledTimes(1)
  })

  it('does not resume manual pauses and ignores late window checks', async () => {
    const video = mockVideo()
    const late = deferred<boolean>()
    const pause = new AutoPause(
      video,
      vi.fn().mockResolvedValueOnce(true).mockReturnValue(late.promise)
    )
    pause.setEnabled(true)
    await vi.advanceTimersByTimeAsync(1000)
    pause.setEnabled(false)
    expect(video.play).not.toHaveBeenCalled()
    video.paused = false
    pause.setEnabled(true)
    await vi.advanceTimersByTimeAsync(1000)
    pause.setEnabled(false)
    late.resolve(true)
    await late.promise
    expect(video.paused).toBe(false)
  })

  it('resumes after the maximized window is restored', async () => {
    const video = mockVideo()
    video.paused = false
    const pause = new AutoPause(video, vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false))
    pause.setEnabled(true)
    await vi.advanceTimersByTimeAsync(2000)
    expect(video.pause).toHaveBeenCalledOnce()
    expect(video.play).toHaveBeenCalledOnce()
    pause.dispose()
  })
})

describe('wallpaper replacement', () => {
  function setup() {
    const first = mockVideo()
    const second = mockVideo()
    const append = vi.fn()
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    vi.stubGlobal('document', {
      createElement: vi.fn().mockReturnValueOnce(first).mockReturnValue(second),
      body: { append }
    })
    const request: PlaybackRequest = {
      id: '1700000000',
      kind: 'video',
      filename: 'video.webm',
      mute: false,
      autoPause: true,
      reply: 'test',
      deadline: Date.now() + TIMEOUT
    }
    const read = vi.fn(async () => new ArrayBuffer(10))
    const player = new WallpaperPlayer(read, async () => false)
    return { first, second, player, read, append, revoke, request }
  }

  it('keeps A until B starts, then releases A and its timer', async () => {
    const { first, second, player, request, append, revoke } = setup()
    await player.switchTo(request)
    const playing = deferred<void>()
    second.play.mockReturnValueOnce(playing.promise)
    const change = player.switchTo(request)
    await vi.advanceTimersByTimeAsync(5)
    expect(first.remove).not.toHaveBeenCalled()
    expect(second.muted).toBe(true)
    playing.resolve()
    await change
    expect(append).toHaveBeenLastCalledWith(second)
    expect(second.muted).toBe(false)
    expect(revoke).toHaveBeenCalledWith(first.src)
    expect(vi.getTimerCount()).toBe(1)
    player.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retains A across missing and corrupt files, then accepts a valid replacement', async () => {
    const { first, second, player, request, read, revoke } = setup()
    await player.switchTo(request)
    read.mockRejectedValueOnce(new Error('missing'))
    await expect(player.switchTo(request)).rejects.toThrow('missing')
    second.play.mockRejectedValueOnce(new Error('decode failed'))
    await expect(player.switchTo(request)).rejects.toThrow('视频无法播放')
    expect(revoke).toHaveBeenCalledWith(second.src)
    expect(first.remove).not.toHaveBeenCalled()
    await player.switchTo(request)
    expect(first.remove).toHaveBeenCalledOnce()
    player.dispose()
  })

  it('rejects audio-only media even if play resolves', async () => {
    const { first, second, player, request } = setup()
    await player.switchTo(request)
    second.videoWidth = second.videoHeight = 0
    await expect(player.switchTo(request)).rejects.toThrow('视频画面')
    expect(first.remove).not.toHaveBeenCalled()
    player.dispose()
  })

  it('cleans up stalled video without removing the active element', async () => {
    const { first, second, player, request, revoke } = setup()
    await player.switchTo(request)
    second.play.mockReturnValueOnce(new Promise(() => {}))
    const rejected = expect(player.switchTo(request)).rejects.toThrow('超时')
    await vi.advanceTimersByTimeAsync(TIMEOUT)
    await rejected
    expect(revoke).toHaveBeenCalledWith(second.src)
    expect(first.remove).not.toHaveBeenCalled()
    player.dispose()
  })
})
