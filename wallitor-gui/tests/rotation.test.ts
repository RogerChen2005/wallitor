import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, reactive, ref } from 'vue'
import type { Cell, Settings } from '@/ts/types'
import { createRotation } from '@/store/rotation'

const start = { ids: ['a', 'b', 'c'], interval: 1, enabled: true }
const strings = ['a', 'b', 'c']
function entry(name: string): Cell {
  return {
    path: '/library/' + name,
    img: '',
    config: {
      name,
      info: {
        created: 1,
        description: '',
        media_type: 'html',
        entry_point: 'demo.html'
      },
      option: { mute: true }
    }
  }
}

function setup(initial: Settings['queues'] = {}) {
  const scope = effectScope()
  const settings = ref<Settings>({
    queues: initial,
    auto_start: false,
    restore_wallpapers: true,
    last_playback: {},
    check_updates: true,
    auto_pause: true,
    pause_fullscreen: true,
    pause_battery: false,
    pause_exceptions: [],
    fps_limit: 0,
    title_bar: 'win',
    language: 'zh-CN',
    version: '1.2.2'
  })
  const library = ref(strings.map(entry))
  const target = ref('A')
  const paths = new Map<string, string>()
  const connected = reactive(new Set(['A', 'B', 'all', 'span']))
  const onBattery = vi.fn(async () => false)
  const persist = vi.fn(async (queues: Settings['queues']) => {
    settings.value.queues = queues
  })
  const apply = vi.fn(async (id: string, cell: Cell) => {
    paths.set(id, cell.path)
  })
  const rotation = scope.run(() =>
    createRotation({
      settings,
      library,
      target,
      ready: () => true,
      busy: () => false,
      connected: (id) => connected.has(id),
      pathFor: (id) => paths.get(id) ?? '',
      onBattery,
      apply,
      persist
    })
  )!
  return { rotation, scope, paths, target, settings, apply, persist, connected, onBattery }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('rotation queues', () => {
  it('freezes all countdowns without saving or reviving disconnected queues', async () => {
    const { rotation, paths, connected, persist, apply, scope } = setup({ A: start, B: start })
    paths.set('A', '/library/a')
    paths.set('B', '/library/b')
    rotation.sync()
    await vi.advanceTimersByTimeAsync(20_000)
    rotation.setPaused(true)
    expect(rotation.queueNextAt.value).toBe(0)
    connected.delete('B')
    rotation.sync()
    await vi.advanceTimersByTimeAsync(120_000)
    rotation.setPaused(false)
    await vi.advanceTimersByTimeAsync(39_999)
    expect(apply).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(apply).toHaveBeenCalledOnce()
    expect(paths.get('A')).toBe('/library/b')
    expect(paths.get('B')).toBe('/library/b')
    expect(persist).not.toHaveBeenCalled()
    scope.stop()
  })

  it('targets only the selected or sole active queue without changing the library selection', async () => {
    const { rotation, target, connected, paths, scope } = setup({ A: start, B: start })
    target.value = 'B'
    expect(rotation.trayTarget.value).toBe('B')
    target.value = 'span'
    expect(rotation.trayTarget.value).toBe('')
    connected.delete('A')
    expect(rotation.trayTarget.value).toBe('B')
    await rotation.advanceQueue(rotation.trayTarget.value)
    expect(paths.get('B')).toBe('/library/a')
    expect(target.value).toBe('span')
    scope.stop()
  })

  it('follows the edited order, wraps, and cancels its timer on pause', async () => {
    const { rotation, paths, apply } = setup()
    await rotation.saveQueue(start)
    expect(paths.get('A')).toBe('/library/a')
    expect(rotation.queueNextAt.value).toBe(Date.now() + 60000)
    await rotation.saveQueue({ ...start, ids: ['a', 'c', 'b'], interval: 2 })
    expect(apply).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(119999)
    expect(apply).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)
    expect(paths.get('A')).toBe('/library/c')
    await rotation.advanceQueue()
    expect(paths.get('A')).toBe('/library/b')
    await vi.advanceTimersByTimeAsync(120000)
    expect(paths.get('A')).toBe('/library/a')
    await rotation.saveQueue({ ...start, enabled: false })
    expect(vi.getTimerCount()).toBe(0)
    expect(rotation.queueNextAt.value).toBe(0)
    expect(paths.get('A')).toBe('/library/a')
  })

  it('skips failed candidates and keeps the current image when every replacement fails', async () => {
    const { rotation, paths, apply, scope } = setup()
    await rotation.saveQueue(start)
    apply.mockRejectedValueOnce(new Error('missing'))
    await vi.advanceTimersByTimeAsync(60000)
    expect(paths.get('A')).toBe('/library/c')
    expect(rotation.queueError.value).toContain('跳过 1')
    apply.mockRejectedValue(new Error('broken'))
    await vi.advanceTimersByTimeAsync(60000)
    expect(paths.get('A')).toBe('/library/c')
    expect(rotation.queueError.value).toContain('保留')
    expect(apply).toHaveBeenCalledTimes(5)
    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('restores connected queues once and defers decoding on battery power', async () => {
    const { rotation, paths, settings, connected, onBattery, scope } = setup({ A: start, B: start })
    connected.delete('B')
    settings.value.pause_battery = true
    onBattery.mockResolvedValueOnce(true)
    rotation.sync()
    rotation.sync()
    await vi.advanceTimersByTimeAsync(0)
    expect(paths.size).toBe(0)
    await vi.advanceTimersByTimeAsync(15000)
    expect(paths.size).toBe(1)
    connected.add('B')
    rotation.sync()
    await vi.advanceTimersByTimeAsync(0)
    expect(paths.get('B')).toBe('/library/a')
    expect(vi.getTimerCount()).toBe(2)
    connected.delete('A')
    rotation.sync()
    await vi.advanceTimersByTimeAsync(60000)
    expect(paths.get('A')).toBe('/library/a')
    expect(paths.get('B')).toBe('/library/b')
    scope.stop()
  })

  it('keeps per-display schedules independent and stops conflicts before starting a span', async () => {
    const { rotation, target, settings } = setup()
    await rotation.saveQueue(start)
    target.value = 'B'
    await rotation.saveQueue({ ...start, interval: 5 })
    expect(vi.getTimerCount()).toBe(2)
    await rotation.stopConflicts('A')
    expect(rotation.queue.value.enabled).toBe(true)
    expect(vi.getTimerCount()).toBe(1)
    target.value = 'span'
    await rotation.saveQueue(start)
    expect(settings.value.queues.B.enabled).toBe(false)
    expect(vi.getTimerCount()).toBe(1)
    await rotation.stopConflicts('B')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cleans deleted entries everywhere and disables single-item queues', async () => {
    const { rotation, settings, target } = setup()
    await rotation.saveQueue(start)
    target.value = 'B'
    await rotation.saveQueue({ ...start, ids: ['b', 'c', 'c'] })
    await rotation.forget('c')
    expect(rotation.queue.value).toEqual({ ids: ['b'], interval: 1, enabled: false })
    expect(settings.value.queues.A.ids).toEqual(['a', 'b'])
    expect(vi.getTimerCount()).toBe(1)
    await rotation.forget('b')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps independent queues running when every item in a new span fails', async () => {
    const { rotation, target, apply, settings, scope } = setup()
    await rotation.saveQueue(start)
    target.value = 'span'
    apply.mockRejectedValue(new Error('broken'))
    await expect(rotation.saveQueue(start)).rejects.toThrow('保留')
    expect(settings.value.queues.A.enabled).toBe(true)
    expect(settings.value.queues.span.enabled).toBe(false)
    expect(vi.getTimerCount()).toBe(1)
    scope.stop()
  })

  it('catches up an elapsed deadline after a slow span failure without moving other deadlines', async () => {
    const { rotation, target, apply, paths, scope } = setup()
    await rotation.saveQueue(start)
    target.value = 'B'
    await rotation.saveQueue({ ...start, interval: 2 })
    const deadlineB = rotation.queueNextAt.value
    await vi.advanceTimersByTimeAsync(59_900)
    target.value = 'span'
    let rejectStart!: (error: Error) => void
    const first = new Promise<void>((_, reject) => {
      rejectStart = reject
    })
    apply.mockImplementationOnce(() => first)
    apply.mockRejectedValueOnce(new Error('bad file')).mockRejectedValueOnce(new Error('bad file'))
    const failed = expect(rotation.saveQueue(start)).rejects.toThrow('保留')
    await vi.advanceTimersByTimeAsync(200)
    rejectStart(new Error('bad file'))
    await failed
    await vi.advanceTimersByTimeAsync(1000)
    expect(paths.get('A')).toBe('/library/b')
    target.value = 'B'
    expect(rotation.queueNextAt.value).toBe(deadlineB)
    expect(vi.getTimerCount()).toBe(2)
    scope.stop()
  })

  it('stops pending switches in memory when settings become read-only', async () => {
    const { rotation, persist, apply } = setup()
    await rotation.saveQueue(start)
    persist.mockRejectedValue(new Error('read only'))
    await rotation.stopConflicts('A')
    expect(rotation.queueError.value).toContain('写入权限')
    expect(rotation.queue.value.enabled).toBe(false)
    await vi.advanceTimersByTimeAsync(60000)
    expect(apply).toHaveBeenCalledOnce()
  })

  it('rejects invalid intervals and does not start a queue if saving fails', async () => {
    const { rotation, persist, apply } = setup()
    for (const interval of [0, 0.5, 1441, NaN]) {
      await expect(rotation.saveQueue({ ...start, interval })).rejects.toThrow('间隔')
    }
    expect(persist).not.toHaveBeenCalled()
    persist.mockRejectedValueOnce(new Error('read only'))
    await expect(rotation.saveQueue(start)).rejects.toThrow('read only')
    expect(vi.getTimerCount()).toBe(0)
    expect(apply).not.toHaveBeenCalled()
    expect(rotation.queueBusy.value).toBe(false)
  })
})
