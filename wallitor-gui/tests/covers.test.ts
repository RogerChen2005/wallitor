import { afterEach, expect, it, vi } from 'vitest'
import { loadCover, releaseCovers } from '@/ts/covers'
import type { Cell } from '@/ts/types'

const api = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: api.invoke,
  convertFileSrc: (id: string) => id
}))

function video(): Cell {
  return {
    path: 'C:\\Wallitor\\resource\\19',
    img: '',
    config: {
      name: 'Sky',
      option: { mute: true },
      info: { media_type: 'video', description: '', entry_point: 'scene.mp4', created: 1 }
    }
  }
}

afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('reuses one cached frame for a visible video with no manual cover', async () => {
  const cell = video()
  api.invoke.mockResolvedValue(new Uint8Array([255, 216, 255, 217]).buffer)
  await Promise.all([loadCover(cell), loadCover(cell)])
  expect(api.invoke).toHaveBeenCalledTimes(1)
  expect(api.invoke).toHaveBeenCalledWith('get_thumbnail', { id: '19' })
  expect(cell.img).toMatch(/^blob:/)
  releaseCovers([cell])
})

it('lets the next visible tile retry a failed thumbnail read and shares that retry', async () => {
  const cell = video()
  api.invoke
    .mockRejectedValueOnce(new Error('temporary read failure'))
    .mockResolvedValue(new Uint8Array([255, 216, 255, 217]).buffer)
  await loadCover(cell)
  expect(cell.img).toBe('')
  expect(api.invoke).toHaveBeenCalledOnce()

  await Promise.all([loadCover(cell), loadCover(cell)])
  expect(api.invoke).toHaveBeenCalledTimes(2)
  expect(cell.img).toMatch(/^blob:/)
  await loadCover(cell)
  expect(api.invoke).toHaveBeenCalledTimes(2)
  releaseCovers([cell])
})

it('ties a new frame to the entry point read before decoding', async () => {
  const cell = video()
  const bytes = [255, 216, 255, 217]
  const player = {
    videoWidth: 640,
    videoHeight: 360,
    removeAttribute: vi.fn(),
    load: vi.fn(),
    onseeked: vi.fn()
  }
  const canvas = {
    getContext: () => ({ drawImage: vi.fn() }),
    toBlob: (emit: (blob: Blob) => void) => emit(new Blob([new Uint8Array(bytes)]))
  }
  vi.stubGlobal('document', {
    createElement: (tag: string) => (tag === 'video' ? player : canvas)
  })
  api.invoke.mockResolvedValue(new ArrayBuffer(0))
  const pending = loadCover(cell)
  await Promise.resolve()
  cell.config.info.entry_point = 'replacement.webm'
  player.onseeked()
  await pending
  expect(api.invoke).toHaveBeenCalledWith('save_video_cover', {
    id: '19',
    entryPoint: 'scene.mp4',
    bytes
  })
  releaseCovers([cell])
})

it('stops retired cells before decoding or publishing a frame', async () => {
  const cell = video()
  api.invoke.mockResolvedValue(new ArrayBuffer(0))
  const createElement = vi.fn()
  vi.stubGlobal('document', { createElement })
  const pending = loadCover(cell)
  releaseCovers([cell])
  await pending
  expect(createElement).not.toHaveBeenCalled()
  expect(api.invoke).toHaveBeenCalledTimes(1)
  expect(cell.img).toBe('')
})
