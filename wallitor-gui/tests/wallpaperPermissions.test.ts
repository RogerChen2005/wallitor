import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { canRestart } from '@/ts/operations'
import { channels, useWallpaperPermissions } from '@/ts/wallpaperPermissions'
import type { Cell } from '@/ts/types'
import samples from '../video/demoSnapshots.json'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))

const declaration = {
  requested: ['system.theme', 'audio.spectrum', 'desktop.icons'],
  granted: [],
  digest: 'first'
}

function cell(id = '3'): Cell {
  return {
    path: 'resource/' + id,
    img: '',
    config: {
      name: 'Tide',
      option: { mute: true },
      info: { media_type: 'html', entry_point: 'index.html', created: 1, description: '' }
    }
  }
}

function open() {
  const scope = effectScope()
  const target = ref(cell())
  const confirm = vi.fn().mockResolvedValue(true)
  const editor = scope.run(() => useWallpaperPermissions(() => target.value, confirm))!
  return { target, confirm, editor, scope }
}

afterEach(() => invoke.mockReset())

it('offers exactly the optional Rust channels and accepts all of them together', async () => {
  // The Rust snapshot fixture also includes core data and the three legacy effects.
  const separate = new Set(['clock', 'playback', 'params', 'trail', 'cursor', 'layout'])
  const requested = Object.keys(samples).filter((key) => !separate.has(key))
  expect(Object.keys(channels).sort()).toEqual(requested.sort())

  const review = { requested, granted: [...requested], digest: 'all' }
  invoke.mockResolvedValueOnce(review)
  const { editor, scope } = open()
  try {
    await nextTick()
    expect(editor.error.value).toBeUndefined()
    expect(editor.review.value).toEqual(review)
  } finally {
    scope.stop()
  }
})

it('clears a failed read on retry for a wallpaper with no optional permissions', async () => {
  invoke
    .mockRejectedValueOnce('wallpaper_permissions not allowed')
    .mockResolvedValueOnce({ requested: [], granted: [], digest: 'unchanged' })
  const { editor, scope } = open()
  await nextTick()
  expect(editor.error.value).toBe('permissionsFailed')
  await editor.reload()
  expect(editor.error.value).toBeUndefined()
  expect(editor.review.value?.requested).toEqual([])
  await editor.change('system.theme', true)
  expect(invoke.mock.calls.map(([name]) => name)).toEqual([
    'wallpaper_permissions',
    'wallpaper_permissions'
  ])
  scope.stop()
})

it('only grants declared permissions, ties changes to the exact bytes and revokes everything', async () => {
  invoke.mockResolvedValueOnce(declaration)
  const { editor, confirm, scope } = open()
  await nextTick()
  expect(invoke).toHaveBeenCalledExactlyOnceWith('wallpaper_permissions', {
    id: '3',
    entry: 'index.html'
  })
  await editor.change('system.load', true)
  expect(invoke).toHaveBeenCalledTimes(1)
  await editor.change('system.theme', true)
  expect(confirm).not.toHaveBeenCalled()
  await editor.change('audio.spectrum', true)
  expect(confirm).toHaveBeenCalledExactlyOnceWith('audio.spectrum')
  expect(invoke).toHaveBeenLastCalledWith('set_wallpaper_permissions', {
    id: '3',
    entry: 'index.html',
    digest: 'first',
    granted: ['system.theme', 'audio.spectrum']
  })
  confirm.mockResolvedValueOnce(false)
  await editor.change('desktop.icons', true)
  expect(editor.review.value?.granted).toEqual(['system.theme', 'audio.spectrum'])
  await editor.change()
  expect(invoke).toHaveBeenLastCalledWith('set_wallpaper_permissions', {
    id: '3',
    entry: 'index.html',
    digest: 'first',
    granted: []
  })
  expect(editor.review.value?.granted).toEqual([])
  expect(invoke).toHaveBeenCalledTimes(4)
  scope.stop()
})

it('ignores a late review and rechecks identical paths on a library refresh', async () => {
  let finish!: (response: typeof declaration) => void
  invoke
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    .mockResolvedValueOnce({ ...declaration, digest: 'updated' })
  const { editor, target, scope } = open()
  target.value = cell()
  await nextTick()
  finish(declaration)
  await nextTick()
  expect(editor.review.value?.digest).toBe('updated')
  expect(invoke).toHaveBeenCalledTimes(2)
  scope.stop()
})

it('does not save a grant confirmed after switching wallpaper or closing the inspector', async () => {
  invoke.mockResolvedValue(declaration)
  const { editor, target, scope } = open()
  await nextTick()
  const stale = editor.change('audio.spectrum', true)
  target.value = cell('4')
  await stale
  const closed = editor.change('desktop.icons', true)
  scope.stop()
  await closed
  expect(invoke.mock.calls.map((call) => call[0])).toEqual([
    'wallpaper_permissions',
    'wallpaper_permissions'
  ])
})

it('keeps switches unchanged and prevents duplicate writes until Rust accepts the grant', async () => {
  let finish!: () => void
  invoke.mockResolvedValueOnce(declaration).mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve
    })
  )
  const { editor, scope } = open()
  await nextTick()
  const write = editor.change('system.theme', true)
  expect(canRestart.value).toBe(false)
  await editor.change('system.theme', true)
  expect(editor.review.value?.granted).toEqual([])
  expect(invoke).toHaveBeenCalledTimes(2)
  finish()
  await write
  expect(canRestart.value).toBe(true)
  expect(editor.review.value?.granted).toEqual(['system.theme'])
  scope.stop()
})

it('invalidates stale permissions on a digest mismatch and lets the user reload safely', async () => {
  invoke
    .mockResolvedValueOnce(declaration)
    .mockRejectedValueOnce('wallitor:permissionsChanged')
    .mockResolvedValueOnce({ ...declaration, digest: 'updated' })
  const { editor, scope } = open()
  await nextTick()
  await editor.change('system.theme', true)
  expect(editor.error.value).toBe('permissionsChanged')
  expect(editor.review.value).toBeUndefined()
  await editor.reload()
  expect(editor.error.value).toBeUndefined()
  expect(editor.review.value?.digest).toBe('updated')
  scope.stop()
})

it('hides unknown or malformed requests and never writes back unknown grants', async () => {
  invoke
    .mockResolvedValueOnce({ ...declaration, granted: ['system.unknown'] })
    .mockRejectedValueOnce('wallitor:invalidApi')
  const { editor, scope } = open()
  await nextTick()
  expect(editor.error.value).toBe('permissionsFailed')
  await editor.change('system.theme', true)
  expect(invoke).toHaveBeenCalledTimes(1)
  await editor.reload()
  expect(editor.error.value).toBe('invalidApi')
  expect(editor.review.value).toBeUndefined()
  scope.stop()
})
