import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { locale, t } from '@/i18n'
import type { Cell } from '@/ts/types'
import { canRestart } from '@/ts/operations'
import {
  checkWorkshopUpdates,
  installFromWorkshop,
  officialWorkshop,
  saveWorkshopSource,
  workshopUpdate
} from '@/ts/workshop'

const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  confirm: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  info: vi.fn()
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('element-plus', () => ({ ElMessage: api, ElMessageBox: api }))

const id = '00000000-0000-4000-8000-000000000001'
const url = 'https://wallitor.cast1e.top/workshop/?id=' + id
const release = {
  id,
  baseUrl: officialWorkshop,
  version: '1.2.0',
  title: 'Tide Clock',
  description: 'A glass clock',
  minAppVersion: '1.4.1',
  permissions: ['audio.spectrum', 'system.theme'],
  format: 'html',
  mediaType: 'html',
  sha256: 'b'.repeat(64),
  downloadUrl: '/api/v1/wallpapers/' + id + '/versions/1.2.0/download',
  notes: 'Preserve this field',
  tags: ['Clock']
}

function item(version?: string): Cell {
  return {
    img: '',
    path: 'resource/7',
    config: {
      option: { mute: true },
      name: 'Clock',
      info: { created: 0, description: '', entry_point: 'page.html', media_type: 'html' },
      workshop: version ? { id, version, sha256: 'a'.repeat(64) } : undefined
    }
  }
}

function library() {
  return {
    wpList: [item('1.0.0')],
    guardedWallpaperUpdate: vi.fn(async (localId: string, write: () => Promise<{ id: string }>) => {
      expect(localId).toBe('7')
      expect(canRestart.value).toBe(false)
      return write()
    }),
    loadWallpapers: vi.fn(async () => true)
  }
}

beforeEach(() => vi.resetAllMocks())
afterEach(() => {
  locale.value = 'zh-CN'
})

it('skips local-only cells and silently checks linked versions once without downloading', async () => {
  await checkWorkshopUpdates([item()])
  expect(api.invoke).not.toHaveBeenCalled()
  api.invoke
    .mockResolvedValueOnce(officialWorkshop)
    .mockRejectedValueOnce('wallitor:workshopOffline')
    .mockResolvedValueOnce(release)
  await checkWorkshopUpdates([item(), item('0.9.0'), item('1.0.0'), item('1.0.0')])
  expect(api.invoke).toHaveBeenCalledTimes(3)
  expect(api.invoke).toHaveBeenLastCalledWith('workshop_release', {
    input: id,
    installed: '1.0.0',
    expectedBaseUrl: officialWorkshop,
    language: 'zh-CN'
  })
  expect(workshopUpdate(item('1.0.0'))).toBe('1.2.0')
  expect(workshopUpdate(item('1.2.0'))).toBeUndefined()
  expect(api.confirm).not.toHaveBeenCalled()
  expect(api.error).not.toHaveBeenCalled()
})

it('shows the requested data channels and never installs after cancellation', async () => {
  const store = library()
  api.invoke.mockResolvedValueOnce(release)
  api.confirm.mockRejectedValueOnce('cancel')
  expect(await installFromWorkshop(store, id)).toBe(false)
  const prompt = JSON.stringify(api.confirm.mock.calls[0][0].children)
  expect(prompt).toContain(t('permissionsAudio'))
  expect(prompt).toContain(t('permissionsTheme'))
  expect(prompt).toContain(t('workshopDefaults'))
  expect(api.invoke).toHaveBeenCalledTimes(1)
  expect(store.loadWallpapers).not.toHaveBeenCalled()
  expect(api.error).not.toHaveBeenCalled()
})

it('sends the complete approved metadata for a fresh import, then reloads the library', async () => {
  locale.value = 'en'
  const store = library()
  api.invoke.mockResolvedValueOnce(release).mockResolvedValueOnce('7')
  api.confirm.mockResolvedValueOnce('confirm')
  expect(await installFromWorkshop(store, ' ' + url + ' ')).toBe(true)
  expect(api.invoke).toHaveBeenNthCalledWith(1, 'workshop_release', {
    input: url,
    language: 'en',
    installed: null
  })
  expect(api.invoke).toHaveBeenNthCalledWith(2, 'install_workshop', {
    release,
    localId: null,
    language: 'en'
  })
  expect(store.guardedWallpaperUpdate).not.toHaveBeenCalled()
  expect(store.loadWallpapers).toHaveBeenCalledOnce()
  expect(api.success).toHaveBeenCalledWith(t('added'))
})

it('updates a linked project through the player guard even if refreshing after commit fails', async () => {
  const store = library()
  const project = { ...release, format: 'wallitor' }
  api.invoke
    .mockResolvedValueOnce(officialWorkshop)
    .mockResolvedValueOnce(project)
    .mockResolvedValueOnce('7')
  api.confirm.mockResolvedValueOnce('confirm')
  store.loadWallpapers.mockRejectedValueOnce(new Error('offline'))
  expect(await installFromWorkshop(store, item('1.0.0'))).toBe(true)
  expect(JSON.stringify(api.confirm.mock.calls[0][0].children)).toContain(t('workshopRevoke'))
  expect(store.guardedWallpaperUpdate).toHaveBeenCalledOnce()
  expect(api.invoke).toHaveBeenLastCalledWith('install_workshop', {
    release: project,
    localId: '7',
    language: 'zh-CN'
  })
  expect(api.warning).toHaveBeenCalledWith(t('workshopRefresh'))
  expect(api.error).not.toHaveBeenCalled()
  expect(canRestart.value).toBe(true)
})

it('does not install after the details panel closes or the release uses an unknown permission', async () => {
  const store = library()
  api.invoke.mockResolvedValueOnce(release)
  expect(await installFromWorkshop(store, id, () => false)).toBe(false)
  api.invoke.mockResolvedValueOnce({ ...release, permissions: ['unknown'] })
  expect(await installFromWorkshop(store, id)).toBe(false)
  expect(api.confirm).not.toHaveBeenCalled()
  expect(api.error).toHaveBeenCalledWith(t('workshopIncompatible'))
})

it('clears a stale badge and reports a locally changed file without claiming success', async () => {
  const store = library()
  const cell = item('1.0.0')
  api.invoke.mockResolvedValueOnce(officialWorkshop).mockResolvedValueOnce(null)
  expect(await installFromWorkshop(store, cell)).toBe(false)
  expect(workshopUpdate(cell)).toBeUndefined()
  expect(api.info).toHaveBeenCalledWith(t('latestVersion'))
  api.invoke
    .mockResolvedValueOnce(officialWorkshop)
    .mockResolvedValueOnce(release)
    .mockRejectedValueOnce('wallitor:workshopChanged')
  api.confirm.mockResolvedValueOnce('confirm')
  expect(await installFromWorkshop(store, cell)).toBe(false)
  expect(api.error).toHaveBeenCalledWith(t('workshopChanged'))
  expect(api.success).not.toHaveBeenCalled()
  expect(store.loadWallpapers).not.toHaveBeenCalled()
  expect(canRestart.value).toBe(true)
})

it('checks only works from the active source and never updates across mirrors', async () => {
  const original = item('1.0.0')
  const mirror = 'https://mirror.example.org/curated'
  const copy = item('1.0.0')
  copy.config.workshop!.base_url = mirror
  api.invoke.mockResolvedValueOnce(mirror).mockResolvedValueOnce({ ...release, baseUrl: mirror })
  await checkWorkshopUpdates([original, copy])
  expect(api.invoke).toHaveBeenCalledTimes(2)
  expect(api.invoke).toHaveBeenLastCalledWith(
    'workshop_release',
    expect.objectContaining({ expectedBaseUrl: mirror })
  )
  expect(workshopUpdate(copy)).toBe(release.version)
  api.invoke.mockResolvedValueOnce(mirror)
  expect(await installFromWorkshop(library(), original)).toBe(false)
  expect(api.error).toHaveBeenCalledWith(t('workshopSourceChanged'))
  expect(api.invoke).toHaveBeenCalledTimes(3)
  api.invoke.mockResolvedValueOnce(officialWorkshop)
  await saveWorkshopSource('  ', mirror)
  expect(api.invoke).toHaveBeenLastCalledWith('set_workshop_source', { baseUrl: '' })
  expect(workshopUpdate(copy)).toBeUndefined()
  expect(api.confirm).not.toHaveBeenCalled()
})

it('discards late update checks after changing source', async () => {
  let finish!: (value: typeof release) => void
  const pending = new Promise<typeof release>((resolve) => {
    finish = resolve
  })
  const cell = item('1.0.0')
  api.invoke.mockResolvedValueOnce(officialWorkshop).mockReturnValueOnce(pending)
  const checking = checkWorkshopUpdates([cell])
  await vi.waitFor(() => expect(api.invoke).toHaveBeenCalledTimes(2))
  const mirror = 'https://mirror.example.org'
  api.invoke.mockResolvedValueOnce(mirror)
  await saveWorkshopSource(mirror, officialWorkshop)
  finish(release)
  await checking
  expect(workshopUpdate(cell)).toBeUndefined()
})

it('keeps existing update badges when Rust normalizes the input to the same source', async () => {
  const cell = item('0.8.0')
  api.invoke.mockResolvedValueOnce(officialWorkshop).mockResolvedValueOnce(release)
  await checkWorkshopUpdates([cell])
  expect(workshopUpdate(cell)).toBe(release.version)
  api.invoke.mockResolvedValueOnce(officialWorkshop)
  await saveWorkshopSource('https://WALLITOR.cast1e.top:443/', officialWorkshop)
  expect(workshopUpdate(cell)).toBe(release.version)
})

it('requires a refreshed detail before confirming a changed release for imports and updates', async () => {
  const store = library()
  const stale = { baseUrl: officialWorkshop, expectedVersion: '1.1.0' }
  api.invoke.mockResolvedValueOnce(release).mockResolvedValueOnce(release)
  expect(await installFromWorkshop(store, id, () => true, stale)).toBe(false)
  expect(await installFromWorkshop(store, item('1.0.0'), () => true, stale)).toBe(false)
  expect(api.warning).toHaveBeenCalledWith(t('workshopVersionChanged'))
  expect(api.confirm).not.toHaveBeenCalled()
  expect(api.invoke).toHaveBeenCalledTimes(2)
  expect(store.guardedWallpaperUpdate).not.toHaveBeenCalled()

  const refreshed = { ...stale, expectedVersion: release.version }
  api.invoke.mockResolvedValueOnce(release).mockResolvedValueOnce('7')
  api.confirm.mockResolvedValueOnce('confirm')
  expect(await installFromWorkshop(store, item('1.0.0'), () => true, refreshed)).toBe(true)
  expect(api.invoke).toHaveBeenLastCalledWith('install_workshop', {
    release,
    language: 'zh-CN',
    localId: '7'
  })
})

it('pins the selected release and source at review and install', async () => {
  const selection = { baseUrl: officialWorkshop, expectedVersion: '1.2.0', version: '1.2.0' }
  api.invoke.mockResolvedValueOnce({ ...release, version: '2.0.0' })
  expect(await installFromWorkshop(library(), id, () => true, selection)).toBe(false)
  api.invoke.mockResolvedValueOnce({ ...release, baseUrl: 'https://example.org' })
  expect(await installFromWorkshop(library(), id, () => true, selection)).toBe(false)
  expect(api.confirm).not.toHaveBeenCalled()
  api.invoke.mockResolvedValueOnce(release).mockResolvedValueOnce('7')
  api.confirm.mockResolvedValueOnce('confirm')
  expect(await installFromWorkshop(library(), id, () => true, selection)).toBe(true)
  expect(api.invoke).toHaveBeenLastCalledWith('install_workshop', {
    release,
    language: 'zh-CN',
    localId: null,
    version: '1.2.0'
  })
})
