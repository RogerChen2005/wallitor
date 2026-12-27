import { beforeEach, describe, it, expect, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useWallpaperStore } from '@/store'
import {
  AUTO_PAUSE,
  PLAYER,
  SWITCH,
  type PlaybackRequest,
  type PlaybackResult
} from '@/ts/playback'
import type { Cell } from '@/ts/types'

const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  emitTo: vi.fn(),
  listen: vi.fn(),
  unlisten: vi.fn(),
  getByLabel: vi.fn(),
  destroy: vi.fn(),
  create: vi.fn()
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: api.listen, emitTo: api.emitTo }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class {
    static getByLabel = api.getByLabel
    constructor(label: string, options: { url: string }) {
      api.create(label, options)
    }
    once = vi.fn()
    destroy = api.destroy
  }
}))
vi.mock('@tauri-apps/plugin-autostart', () => ({}))

const cell: Cell = {
  path: 'C:\\Wallitor\\resource\\1700000000',
  img: '',
  config: {
    name: 'A',
    info: { created: 1, description: '', media_type: 'video', entry_point: 'A.mp4' },
    option: { mute: true }
  }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  api.destroy.mockResolvedValue(undefined)
  api.listen.mockResolvedValue(api.unlisten)
})

describe('wallpaper library', () => {
  it('passes a directory ID for deletion, not the Windows path, and refreshes', async () => {
    const store = useWallpaperStore()
    api.invoke.mockResolvedValueOnce(true).mockResolvedValueOnce('{"files":{}}')
    await store.deleteWallpaper(cell)
    expect(api.invoke).toHaveBeenCalledWith('del_folder', { id: '1700000000' })
    expect(api.invoke).toHaveBeenLastCalledWith('read_resource_dir')
  })

  it('keeps valid entries when another configuration is corrupt', async () => {
    const store = useWallpaperStore()
    api.invoke
      .mockResolvedValueOnce(
        JSON.stringify({
          files: {
            [cell.path]: { 'config.json': 'good' },
            broken: { 'config.json': 'bad' }
          }
        })
      )
      .mockResolvedValueOnce(new TextEncoder().encode(JSON.stringify(cell.config)))
      .mockResolvedValueOnce(new TextEncoder().encode('{'))
    await store.loadWallpapers()
    expect(store.wpList).toEqual([cell])
    expect(store.loadError).toContain('1')
  })

  it('blocks deletion until playback stops', async () => {
    const store = useWallpaperStore()
    store.currentPath = cell.path
    api.getByLabel.mockResolvedValue({ destroy: api.destroy })
    await expect(store.deleteWallpaper(cell)).rejects.toThrow('停止')
    expect(api.invoke).not.toHaveBeenCalled()
    await store.stopWallpaper()
    expect(api.destroy).toHaveBeenCalled()
    expect(store.currentPath).toBe('')
  })
})

describe('player acknowledgements', () => {
  it('only selects a wallpaper after confirmation and rejects concurrent applies', async () => {
    const store = useWallpaperStore()
    const pending = store.applyWallpaper(cell)
    await expect(store.applyWallpaper(cell)).rejects.toThrow('稍后')
    await vi.waitFor(() => expect(api.create).toHaveBeenCalled())
    const { url } = api.create.mock.calls[0][1]
    const request: PlaybackRequest = JSON.parse(
      new URL(url, 'https://localhost').searchParams.get('request')!
    )
    expect(api.listen.mock.calls[0][0]).toBe(request.reply)
    expect(request.autoPause).toEqual({ maximized: true, fullscreen: true })
    expect(store.currentPath).toBe('')
    api.listen.mock.calls[0][1]({ payload: {} })
    await pending
    expect(store.currentPath).toBe(cell.path)
    expect(api.unlisten).toHaveBeenCalledOnce()
  })

  it.each([true, false])('handles a failed request with existing player = %s', async (existing) => {
    const store = useWallpaperStore()
    const previous = existing ? 'A' : ''
    store.currentPath = previous
    api.getByLabel.mockResolvedValue(existing ? { destroy: api.destroy } : null)
    const pending = store.applyWallpaper(cell)
    await vi.waitFor(() => expect(existing ? api.emitTo : api.create).toHaveBeenCalled())
    if (existing) expect(api.emitTo).toHaveBeenCalledWith(PLAYER, SWITCH, expect.any(Object))
    const payload: PlaybackResult = { error: 'failed' }
    api.listen.mock.calls[0][1]({ payload })
    await expect(pending).rejects.toThrow('failed')
    expect(api.destroy).toHaveBeenCalledTimes(existing ? 0 : 1)
    expect(store.currentPath).toBe(previous)
    expect(store.applying).toBe(false)
  })

  it('sends a fullscreen change to the current player and keeps it on the next switch', async () => {
    const store = useWallpaperStore()
    store.currentPath = 'active'
    api.invoke.mockResolvedValue(true)
    await store.saveSettings({ ...store.settings, pause_fullscreen: false })
    const policy = { maximized: true, fullscreen: false }
    expect(api.emitTo).toHaveBeenCalledWith(PLAYER, AUTO_PAUSE, policy)
    api.getByLabel.mockResolvedValue({ destroy: api.destroy })
    const pending = store.applyWallpaper(cell)
    await vi.waitFor(() =>
      expect(api.emitTo).toHaveBeenCalledWith(
        PLAYER,
        SWITCH,
        expect.objectContaining({ autoPause: policy })
      )
    )
    api.listen.mock.calls[0][1]({ payload: {} })
    await pending
  })

  it('stores both rules without contacting an inactive player', async () => {
    const store = useWallpaperStore()
    api.invoke.mockResolvedValue(true)
    const settings = { ...store.settings, pause_fullscreen: false, auto_pause: false }
    await store.saveSettings(settings)
    expect(api.invoke).toHaveBeenCalledWith('set_settings', { settings })
    expect(api.emitTo).not.toHaveBeenCalled()
  })

  it('restores both pause rules on a write failure', async () => {
    const store = useWallpaperStore()
    store.currentPath = 'active'
    api.invoke.mockResolvedValue(false)
    await expect(store.saveSettings({ ...store.settings, auto_pause: false })).rejects.toThrow(
      '设置'
    )
    expect(api.emitTo).toHaveBeenNthCalledWith(1, PLAYER, AUTO_PAUSE, {
      maximized: false,
      fullscreen: true
    })
    expect(api.emitTo).toHaveBeenNthCalledWith(2, PLAYER, AUTO_PAUSE, {
      maximized: true,
      fullscreen: true
    })
    expect(store.settings.auto_pause).toBe(true)
  })
})
