import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AutoPause } from '../video/autoPause'
import { WallpaperPlayer } from '../video/player'
import { TIMEOUT, type PlaybackRequest, type PowerStatus, type WindowCoverage } from '@/ts/playback'

const none = { maximized: false, fullscreen: false, battery: false, fps: 0 }
const maximized = { ...none, maximized: true }
const fullscreen = { ...none, fullscreen: true }
const both = { ...none, maximized: true, fullscreen: true }
const battery = { ...none, battery: true }
const pluggedIn = { onBattery: false, percent: 80 }
const unplugged = { onBattery: true, percent: 79 }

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
  it('sends only the primary cause to a paused scene without replaying or disclosing sources', async () => {
    const video = mockVideo()
    video.paused = false
    const source = {
      kind: 'fullscreen' as const,
      pid: 42,
      display: 'A',
      title: 'Private title',
      program: 'player.exe',
      class: 'View'
    }
    const check = vi
      .fn<() => Promise<WindowCoverage>>()
      .mockResolvedValue({ ...both, sources: [source] })
    const update = vi.fn()
    const pause = new AutoPause(video, check, async () => unplugged, undefined, undefined, update)
    const policy = { ...both, battery: true }
    pause.setPolicy(policy)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.pause).toHaveBeenCalledExactlyOnceWith('fullscreen')
    source.title = 'Another private title'
    await vi.advanceTimersByTimeAsync(1000)
    expect(update).not.toHaveBeenCalled()
    check.mockResolvedValueOnce(maximized).mockResolvedValueOnce(none)
    await vi.advanceTimersByTimeAsync(2000)
    pause.setPolicy({ ...policy, manual: true })
    pause.setPolicy({ ...policy, manual: true })
    expect(vi.getTimerCount()).toBe(0)
    pause.setPolicy(policy)
    await vi.advanceTimersByTimeAsync(0)
    expect(update.mock.calls).toEqual([['maximized'], ['battery'], ['manual'], ['fullscreen']])
    expect(video.pause).toHaveBeenCalledOnce()
    expect(video.play).not.toHaveBeenCalled()
    pause.setPolicy(none)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.play).toHaveBeenCalledOnce()
    pause.setPolicy({ ...none, manual: true })
    expect(video.pause).toHaveBeenLastCalledWith('manual')
    pause.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('holds a manual pause across stale checks and rechecks other causes before resuming', async () => {
    const video = mockVideo()
    video.paused = false
    const old = deferred<WindowCoverage>()
    const check = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValue(none)
    const notify = vi.fn()
    const pause = new AutoPause(video, check, async () => unplugged, notify)
    pause.setPolicy(both)
    pause.setPolicy({ ...both, manual: true })
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ manual: true }))
    old.resolve(none)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(check).toHaveBeenCalledOnce()
    expect(video.paused).toBe(true)
    pause.setPolicy(battery)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.play).not.toHaveBeenCalled()
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ battery: true }))
    pause.setPolicy(none)
    expect(video.play).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(0)
    expect(notify).toHaveBeenLastCalledWith(null)
    pause.dispose()
  })

  it('reports only enabled causes and tracks window changes while already paused', async () => {
    const video = mockVideo()
    video.paused = false
    const notify = vi.fn()
    const source = {
      kind: 'fullscreen' as const,
      pid: 1,
      display: 'A',
      title: 'Movie',
      program: 'screen.exe',
      class: 'View'
    }
    const coverage = {
      maximized: true,
      fullscreen: true,
      sources: [source, { ...source, kind: 'maximized' as const }]
    }
    const pause = new AutoPause(
      video,
      async () => coverage,
      async () => unplugged,
      notify
    )
    pause.setPolicy({ ...fullscreen, battery: true })
    await vi.advanceTimersByTimeAsync(1100)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith({
      fullscreen: true,
      maximized: false,
      battery: true,
      sources: [source]
    })
    source.title = 'Another movie'
    await vi.advanceTimersByTimeAsync(1000)
    expect(notify).toHaveBeenCalledTimes(2)
    expect(video.pause).toHaveBeenCalledOnce()
    pause.setPolicy(none)
    await vi.advanceTimersByTimeAsync(0)
    expect(notify).toHaveBeenLastCalledWith(null)
    pause.dispose()
  })

  function setup() {
    const video = mockVideo()
    video.paused = false
    const check = vi.fn<() => Promise<WindowCoverage>>().mockResolvedValue(none)
    const power = vi.fn<() => Promise<PowerStatus>>().mockResolvedValue(pluggedIn)
    const pause = new AutoPause(video, check, power)
    return { video, check, power, pause }
  }

  it('retains the last pause until a retry succeeds even after all checks are disabled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const video = mockVideo()
    video.paused = false
    const notify = vi.fn()
    const pause = new AutoPause(
      video,
      async () => fullscreen,
      async () => pluggedIn,
      notify
    )
    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(0)
    video.play.mockRejectedValueOnce(new Error('temporary decode failure'))
    pause.setPolicy(none)
    await vi.advanceTimersByTimeAsync(999)
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fullscreen: true }))
    expect(video.paused).toBe(true)
    expect(pause.healthy).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(video.play).toHaveBeenCalledTimes(2)
    expect(video.paused).toBe(false)
    expect(notify).toHaveBeenLastCalledWith(null)
    expect(vi.getTimerCount()).toBe(0)
    pause.dispose()
  })

  it('rechecks coverage before a retry and ignores a late play completion during manual pause', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { video, check, pause } = setup()
    const playing = deferred<void>()
    video.play.mockRejectedValueOnce(new Error('temporary')).mockReturnValueOnce(playing.promise)
    check.mockResolvedValueOnce(fullscreen).mockResolvedValueOnce(none).mockResolvedValueOnce(both)
    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(2000)
    expect(video.paused).toBe(true)
    expect(video.play).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.play).toHaveBeenCalledTimes(2)
    pause.setPolicy({ ...none, manual: true })
    playing.resolve()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(video.paused).toBe(true)
    expect(pause.healthy).toBe(true)
    pause.setPolicy(none)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.play).toHaveBeenCalledTimes(3)
    expect(video.paused).toBe(false)
    pause.dispose()
  })

  it('bounds repeated resume failures and stops retrying a disposed player', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { video, check, pause } = setup()
    video.play.mockRejectedValue(new Error('decoder unavailable'))
    check.mockResolvedValueOnce(fullscreen)
    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(video.play).toHaveBeenCalledTimes(3)
    expect(pause.healthy).toBe(false)
    pause.setPolicy({ ...none, manual: true })
    pause.setPolicy(none)
    await vi.advanceTimersByTimeAsync(100)
    expect(video.play).toHaveBeenCalledTimes(4)
    pause.dispose()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(video.play).toHaveBeenCalledTimes(4)
  })

  it('honors the battery sample if the coverage query hangs and ignores its late reply', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { video, check, power, pause } = setup()
    const delayed = deferred<WindowCoverage>()
    check.mockReturnValueOnce(delayed.promise)
    power.mockResolvedValueOnce(unplugged)
    pause.setPolicy({ ...both, battery: true })
    await vi.advanceTimersByTimeAsync(5000)
    expect(video.paused).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(video.paused).toBe(false)
    delayed.resolve(fullscreen)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.pause).toHaveBeenCalledOnce()
    pause.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('pauses on mixed display coverage only when both window conditions are enabled', async () => {
    const { video, check, pause } = setup()
    check.mockResolvedValue({ maximized: false, fullscreen: false, mixed: true })
    pause.setPolicy(maximized)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.paused).toBe(false)
    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.paused).toBe(true)
    pause.setPolicy(fullscreen)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.paused).toBe(false)
    pause.dispose()
  })

  it('samples only enabled reasons and ignores unknown battery state', async () => {
    const { video, check, power, pause } = setup()
    power.mockResolvedValueOnce({ onBattery: null, percent: null }).mockResolvedValueOnce(unplugged)
    pause.setPolicy(battery)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.paused).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.paused).toBe(true)
    expect(check).not.toHaveBeenCalled()
    pause.setPolicy(fullscreen)
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.play).toHaveBeenCalledOnce()
    expect(power).toHaveBeenCalledTimes(2)
    pause.dispose()
  })

  it('keeps one pause across power and display transitions without polling on FPS changes', async () => {
    const { video, check, power, pause } = setup()
    check
      .mockResolvedValueOnce(maximized)
      .mockResolvedValueOnce(none)
      .mockResolvedValueOnce(fullscreen)
    power.mockResolvedValueOnce(unplugged).mockResolvedValueOnce(unplugged)
    pause.setPolicy({ ...both, battery: true })
    await vi.advanceTimersByTimeAsync(0)
    pause.setPolicy({ ...both, battery: true, fps: 24 })
    await vi.advanceTimersByTimeAsync(2000)
    expect(check).toHaveBeenCalledTimes(3)
    expect(power).toHaveBeenCalledTimes(3)
    expect(video.pause).toHaveBeenCalledOnce()
    expect(video.play).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.play).toHaveBeenCalledOnce()
    pause.dispose()
  })

  it('still enforces the other reason after one status query fails', async () => {
    const { video, check, power, pause } = setup()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    check.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(fullscreen)
    power.mockResolvedValueOnce(unplugged).mockRejectedValueOnce(new Error('unavailable'))
    pause.setPolicy({ ...both, battery: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(video.paused).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(video.play).not.toHaveBeenCalled()
    pause.dispose()
  })

  it('invalidates stale results when the player moves to another display', async () => {
    const { video, check, pause } = setup()
    const slow = deferred<WindowCoverage>()
    check.mockReturnValueOnce(slow.promise)
    pause.setPolicy(both)
    pause.refresh()
    slow.resolve(both)
    await vi.advanceTimersByTimeAsync(0)
    expect(check).toHaveBeenCalledTimes(2)
    expect(video.pause).not.toHaveBeenCalled()
    pause.dispose()
  })

  it.each([
    ['fullscreen', fullscreen, maximized],
    ['maximized', maximized, fullscreen]
  ] as const)('honors a %s-only policy and resumes on exit', async (_, enabled, ignored) => {
    const { video, check, pause } = setup()
    check.mockResolvedValueOnce(ignored).mockResolvedValueOnce(enabled)
    pause.setPolicy(enabled)
    await vi.advanceTimersByTimeAsync(0)
    expect(check).toHaveBeenCalledOnce()
    expect(video.pause).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.paused).toBe(true)
    await vi.advanceTimersByTimeAsync(2000)
    expect(video.play).toHaveBeenCalledOnce()
    expect(video.paused).toBe(false)
    pause.dispose()
  })

  it('keeps one pause across maximized, simultaneous and fullscreen coverage', async () => {
    const { video, check, pause } = setup()
    check
      .mockResolvedValueOnce(maximized)
      .mockResolvedValueOnce(both)
      .mockResolvedValueOnce(fullscreen)
    pause.setPolicy(both)
    pause.setPolicy({ ...both })
    await vi.advanceTimersByTimeAsync(2000)
    expect(check).toHaveBeenCalledTimes(3)
    expect(video.pause).toHaveBeenCalledOnce()
    expect(video.play).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.play).toHaveBeenCalledOnce()
    pause.dispose()
  })

  it('checks changed policies immediately without resuming between active reasons', async () => {
    const { video, check, pause } = setup()
    check.mockResolvedValueOnce(both).mockResolvedValueOnce(both).mockResolvedValueOnce(fullscreen)
    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(0)
    pause.setPolicy(fullscreen)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.pause).toHaveBeenCalledOnce()
    expect(video.play).not.toHaveBeenCalled()
    pause.setPolicy(maximized)
    await vi.advanceTimersByTimeAsync(0)
    expect(check).toHaveBeenCalledTimes(3)
    expect(video.play).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(1)
    pause.dispose()
  })

  it('does not poll with both settings off and releases only its own pause', async () => {
    const { video, check, pause } = setup()
    pause.setPolicy(none)
    await vi.advanceTimersByTimeAsync(5000)
    expect(check).not.toHaveBeenCalled()
    check.mockResolvedValue(both)
    video.paused = true
    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(0)
    pause.setPolicy(none)
    expect(video.play).not.toHaveBeenCalled()
    video.paused = false
    pause.setPolicy(fullscreen)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.paused).toBe(true)
    pause.setPolicy(none)
    pause.setPolicy(none)
    expect(video.play).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('coalesces policy changes during slow checks and discards the old result', async () => {
    const { video, check, pause } = setup()
    const slow = deferred<WindowCoverage>()
    check.mockReturnValueOnce(slow.promise)
    pause.setPolicy(maximized)
    pause.setPolicy(fullscreen)
    pause.setPolicy(none)
    pause.setPolicy(maximized)
    await vi.advanceTimersByTimeAsync(4000)
    expect(check).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(1) // Only the in-flight query deadline.
    slow.resolve(maximized)
    await vi.advanceTimersByTimeAsync(0)
    expect(video.pause).not.toHaveBeenCalled()
    expect(check).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(1)
    pause.dispose()
  })

  it('never resumes a disposed wallpaper when a pending check finishes', async () => {
    const { video, check, pause } = setup()
    const slow = deferred<WindowCoverage>()
    check.mockResolvedValueOnce(fullscreen).mockReturnValueOnce(slow.promise)
    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.paused).toBe(true)
    pause.dispose()
    slow.resolve(none)
    await vi.advanceTimersByTimeAsync(3000)
    expect(check).toHaveBeenCalledTimes(2)
    expect(video.play).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases an automatic pause immediately and ignores a late result after disabling', async () => {
    const { video, check, pause } = setup()
    const slow = deferred<WindowCoverage>()
    check.mockResolvedValueOnce(maximized).mockReturnValueOnce(slow.promise)
    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(1000)
    pause.setPolicy(none)
    expect(video.play).toHaveBeenCalledOnce()
    slow.resolve(fullscreen)
    await vi.advanceTimersByTimeAsync(2000)
    expect(video.paused).toBe(false)
    expect(check).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('resumes on detection errors, retries quietly and restores the normal interval after success', async () => {
    const { video, check, pause } = setup()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Error('coverage unavailable')
    check
      .mockResolvedValueOnce(maximized)
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(fullscreen)
      .mockRejectedValueOnce(failure)

    pause.setPolicy(both)
    await vi.advanceTimersByTimeAsync(1000)
    expect(video.play).toHaveBeenCalledOnce()
    expect(video.paused).toBe(false)
    await vi.advanceTimersByTimeAsync(4999)
    expect(check).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(check).toHaveBeenCalledTimes(3)
    expect(log).toHaveBeenCalledOnce()
    expect(video.play).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(5000)
    expect(video.paused).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(check).toHaveBeenCalledTimes(5)
    expect(log).toHaveBeenCalledTimes(2)
    expect(video.paused).toBe(false)
    pause.dispose()
    expect(vi.getTimerCount()).toBe(0)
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
      displayId: 'screen-1',
      kind: 'video',
      filename: 'video.webm',
      mute: false,
      autoPause: both,
      reply: 'test',
      deadline: Date.now() + TIMEOUT
    }
    const read = vi.fn(async () => new ArrayBuffer(10))
    const check = vi.fn<() => Promise<WindowCoverage>>().mockResolvedValue(none)
    const player = new WallpaperPlayer(read, check, async () => pluggedIn)
    return { first, second, player, read, check, append, revoke, request }
  }

  it('respects session controls across switches and restores the latest per-display mute choice', async () => {
    const { player, first, second, request } = setup()
    const session = { ...none, manual: true, muteAll: true }
    await player.switchTo(request)
    player.setAutoPause(session)
    expect(first.paused && first.muted).toBe(true)
    await player.switchTo({ ...request, mute: true, autoPause: session })
    expect(second.paused && second.muted).toBe(true)
    player.setAutoPause(none)
    expect(second.paused).toBe(false)
    expect(second.muted).toBe(true)
    player.setAutoPause({ ...none, muteAll: true })
    player.setMuted(false)
    expect(second.muted).toBe(true)
    player.setAutoPause(none)
    expect(second.muted).toBe(false)
    player.dispose()
  })

  it('can transfer mirror audio without reading or restarting the video', async () => {
    const { player, request, first, read } = setup()
    await player.switchTo(request)
    await vi.advanceTimersByTimeAsync(0)
    player.setMuted(true)
    expect(first.muted).toBe(true)
    player.setMuted(false)
    expect(first.muted).toBe(false)
    expect(read).toHaveBeenCalledOnce()
    expect(first.play).toHaveBeenCalledOnce()
    player.dispose()
  })

  it('keeps the video muted through a slow first coverage check, including a mirror hand-off', async () => {
    const { player, request, first, check } = setup()
    const slow = deferred<WindowCoverage>()
    check.mockReturnValueOnce(slow.promise)
    await player.switchTo(request)
    player.setMuted(true)
    player.setMuted(false)
    player.setAutoPause({ ...both, muteAll: true })
    player.setAutoPause(both)
    expect(first.muted).toBe(true)
    expect(first.paused).toBe(false)
    first.pause.mockImplementationOnce(() => {
      expect(first.muted).toBe(true)
      first.paused = true
    })
    slow.resolve(fullscreen)
    await vi.advanceTimersByTimeAsync(0)
    expect(first.paused).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(first.paused).toBe(false)
    expect(first.muted).toBe(false)
    player.dispose()
  })

  it('checks media errors on the current video only and unmutes immediately without rules', async () => {
    const { player, request, first, second, check } = setup()
    await player.switchTo({ ...request, autoPause: none })
    expect(first.muted).toBe(false)
    expect(check).not.toHaveBeenCalled()
    expect(player.healthy).toBe(true)
    Object.assign(first, { error: { code: 3 } })
    expect(player.healthy).toBe(false)
    await player.switchTo({ ...request, autoPause: none })
    expect(player.healthy).toBe(true)
    Object.assign(second, { error: { code: 2 } })
    expect(player.healthy).toBe(false)
    player.dispose()
    expect(player.healthy).toBe(false)
  })

  it('releases capped presentation during a pause and restores it only after play', async () => {
    const { player, request, first, append, read } = setup()
    const video = Object.assign(new EventTarget(), first, {
      hidden: false,
      requestVideoFrameCallback: vi.fn(() => 1),
      cancelVideoFrameCallback: vi.fn()
    })
    const canvas = {
      width: 0,
      height: 0,
      remove: vi.fn(),
      getContext: () => ({ canvas, drawImage: vi.fn() })
    }
    vi.stubGlobal(
      'window',
      Object.assign(new EventTarget(), { innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1 })
    )
    vi.stubGlobal('document', {
      createElement: (tag: string) => (tag === 'video' ? video : canvas),
      body: { append }
    })
    await player.switchTo({ ...request, autoPause: { ...none, fps: 30 } })
    expect(video.hidden).toBe(true)
    player.setAutoPause({ ...none, fps: 30, manual: true })
    expect(video.paused).toBe(true)
    expect(video.hidden).toBe(false)
    expect(video.cancelVideoFrameCallback).toHaveBeenCalledOnce()
    expect(canvas.width).toBe(0)
    player.setAutoPause({ ...none, fps: 15, manual: true })
    expect(canvas.width).toBe(0)
    player.setAutoPause({ ...none, fps: 15 })
    await vi.advanceTimersByTimeAsync(0)
    expect(canvas.width).toBe(1920)
    expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenCalledOnce()
    player.dispose()
    expect(canvas.remove).toHaveBeenCalledTimes(2)
  })

  it('uses the same coverage policy to pause and resume an HTML frame', async () => {
    const { player, request, read, check } = setup()
    const host = new EventTarget()
    const source = { postMessage: vi.fn() }
    const frame = { contentWindow: source, sandbox: { add: vi.fn() }, style: {}, remove: vi.fn() }
    vi.stubGlobal('window', host)
    vi.stubGlobal('document', {
      createElement: () => frame,
      body: {
        append() {
          expect(check).not.toHaveBeenCalled()
          host.dispatchEvent(
            Object.assign(new Event('message'), { source, origin: 'null', data: 'wallitor:ready' })
          )
        }
      }
    })
    read.mockResolvedValueOnce(new TextEncoder().encode('<p>春溪</p>').buffer)
    check.mockResolvedValue(fullscreen)
    await player.switchTo({ ...request, kind: 'html', filename: 'scene.html' })
    await vi.advanceTimersByTimeAsync(0)
    expect(source.postMessage).toHaveBeenCalledWith('wallitor:pause', '*')
    player.setAutoPause(maximized)
    await vi.advanceTimersByTimeAsync(0)
    expect(source.postMessage.mock.calls).toEqual([
      ['wallitor:pause', '*'],
      ['wallitor:resume', '*']
    ])
    player.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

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
    expect(revoke).toHaveBeenCalledWith(first.src)
    await vi.advanceTimersByTimeAsync(0)
    expect(second.muted).toBe(false)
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
    await expect(player.switchTo(request)).rejects.toThrow('wallitor:videoFailed')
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
    await expect(player.switchTo(request)).rejects.toThrow('wallitor:noVideo')
    expect(first.remove).not.toHaveBeenCalled()
    player.dispose()
  })

  it('cancels an in-flight decode and its timer when a player closes', async () => {
    const { first, player, request, revoke, append } = setup()
    const decoding = deferred<void>()
    first.play.mockReturnValueOnce(decoding.promise)
    const loading = player.switchTo(request)
    await vi.advanceTimersByTimeAsync(0)
    expect(first.play).toHaveBeenCalledOnce()
    player.dispose()
    await expect(loading).rejects.toThrow('wallitor:playerClosed')
    expect(revoke).toHaveBeenCalledWith(first.src)
    expect(vi.getTimerCount()).toBe(0)
    decoding.resolve()
    await vi.advanceTimersByTimeAsync(1000)
    expect(append).not.toHaveBeenCalled()
  })

  it('discards old reads after another wallpaper wins and times out stalled reads', async () => {
    const { player, request, read, first, append } = setup()
    const slow = deferred<ArrayBuffer>()
    read.mockReturnValueOnce(slow.promise)
    const previous = player.switchTo(request)
    const latest = player.switchTo(request)
    await expect(previous).rejects.toThrow('wallitor:playerClosed')
    await latest
    slow.resolve(new ArrayBuffer(5))
    await vi.advanceTimersByTimeAsync(5)
    expect(append).toHaveBeenCalledOnce()
    read.mockReturnValueOnce(new Promise(() => {}))
    const rejected = expect(player.switchTo(request)).rejects.toThrow('wallitor:loadTimeout')
    await vi.advanceTimersByTimeAsync(TIMEOUT)
    await rejected
    expect(first.remove).not.toHaveBeenCalled()
    player.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cleans up stalled video without removing the active element', async () => {
    const { first, second, player, request, revoke } = setup()
    await player.switchTo(request)
    second.play.mockReturnValueOnce(new Promise(() => {}))
    const rejected = expect(player.switchTo(request)).rejects.toThrow('wallitor:loadTimeout')
    await vi.advanceTimersByTimeAsync(TIMEOUT)
    await rejected
    expect(revoke).toHaveBeenCalledWith(second.src)
    expect(first.remove).not.toHaveBeenCalled()
    player.dispose()
  })
})
