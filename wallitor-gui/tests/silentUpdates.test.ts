import { beforeEach, expect, it, vi } from 'vitest'
import {
  availableUpdate,
  deferUpdate,
  downloadProgress,
  installWhenIdle,
  silentUpdateAvailable,
  startManualUpdate,
  startupUpdates,
  updatePhase
} from '@/ts/updates'

const api = vi.hoisted(() => ({ invoke: vi.fn(), diagnostic: vi.fn(), error: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: api.invoke,
  Channel: class Channel {
    onmessage: (event: unknown) => void
    constructor(listener: (event: unknown) => void) {
      this.onmessage = listener
    }
  }
}))
vi.mock('@/ts/diagnostics', () => ({ recordDiagnostic: api.diagnostic }))
vi.mock('element-plus', () => ({ ElMessage: { error: api.error } }))

beforeEach(() => {
  vi.resetAllMocks()
  api.invoke.mockResolvedValue(undefined)
  availableUpdate.value = null
  updatePhase.value = 'notice'
  silentUpdateAvailable.value = false
})

it('does not contact GitHub with startup checks off', async () => {
  api.invoke.mockResolvedValueOnce(true)
  await startupUpdates(false, () => true)
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith('silent_update_available')
  expect(silentUpdateAvailable.value).toBe(true)
})

it.each([
  [false, true],
  [true, false]
])('requires a supported install (%s) and opt-in (%s)', async (installed, enabled) => {
  api.invoke.mockResolvedValueOnce(installed).mockResolvedValueOnce('1.3.1')
  await startupUpdates(true, () => enabled)
  expect(api.invoke).toHaveBeenCalledTimes(2)
  expect(availableUpdate.value).toBe('1.3.1')
  expect(updatePhase.value).toBe('notice')
})

it('prepares once and hands off only when idle, without a path from the webview', async () => {
  api.invoke.mockResolvedValueOnce(true).mockResolvedValueOnce('1.3.1')
  await startupUpdates(true, () => true)
  expect(updatePhase.value).toBe('ready')
  expect(api.invoke).toHaveBeenLastCalledWith(
    'prepare_silent_update',
    expect.objectContaining({ version: '1.3.1', manual: false })
  )
  const request = api.invoke.mock.calls[2]![1].request
  await installWhenIdle(true, false)
  expect(api.invoke).toHaveBeenCalledTimes(3)
  await Promise.all([installWhenIdle(true, true), installWhenIdle(true, true)])
  expect(api.invoke).toHaveBeenCalledTimes(4)
  expect(api.invoke).toHaveBeenLastCalledWith('install_silent_update', {
    version: '1.3.1',
    request
  })
})

it('does not install after the notice was dismissed during download', async () => {
  api.invoke
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce('1.3.1')
    .mockImplementationOnce(async () => {
      expect(updatePhase.value).toBe('downloading')
      deferUpdate()
    })
  await startupUpdates(true, () => true)
  await installWhenIdle(true, true)
  expect(updatePhase.value).toBe('deferred')
  expect(availableUpdate.value).toBe('1.3.1')
  expect(api.invoke).not.toHaveBeenCalledWith('install_silent_update', expect.anything())
})

it('respects an opt-out after verification', async () => {
  api.invoke.mockResolvedValueOnce(true).mockResolvedValueOnce('1.3.1')
  await startupUpdates(true, () => true)
  await installWhenIdle(false, true)
  await installWhenIdle(true, true)
  expect(updatePhase.value).toBe('deferred')
  expect(api.invoke).toHaveBeenLastCalledWith('defer_update', expect.anything())
})

it('tracks real bytes including unknown length, verifies, then waits for work to finish', async () => {
  availableUpdate.value = '1.3.1'
  silentUpdateAvailable.value = true
  deferUpdate()
  api.invoke.mockImplementationOnce(async (name, { progress, manual }) => {
    expect(name).toBe('prepare_silent_update')
    expect(manual).toBe(true)
    progress.onmessage({ received: 500, total: null, verifying: false })
    expect(downloadProgress.value).toEqual({ received: 500, total: null })
    progress.onmessage({ received: 1024, total: 1024, verifying: true })
    expect(downloadProgress.value.received).toBe(1024)
    expect(updatePhase.value).toBe('verifying')
  })
  await Promise.all([startManualUpdate(), startManualUpdate()])
  expect(updatePhase.value).toBe('ready')
  await installWhenIdle(false, false, false)
  expect(api.invoke).toHaveBeenCalledTimes(1)
  await installWhenIdle(false, false, true)
  expect(api.invoke).toHaveBeenLastCalledWith(
    'install_silent_update',
    expect.objectContaining({ version: '1.3.1' })
  )
})

it('allows a new attempt after cancellation and ignores late progress or stale failures', async () => {
  availableUpdate.value = '1.3.1'
  silentUpdateAvailable.value = true
  let finish!: () => void
  api.invoke.mockImplementationOnce(async (_name, { progress }) => {
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    progress.onmessage({ received: 101, total: 201, verifying: true })
    throw new Error('aborted')
  })
  const first = startManualUpdate()
  await Promise.resolve()
  deferUpdate()
  await startManualUpdate()
  expect(updatePhase.value).toBe('ready')
  finish()
  await first
  expect(updatePhase.value).toBe('ready')
  expect(downloadProgress.value.received).toBe(0)
  expect(api.error).not.toHaveBeenCalled()
  deferUpdate()
})

it('opens only the release page from the title bar for a portable install', async () => {
  availableUpdate.value = '1.3.1'
  deferUpdate()
  await startManualUpdate()
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith('open_github', { page: 'releases' })
})

it.each(['prepare_silent_update', 'install_silent_update'])(
  'falls back to the manual link if %s fails',
  async (failed) => {
    api.invoke.mockImplementation(async (name) => {
      if (name === failed) throw new Error('unavailable')
      if (name === 'silent_update_available') return true
      if (name === 'check_for_updates') return '1.3.1'
    })
    await startupUpdates(true, () => true)
    await installWhenIdle(true, true)
    await installWhenIdle(true, true)
    expect(api.invoke.mock.calls.filter(([name]) => name === failed)).toHaveLength(1)
    expect(availableUpdate.value).toBe('1.3.1')
    expect(updatePhase.value).toBe('notice')
    expect(api.diagnostic).toHaveBeenLastCalledWith('update', 'failed')
  }
)
