import { beforeEach, describe, expect, it, vi } from 'vitest'
import { executeAgentRequest } from '@/ts/agent'
import { uncommittedStyle } from '@/ts/operations'
import type { useWallpaperStore } from '@/store'

const api = vi.hoisted(() => ({ invoke: vi.fn(), hasVisibleModal: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@/store', () => ({}))
vi.mock('@/ts/library', () => ({ hasVisibleModal: api.hasVisibleModal }))

function mockStore() {
  const store = {
    wpList: [{ path: 'C:\\Wallitor\\resource\\19' }],
    displays: [{ id: 'A' }, { id: 'B' }],
    targets: [{ id: 'A' }, { id: 'B' }, { id: 'all' }],
    settingsReady: true,
    applying: false,
    loading: false,
    targetId: 'A',
    refreshDisplays: vi.fn(),
    loadWallpapers: vi.fn(),
    applyWallpaper: vi.fn(),
    selectTarget(id: string) {
      this.targetId = id
    }
  }
  return store as unknown as ReturnType<typeof useWallpaperStore>
}

beforeEach(() => {
  uncommittedStyle.value = false
  vi.resetAllMocks()
})

describe('Local agent receipts', () => {
  it('waits out a concurrent startup scan before returning display targets', async () => {
    vi.useFakeTimers()
    try {
      const store = mockStore()
      vi.mocked(store.refreshDisplays).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
      const response = executeAgentRequest(store, { requestId: 1, action: 'displays' })
      await vi.advanceTimersByTimeAsync(100)
      await expect(response).resolves.toMatchObject({ selected: 'A' })
      expect(store.refreshDisplays).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses only the pending request ID for an import and never starts playback', async () => {
    const store = mockStore()
    api.invoke.mockResolvedValue({ id: '19' })
    const result = await executeAgentRequest(store, { requestId: 5, action: 'import' })
    expect(api.invoke).toHaveBeenCalledWith('agent_execute', { requestId: 5 })
    expect(store.loadWallpapers).toHaveBeenCalledTimes(1)
    expect(store.applyWallpaper).not.toHaveBeenCalled()
    expect(result).toEqual({ id: '19' })
  })

  it('reports the committed ID on a failed refresh to avoid a second import', async () => {
    const store = mockStore()
    api.invoke.mockResolvedValue({ id: '27' })
    vi.mocked(store.loadWallpapers).mockRejectedValue(new Error('Read failed'))
    await expect(executeAgentRequest(store, { requestId: 2, action: 'import' })).resolves.toEqual({
      id: '27',
      warning: expect.any(String)
    })
  })

  it('declines updates during editing and apply while styles are unsaved', async () => {
    const store = mockStore()
    api.hasVisibleModal.mockReturnValueOnce(true)
    await expect(
      executeAgentRequest(store, { requestId: 3, action: 'update', id: '19' })
    ).rejects.toThrow(/editing/)
    uncommittedStyle.value = true
    await expect(
      executeAgentRequest(store, { requestId: 4, action: 'apply', id: '19', display: null })
    ).rejects.toThrow(/editing/)
    expect(api.invoke).not.toHaveBeenCalled()
    expect(store.applyWallpaper).not.toHaveBeenCalled()
  })

  it.each(['dialog', 'draft'])(
    'cancels apply before changing targets when editing starts during refresh (%s)',
    async (edit) => {
      const store = mockStore()
      const select = vi.spyOn(store, 'selectTarget')
      vi.mocked(store.refreshDisplays).mockImplementationOnce(async () => {
        if (edit === 'dialog') api.hasVisibleModal.mockReturnValue(true)
        else uncommittedStyle.value = true
        return true
      })
      await expect(
        executeAgentRequest(store, { requestId: 5, action: 'apply', id: '19', display: 'B' })
      ).rejects.toThrow(/editing/)
      expect(select).not.toHaveBeenCalled()
      expect(store.applyWallpaper).not.toHaveBeenCalled()
    }
  )

  it('still lists displays while editing', async () => {
    const store = mockStore()
    uncommittedStyle.value = true
    await expect(
      executeAgentRequest(store, { requestId: 6, action: 'displays' })
    ).resolves.toMatchObject({ selected: 'A', displays: store.displays })
    expect(store.applyWallpaper).not.toHaveBeenCalled()
  })

  it('rejects unknown targets and restores selection if a player rejects a file', async () => {
    const store = mockStore()
    const request = { requestId: 4, action: 'apply' as const, id: '19', display: 'B' }
    await expect(executeAgentRequest(store, { ...request, display: 'C' })).rejects.toThrow(
      /display/
    )
    await expect(executeAgentRequest(store, { ...request, id: '17' })).rejects.toThrow(/wallpaper/)
    expect(store.applyWallpaper).not.toHaveBeenCalled()
    vi.mocked(store.applyWallpaper).mockRejectedValueOnce(new Error('Decode failed'))
    await expect(executeAgentRequest(store, request)).rejects.toThrow(/Decode/)
    expect(store.targetId).toBe('A')
    await expect(executeAgentRequest(store, request)).resolves.toEqual({ id: '19', display: 'B' })
    expect(store.targetId).toBe('B')
  })
})
