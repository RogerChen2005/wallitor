import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createDisplayRefresh } from '@/store/displayRefresh'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('keeps an event that arrives during a poll and retries a busy refit', async () => {
  let finish!: (checked: boolean) => void
  const check = vi
    .fn<(force: boolean) => Promise<boolean>>()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    .mockResolvedValueOnce(false)
    .mockResolvedValue(true)
  const monitor = createDisplayRefresh(check)
  const pending = monitor.refresh()
  monitor.notify()
  await vi.advanceTimersByTimeAsync(500)
  expect(check.mock.calls).toEqual([[false]])
  finish(true)
  await pending
  await vi.advanceTimersByTimeAsync(500)
  expect(check.mock.calls).toEqual([[false], [true], [true]])
  await vi.advanceTimersByTimeAsync(10_000)
  expect(check).toHaveBeenCalledTimes(4)
  monitor.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

it('does not queue recovery work after disposal', async () => {
  const check = vi.fn(async () => false)
  const monitor = createDisplayRefresh(check)
  monitor.notify()
  monitor.dispose()
  monitor.notify()
  await monitor.refresh()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(check).not.toHaveBeenCalled()
})
