import { expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import { useWallpaperDraft } from '@/ts/wallpaperDraft'
import { editableStyle, resetEffects } from '@/ts/properties'
import { completion, sizeLabel } from '@/ts/progress'
import { filterWallpapers } from '@/ts/library'
import type { Cell } from '@/ts/types'

function cell(): Cell {
  return {
    img: '',
    path: 'resource/123',
    config: {
      name: 'Window',
      option: { mute: true, params: { speed: 3 } },
      properties: { speed: { type: 'range', label: 'Speed', min: 0, max: 4, default: 2 } },
      info: { media_type: 'html', description: '', created: 1, entry_point: 'project/index.html' }
    }
  }
}

it('keeps desktop properties separate from authored parameters and visual resets', () => {
  const { config } = cell()
  config.properties!.pointer = { type: 'toggle', label: 'Pointer', default: true }
  const draft = editableStyle(config)
  expect(draft.params.pointer).toBe(true)
  expect(draft).toMatchObject({ icon_mode: 'off', sync_displays: false, pointer: false })
  draft.icon_mode = 'custom'
  draft.sync_displays = true
  draft.params.pointer = false
  draft.zoom = 2
  expect(resetEffects(config, draft)).toMatchObject({
    zoom: 1,
    icon_mode: 'custom',
    sync_displays: true,
    pointer: false,
    params: { pointer: true }
  })
  config.option = { mute: true, icon_mode: 'custom', pointer: true, sync_displays: true }
  const saved = editableStyle(config)
  expect(saved.pointer).toBe(true)
  saved.pointer = false
  expect(resetEffects(config, saved).pointer).toBe(false)
  expect(config.option.pointer).toBe(true)
})

it('shares a pending style across views and preserves it on metadata-only refreshes', async () => {
  const inspected = ref(cell())
  const draft = useWallpaperDraft(inspected)
  expect(draft.style.params.speed).toBe(3)
  expect(editableStyle(inspected.value.config, true).params.speed).toBe(2)
  draft.style.params.speed = 4
  draft.mute = false
  inspected.value = cell()
  await nextTick()
  expect(draft.dirty).toBe(true)
  expect(draft.style.params.speed).toBe(4)
  expect(draft.mute).toBe(false)
  expect(inspected.value.config.option.params?.speed).toBe(3)
  draft.reset()
  expect(draft.dirty).toBe(false)
  expect(draft.style.params.speed).toBe(3)
  expect(draft.mute).toBe(true)
})

it('uses fresh declarations when the agent replaces a project under the same ID', async () => {
  const inspected = ref<Cell>()
  const draft = useWallpaperDraft(inspected)
  expect(draft.dirty).toBe(false)
  inspected.value = cell()
  await nextTick()
  draft.style.zoom = 1.5
  inspected.value.config.option = { ...draft.style, mute: true }
  await nextTick()
  expect(draft.dirty).toBe(false)
  const next = cell()
  next.config.info.entry_point = 'project-Other/index.html'
  next.config.properties = { dark: { type: 'toggle', label: 'Dark', default: false } }
  next.config.option = { mute: false }
  inspected.value = next
  await nextTick()
  expect(draft.style.params).toEqual({ dark: false })
  expect(draft.mute).toBe(false)
  expect(draft.dirty).toBe(false)
})

it('combines folder filtering with search and keeps unfiled wallpapers discoverable', () => {
  const items = [cell(), cell()]
  items[0].config.folder = 'Space'
  const filters = { type: 'all', favorites: false, tag: '' } as const
  expect(filterWallpapers(items, 'w', { ...filters, folder: 'Space' })).toEqual([items[0]])
  expect(filterWallpapers(items, '', { ...filters, folder: '\u0000' })).toEqual([items[1]])
  expect(filterWallpapers(items, 'space')).toEqual([items[0]])
})

it('shows only known byte counts when the total is absent and never rounds early to 100%', () => {
  expect(completion(1024, null)).toBeUndefined()
  expect(completion(1024, 0)).toBeUndefined()
  expect(completion(-1, 42)).toBe(0)
  expect(completion(9999, 10000)).toBe(99)
  expect(completion(10001, 10000)).toBe(100)
  expect(sizeLabel(1023)).toBe('1023 B')
  expect(sizeLabel(1536)).toBe('1.5 KiB')
  expect(sizeLabel(3145728)).toBe('3.00 MiB')
})
