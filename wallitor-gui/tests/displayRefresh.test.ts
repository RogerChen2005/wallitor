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

it('coalesces lost players and suppresses a rapid crash loop without losing Explorer events', async () => {
  const check = vi.fn<(force: boolean) => Promise<boolean>>().mockResolvedValue(true)
  const monitor = createDisplayRefresh(check)
  monitor.playerLost()
  monitor.playerLost()
  await vi.advanceTimersByTimeAsync(500)
  monitor.playerLost()
  await vi.advanceTimersByTimeAsync(1500)
  expect(check.mock.calls).toEqual([[false]])
  monitor.notify()
  await vi.advanceTimersByTimeAsync(250)
  expect(check.mock.calls).toEqual([[false], [true]])
  monitor.dispose()
})

it('does not mistake a slow player timeout for sleep when the regular poll is running', async () => {
  let finish!: (result: boolean) => void
  const check = vi
    .fn<(force: boolean) => Promise<boolean>>()
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          finish = done
        })
    )
    .mockResolvedValue(true)
  const monitor = createDisplayRefresh(check)
  const pending = monitor.refresh()
  for (let i = 0; i < 3; i++) {
    await vi.advanceTimersByTimeAsync(10_000)
    await monitor.refresh()
  }
  await vi.advanceTimersByTimeAsync(1000)
  finish(true)
  await pending
  await vi.advanceTimersByTimeAsync(9000)
  await monitor.refresh()
  expect(check.mock.calls).toEqual([[false], [false]])
  monitor.dispose()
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
