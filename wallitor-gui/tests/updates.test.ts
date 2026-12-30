import { beforeEach, expect, it, vi } from 'vitest'
import { t } from '@/i18n'
import { availableUpdate, checkingUpdates, checkForUpdates, openGitHub } from '@/ts/updates'

const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  diagnostic: vi.fn(),
  success: vi.fn(),
  error: vi.fn()
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@/ts/diagnostics', () => ({ recordDiagnostic: api.diagnostic }))
vi.mock('element-plus', () => ({ ElMessage: api }))

beforeEach(() => {
  vi.resetAllMocks()
  availableUpdate.value = null
})

it('keeps startup checks silent when offline or up to date, then allows a manual retry', async () => {
  api.invoke.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null)
  await checkForUpdates(false)
  expect(api.diagnostic).toHaveBeenLastCalledWith('update', 'failed')
  await checkForUpdates(false)
  expect(api.diagnostic).toHaveBeenLastCalledWith('update', 'ok')
  expect(api.error).not.toHaveBeenCalled()
  expect(api.success).not.toHaveBeenCalled()
  expect(checkingUpdates.value).toBe(false)
  api.invoke.mockRejectedValueOnce(new Error('rate limited'))
  await checkForUpdates()
  expect(api.error).toHaveBeenCalledWith(t('updateFailed'))
})

it('coalesces automatic and manual requests and reports the result only once', async () => {
  api.invoke.mockResolvedValueOnce(null)
  const automatic = checkForUpdates(false)
  expect(checkingUpdates.value).toBe(true)
  await Promise.all([automatic, checkForUpdates(), checkForUpdates()])
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith('check_for_updates')
  expect(api.success).toHaveBeenCalledExactlyOnceWith(t('latestVersion'))
  expect(checkingUpdates.value).toBe(false)
})

it('only opens the fixed release page on demand and preserves the download action after an open error', async () => {
  api.invoke.mockResolvedValueOnce('1.3.0')
  await checkForUpdates(false)
  expect(availableUpdate.value).toBe('1.3.0')
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith('check_for_updates')
  api.invoke.mockRejectedValueOnce(new Error('browser unavailable'))
  await openGitHub('releases')
  expect(api.invoke).toHaveBeenLastCalledWith('open_github', { page: 'releases' })
  expect(api.error).toHaveBeenCalledWith(t('openReleaseFailed'))
  expect(availableUpdate.value).toBe('1.3.0')
})

it('opens the repository independently of update checks and reports browser errors', async () => {
  api.invoke
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('browser unavailable'))
  await openGitHub('repository')
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith('open_github', { page: 'repository' })
  expect(api.error).not.toHaveBeenCalled()
  await openGitHub('repository')
  expect(api.error).toHaveBeenCalledExactlyOnceWith(t('openRepositoryFailed'))
})
