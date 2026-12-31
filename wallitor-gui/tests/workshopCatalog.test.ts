import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { officialWorkshop } from '@/ts/workshop'
import { linkedCopies, useWorkshopCatalog, useWorkshopHome } from '@/ts/workshopCatalog'
import { listenForWorkshopLinks } from '@/ts/workshopLinks'
import type { Cell } from '@/ts/types'

const api = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn(), error: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: api.listen }))
vi.mock('element-plus', () => ({ ElMessage: api }))

const mirror = 'https://mirror.example.org/site'
beforeEach(() => vi.resetAllMocks())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('loads the catalog only when leaving a deep link and paginates without forgetting the filter', async () => {
  const scope = effectScope()
  const detail = ref(true)
  const list = scope.run(() => useWorkshopCatalog(ref(officialWorkshop), detail))!
  expect(api.invoke).not.toHaveBeenCalled()
  api.invoke
    .mockResolvedValueOnce({ items: [{ id: 'old' }], nextCursor: null })
    .mockResolvedValueOnce([{ key: 'landscape' }])
  detail.value = false
  await vi.waitFor(() => expect(list.items.value).toEqual([{ id: 'old' }]))
  api.invoke.mockResolvedValueOnce({ items: [{ id: 'a' }], nextCursor: 'a' })
  list.tag.value = 'landscape'
  await vi.waitFor(() => expect(list.next.value).toBe('a'))
  api.invoke.mockRejectedValueOnce('offline')
  list.more()
  await vi.waitFor(() => expect(list.failure.value).toBe('offline'))
  expect(list.items.value).toEqual([{ id: 'a' }])
  api.invoke.mockResolvedValueOnce({ items: [{ id: 'b' }], nextCursor: null })
  list.more()
  await vi.waitFor(() => expect(list.items.value).toEqual([{ id: 'a' }, { id: 'b' }]))
  expect(api.invoke).toHaveBeenLastCalledWith(
    'workshop_catalog',
    expect.objectContaining({ tag: 'landscape', cursor: 'a' })
  )
  expect(list.next.value).toBeUndefined()
  scope.stop()
})

it('debounces search and ignores late results from another mirror', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  const scope = effectScope()
  const source = ref(officialWorkshop)
  let complete!: (payload: unknown) => void
  api.invoke
    .mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve
      })
    )
    .mockResolvedValueOnce([{ key: 'old' }])
  const list = scope.run(() => useWorkshopCatalog(source, ref(false)))!
  api.invoke
    .mockResolvedValueOnce({ items: [{ id: 'new' }] })
    .mockResolvedValueOnce([{ key: 'space' }])
  source.value = mirror
  await vi.advanceTimersByTimeAsync(1)
  complete({ items: [{ id: 'old' }] })
  await vi.advanceTimersByTimeAsync(1)
  expect(list.items.value).toEqual([{ id: 'new' }])
  expect(list.tags.value).toEqual([{ key: 'space' }])
  list.query.value = 'T'
  await nextTick()
  list.query.value = 'Tide'
  api.invoke.mockResolvedValueOnce({ items: [] })
  await vi.advanceTimersByTimeAsync(300)
  expect(api.invoke).toHaveBeenCalledTimes(5)
  expect(api.invoke).toHaveBeenLastCalledWith(
    'workshop_catalog',
    expect.objectContaining({ query: 'Tide' })
  )
  expect(list.items.value).toEqual([])
  scope.stop()
})

it('requests only the visible workshop section and reuses the home on return from details', async () => {
  const scope = effectScope()
  const visible = ref(false)
  const hidden = ref(true)
  const source = ref(officialWorkshop)
  const today = { featured: [{ id: 'lake' }], latest: [], top: [], popular: [] }
  api.invoke.mockResolvedValueOnce(today)
  const home = scope.run(() => useWorkshopHome(source, visible))!
  scope.run(() => useWorkshopCatalog(source, hidden))
  expect(api.invoke).not.toHaveBeenCalled()
  visible.value = true
  await vi.waitFor(() => expect(home.home.value).toEqual(today))
  visible.value = false
  await nextTick()
  visible.value = true
  await nextTick()
  expect(api.invoke.mock.calls.map(([cmd]) => cmd)).toEqual(['workshop_home'])
  visible.value = false
  hidden.value = false
  api.invoke.mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce([])
  await nextTick()
  expect(api.invoke.mock.calls.map(([cmd]) => cmd)).toEqual([
    'workshop_home',
    'workshop_catalog',
    'workshop_tags'
  ])
  scope.stop()
})

it('discards late home responses after switching mirrors and supports retry', async () => {
  const scope = effectScope()
  const source = ref(officialWorkshop)
  let complete!: (data: unknown) => void
  api.invoke
    .mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve
      })
    )
    .mockRejectedValueOnce('offline')
    .mockResolvedValueOnce({ latest: [{ id: 'new' }] })
  const page = scope.run(() => useWorkshopHome(source, ref(true)))!
  source.value = mirror
  await vi.waitFor(() => expect(page.failure.value).toBe('offline'))
  page.refresh()
  await vi.waitFor(() => expect(page.home.value?.latest).toEqual([{ id: 'new' }]))
  complete({ latest: [{ id: 'stale' }] })
  await nextTick()
  expect(page.home.value?.latest).toEqual([{ id: 'new' }])
  expect(page.failure.value).toBe('')
  scope.stop()
})

it('groups matching copies by ID only within the selected source', () => {
  const cells = [undefined, mirror, mirror].map(
    (base_url, index) =>
      ({
        path: 'resource/' + index,
        config: { workshop: { id: 'abc', base_url } }
      }) as Cell
  )
  expect(linkedCopies(cells, officialWorkshop).get('abc')).toEqual([cells[0]])
  expect(linkedCopies(cells, mirror).get('abc')).toEqual(cells.slice(1))
})

it('registers the listener before consuming cold and warm links, opening a detail only', async () => {
  const off = vi.fn()
  const push = vi.fn()
  const ready = vi.fn().mockResolvedValue(undefined)
  api.listen.mockResolvedValue(off)
  api.invoke
    .mockResolvedValueOnce({ id: 'a', version: '1.0.0', baseUrl: mirror })
    .mockResolvedValueOnce({ id: 'b' })
  const dispose = listenForWorkshopLinks({ isReady: ready, push })
  expect(api.invoke).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(push).toHaveBeenCalledOnce())
  expect(push).toHaveBeenCalledWith({ name: 'workshop', query: { id: 'a', version: '1.0.0' } })
  const [event, notify] = api.listen.mock.calls[0]
  expect(event).toBe('wallitor:workshop-link')
  notify({ payload: { id: 'forged' } })
  await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(2))
  expect(push).toHaveBeenLastCalledWith({
    name: 'workshop',
    query: { id: 'b', version: undefined }
  })
  expect(api.invoke.mock.calls).toEqual([['take_workshop_link'], ['take_workshop_link']])
  dispose()
  await vi.waitFor(() => expect(off).toHaveBeenCalledOnce())
})
