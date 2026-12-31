import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, reactive, ref } from 'vue'
import type { Cell, Settings } from '@/ts/types'
import { createRotation } from '@/store/rotation'
import { completeTimes, localPlan, timeOrder } from '@/ts/rotationPlan'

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
    ui_font: '',
    library_layout: 'comfortable',
    library_sort: 'newest',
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
  it('freezes the remaining delay through a temporarily unavailable display list', async () => {
    const { rotation, connected, paths, scope } = setup({ A: start })
    paths.set('A', '/library/a')
    rotation.sync()
    await vi.advanceTimersByTimeAsync(50_000)
    connected.clear()
    rotation.setPaused(true)
    await vi.advanceTimersByTimeAsync(120_000)
    connected.add('A')
    rotation.setPaused(false)
    rotation.sync()
    expect(rotation.queueNextAt.value).toBe(Date.now() + 10_000)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(paths.get('A')).toBe('/library/b')
    scope.stop()
  })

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

  it.each(['sequential', 'shuffle'] as const)(
    'waits for resume before starting a %s queue on a different wallpaper',
    async (mode) => {
      const { rotation, paths, apply, scope } = setup()
      paths.set('A', '/library/other')
      rotation.setPaused(true)
      await rotation.saveQueue({ ...start, mode })
      await vi.advanceTimersByTimeAsync(120_000)
      expect(apply).not.toHaveBeenCalled()
      expect(paths.get('A')).toBe('/library/other')
      rotation.setPaused(false)
      await vi.advanceTimersByTimeAsync(0)
      expect(apply).toHaveBeenCalledOnce()
      expect(rotation.queueNextAt.value).toBe(Date.now() + 60_000)
      scope.stop()
    }
  )

  it('defers the first interval queue item until battery pause ends', async () => {
    const { rotation, settings, onBattery, paths, apply, scope } = setup()
    settings.value.pause_battery = true
    onBattery.mockResolvedValue(true)
    await rotation.saveQueue(start)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(apply).not.toHaveBeenCalled()
    onBattery.mockResolvedValue(false)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(paths.get('A')).toBe('/library/a')
    expect(apply).toHaveBeenCalledOnce()
    expect(rotation.queueNextAt.value).toBe(Date.now() + 60_000)
    scope.stop()
  })

  it('uses edits made to a deferred first item and clears the start after a manual skip', async () => {
    const { rotation, paths, apply, scope } = setup()
    rotation.setPaused(true)
    await rotation.saveQueue(start)
    await rotation.saveQueue({ ...start, ids: ['c', 'a', 'b'] })
    rotation.setPaused(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(paths.get('A')).toBe('/library/c')
    await rotation.saveQueue({ ...start, enabled: false })
    paths.clear()
    rotation.setPaused(true)
    await rotation.saveQueue(start)
    rotation.setPaused(false)
    await rotation.advanceQueue()
    expect(paths.get('A')).toBe('/library/a')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(paths.get('A')).toBe('/library/b')
    expect(apply).toHaveBeenCalledTimes(3)
    scope.stop()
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
    rotation.forget(new Set(['c']))
    expect(rotation.queue.value).toEqual({ ids: ['b'], interval: 1, enabled: false })
    expect(settings.value.queues.A.ids).toEqual(['a', 'b'])
    expect(vi.getTimerCount()).toBe(1)
    rotation.forget(new Set(['b']))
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

const local = (hour: number, minute = 0, day = 7) => new Date(2026, 3, day, hour, minute).getTime()
const timed = {
  ...start,
  mode: 'schedule' as const,
  times: { a: '18:00', b: '06:00', c: '12:00' }
}

describe('local schedules', () => {
  it('keeps existing unavailable members and their times across edits until explicitly removed', async () => {
    const prior = {
      ...timed,
      ids: ['a', 'missing', 'b', 'c'],
      times: { ...timed.times, missing: '08:00' }
    }
    const { rotation, settings, scope } = setup({ A: prior })
    expect(rotation.queueItems.value).toHaveLength(3)
    await rotation.saveQueue({ ...prior, enabled: false })
    expect(settings.value.queues.A).toEqual({ ...prior, enabled: false })
    await rotation.saveQueue({ ...prior, enabled: false, ids: ['c', 'missing', 'a', 'new'] })
    expect(settings.value.queues.A.ids).toEqual(['c', 'missing', 'a'])
    expect(settings.value.queues.A.times).toEqual({ c: '12:00', missing: '08:00', a: '18:00' })
    rotation.forget(new Set(['missing']))
    expect(settings.value.queues.A.ids).toEqual(['c', 'a'])
    expect(settings.value.queues.A.times).toEqual({ c: '12:00', a: '18:00' })
    scope.stop()
  })

  it('wraps through local midnight and respects exact start minutes', () => {
    expect(localPlan(timed, local(5, 59))).toEqual({ active: 'a', nextAt: local(6) })
    expect(localPlan(timed, local(6))).toEqual({ active: 'b', nextAt: local(12) })
    expect(localPlan(timed, local(18))).toEqual({ active: 'a', nextAt: local(6, 0, 8) })
    expect(timeOrder(timed)).toEqual(['b', 'c', 'a'])
  })

  it('adds non-conflicting times, keeps old choices and rejects invalid or duplicate times before saving', async () => {
    const { rotation, persist, scope } = setup()
    expect(completeTimes(start.ids)).toEqual({ a: '00:00', b: '08:00', c: '16:00' })
    expect(completeTimes(start.ids, { a: '12:00', b: '16:00', deleted: '06:00' })).toEqual({
      a: '12:00',
      b: '16:00',
      c: '16:01'
    })
    expect(completeTimes(Array.from({ length: 1441 }, (_, i) => String(i)))).toBeUndefined()
    for (const a of ['12:00', '09:60', '24:00', '8:00', '']) {
      await expect(rotation.saveQueue({ ...timed, times: { ...timed.times, a } })).rejects.toThrow(
        '起始时间'
      )
    }
    expect(persist).not.toHaveBeenCalled()
    await rotation.saveQueue({ ...timed, enabled: false })
    await rotation.saveQueue({ ...rotation.queue.value, mode: 'shuffle', ids: ['a', 'b'] })
    expect(rotation.queue.value.times).toEqual({ a: '18:00', b: '06:00' })
    scope.stop()
  })

  it('adopts the current slot on start, changes live and leaves a manual skip alone until the next slot', async () => {
    vi.setSystemTime(local(11, 59))
    const { rotation, paths, scope, apply } = setup()
    paths.set('A', '/library/a')
    await rotation.saveQueue(timed)
    expect(paths.get('A')).toBe('/library/b')
    expect(rotation.queueNextAt.value).toBe(local(12))
    await rotation.advanceQueue()
    rotation.sync()
    expect(paths.get('A')).toBe('/library/c')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(apply).toHaveBeenCalledTimes(2)
    expect(rotation.queueNextAt.value).toBe(local(18))
    await rotation.saveQueue({ ...timed, times: { ...timed.times, c: '12:30' } })
    expect(paths.get('A')).toBe('/library/b')
    expect(rotation.queueNextAt.value).toBe(local(12, 30))
    rotation.forget(new Set(['c']))
    await vi.advanceTimersByTimeAsync(0)
    expect(rotation.queueNextAt.value).toBe(local(18))
    expect(rotation.queue.value.times).toEqual({ a: '18:00', b: '06:00' })
    scope.stop()
  })

  it('reconciles a restored item, clock changes, wake and hotplug without replaying missed slots', async () => {
    vi.setSystemTime(local(13))
    const { rotation, paths, connected, scope, apply } = setup({ A: timed })
    paths.set('A', '/library/b')
    rotation.sync()
    await vi.advanceTimersByTimeAsync(0)
    expect(paths.get('A')).toBe('/library/c')
    vi.setSystemTime(local(9, 45, 8))
    rotation.sync()
    await vi.advanceTimersByTimeAsync(0)
    expect(paths.get('A')).toBe('/library/b')
    expect(rotation.queueNextAt.value).toBe(local(12, 0, 8))
    connected.delete('A')
    rotation.sync()
    expect(vi.getTimerCount()).toBe(0)
    vi.setSystemTime(local(1, 15, 9))
    connected.add('A')
    rotation.sync()
    await vi.advanceTimersByTimeAsync(0)
    expect(paths.get('A')).toBe('/library/a')
    expect(apply).toHaveBeenCalledTimes(3)
    scope.stop()
  })

  it('resumes at local time after manual and battery pauses with no work during the pause', async () => {
    vi.setSystemTime(local(7))
    const { rotation, settings, onBattery, apply, paths, scope } = setup({ A: timed })
    paths.set('A', '/library/b')
    rotation.sync()
    rotation.setPaused(true)
    vi.setSystemTime(local(17, 59))
    rotation.sync()
    expect(vi.getTimerCount()).toBe(0)
    settings.value.pause_battery = true
    onBattery.mockResolvedValue(true)
    rotation.setPaused(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(apply).not.toHaveBeenCalled()
    onBattery.mockResolvedValue(false)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(apply).toHaveBeenCalledOnce()
    expect(paths.get('A')).toBe('/library/a')
    expect(rotation.queueNextAt.value).toBe(local(6, 0, 8))
    scope.stop()
  })

  it('catches a boundary crossed while preparing the previous slot', async () => {
    vi.setSystemTime(local(12) - 1000)
    const { rotation, apply, paths, scope } = setup()
    apply.mockImplementationOnce(async (id, cell) => {
      vi.setSystemTime(local(12) + 1000)
      paths.set(id, cell.path)
    })
    await rotation.saveQueue(timed)
    await vi.advanceTimersByTimeAsync(0)
    expect(paths.get('A')).toBe('/library/c')
    expect(rotation.queueNextAt.value).toBe(local(18))
    scope.stop()
  })

  it('keeps a valid earlier slot when the next slot cannot play', async () => {
    vi.setSystemTime(local(11, 59))
    const { rotation, apply, paths, scope } = setup()
    await rotation.saveQueue(timed)
    apply.mockRejectedValueOnce(Error('missing'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(paths.get('A')).toBe('/library/b')
    expect(rotation.queueError.value).toContain('跳过 1')
    expect(rotation.queueNextAt.value).toBe(local(18))
    scope.stop()
  })
})

it('never repeats a wallpaper immediately in shuffle mode, even after a failed candidate', async () => {
  const { rotation, paths, apply, scope } = setup()
  await rotation.saveQueue({ ...start, mode: 'shuffle' })
  const current = paths.get('A')
  apply.mockRejectedValueOnce(new Error('broken'))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(paths.get('A')).not.toBe(current)
  expect(new Set(apply.mock.calls.map(([, cell]) => cell.path)).size).toBe(3)
  for (let i = 0; i < 12; i++) {
    const previous = paths.get('A')
    await rotation.advanceQueue()
    expect(paths.get('A')).not.toBe(previous)
  }
  scope.stop()
})
