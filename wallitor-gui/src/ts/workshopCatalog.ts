import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { errorMessage, locale } from '@/i18n'
import type {
  WorkshopHome,
  WorkshopItem,
  WorkshopPage,
  WorkshopTag
} from '../../../workshop/shared/types'
import { workshopOrigin } from './workshop'
import type { Cell } from './types'

// Multiple copies can coexist locally, including older releases and a mirror's
// unrelated work with the same ID. Do not silently choose a copy to overwrite.
export function linkedCopies(cells: Cell[], baseUrl: string) {
  const copies = new Map<string, Cell[]>()
  for (const cell of cells) {
    const source = cell.config.workshop
    if (!source || workshopOrigin(source) !== baseUrl) continue
    const existing = copies.get(source.id)
    if (existing) existing.push(cell)
    else copies.set(source.id, [cell])
  }
  return copies
}

// A single home request supplies all four sections. Keep the result while a
// detail is open, but invalidate every section on a source or language change.
export function useWorkshopHome(source: Ref<string>, visible: Ref<boolean>) {
  const home = shallowRef<WorkshopHome>()
  const loading = ref(false)
  const failure = ref('')
  const revision = ref(0)
  watch(
    [source, locale, revision, visible],
    ([base, language, refresh, show], old, onCleanup) => {
      if (base !== old[0] || language !== old[1] || refresh !== old[2]) {
        home.value = undefined
        failure.value = ''
      }
      loading.value = false
      if (!base || !show || home.value) return
      let current = true
      onCleanup(() => {
        current = false
      })
      loading.value = true
      failure.value = ''
      void invoke<WorkshopHome>('workshop_home', { language })
        .then((value) => {
          if (current) home.value = value
        })
        .catch((error) => {
          if (current) failure.value = errorMessage(error)
        })
        .finally(() => {
          if (current) loading.value = false
        })
    },
    { immediate: true }
  )
  return { home, loading, failure, refresh: () => revision.value++ }
}

export function useWorkshopCatalog(source: Ref<string>, hidden: Ref<boolean>) {
  const query = ref('')
  const tag = ref('')
  const tags = shallowRef<WorkshopTag[]>([])
  const items = shallowRef<WorkshopItem[]>([])
  const next = ref<string>()
  const loading = ref(false)
  const failure = ref('')
  const term = computed(() => query.value.trim())
  const filtered = computed(() => !!(term.value || tag.value))
  const refreshCount = ref(0)
  let sequence = 0
  let initialized = false

  // Tauri IPC cannot cancel a network request after dispatch. Reject late results
  // from earlier searches, languages, pages and mirrors before they reach the UI.
  async function load(cursor?: string) {
    const request = ++sequence
    failure.value = ''
    loading.value = true
    const language = locale.value
    try {
      const [page, choices] = await Promise.all([
        invoke<WorkshopPage>('workshop_catalog', {
          language,
          query: term.value || undefined,
          tag: tag.value || undefined,
          cursor
        }),
        tags.value.length ? tags.value : invoke<WorkshopTag[]>('workshop_tags', { language })
      ])
      if (request !== sequence) return
      items.value = cursor ? items.value.concat(page.items) : page.items
      tags.value = choices
      next.value = page.nextCursor ?? undefined
    } catch (error) {
      if (request === sequence) failure.value = errorMessage(error)
    } finally {
      if (request === sequence) loading.value = false
    }
  }

  watch(
    [source, locale, refreshCount, term, tag],
    ([url, language, refresh, search], old, onCleanup) => {
      sequence++
      failure.value = ''
      items.value = []
      next.value = undefined
      const swapped = url !== old[0]
      if (swapped || language !== old[1] || refresh !== old[2]) tags.value = []
      initialized = false
      loading.value = false
      if (!url || hidden.value) return
      initialized = true
      loading.value = true
      const delayed = search && search !== old[3]
      const timer = delayed ? window.setTimeout(() => void load(), 280) : undefined
      if (!delayed) void load()
      onCleanup(() => {
        if (timer !== undefined) window.clearTimeout(timer)
        sequence++
      })
    },
    { immediate: true }
  )

  // Neither the homepage nor a deep link needs the list and tag requests.
  watch(hidden, (inactive) => {
    if (!inactive && !initialized && source.value) refreshCount.value++
  })
  function clear() {
    query.value = ''
    tag.value = ''
  }
  function refresh() {
    refreshCount.value++
  }
  function more() {
    if (!loading.value && source.value) void load(next.value)
  }
  return { query, tag, filtered, items, tags, next, loading, failure, refresh, clear, more }
}
