import { computed, reactive, ref, watch } from 'vue'
import { locale } from '@/i18n'
import { useWallpaperStore } from '@/store'
import {
  cleanTags,
  filterWallpapers,
  noFolder,
  sortWallpapers,
  type LibraryFilters
} from '@/ts/library'

export interface LibraryScope {
  favorites?: boolean
  folder?: string
}

// Filters, sorting and selection are local to each library, favorites or folder view.
export function useLibraryView(scope: LibraryScope = {}) {
  const store = useWallpaperStore()
  const query = ref('')
  const filters = ref<LibraryFilters>({ type: 'all', favorites: false, tag: '' })
  const sort = ref(store.settings.library_sort)
  watch(
    () => store.settings.library_sort,
    (order) => {
      sort.value = order
    }
  )
  const folders = computed(() =>
    [...new Set(store.wpList.flatMap((c) => (c.config.folder ? [c.config.folder] : [])))].sort(
      (a, b) => a.localeCompare(b, locale.value)
    )
  )
  const collection = computed(() => {
    if (scope.favorites) return store.wpList.filter((item) => item.config.favorite)
    if (scope.folder)
      return store.wpList.filter((item) => (item.config.folder || noFolder) === scope.folder)
    return store.wpList
  })
  const tags = computed(() =>
    cleanTags(collection.value.flatMap((item) => item.config.tags ?? [])).sort((a, b) =>
      a.localeCompare(b, locale.value)
    )
  )
  const filtered = computed(
    () =>
      !!query.value.trim() ||
      filters.value.type !== 'all' ||
      filters.value.favorites ||
      !!filters.value.folder ||
      !!filters.value.tag
  )
  const items = computed(() =>
    sortWallpapers(
      filterWallpapers(collection.value, query.value, filters.value),
      sort.value,
      locale.value
    )
  )
  // The queue follows pick order, even when a filter hides earlier choices.
  const selection = reactive(new Set<string>())
  const byPath = computed(() => new Map(collection.value.map((item) => [item.path, item])))
  const picked = computed(() => [...selection].flatMap((path) => byPath.value.get(path) ?? []))
  watch(collection, () => {
    for (const path of selection) if (!byPath.value.has(path)) selection.delete(path)
  })
  function selectMatches() {
    const remove = items.value.every((item) => selection.has(item.path))
    for (const item of items.value)
      if (remove) selection.delete(item.path)
      else selection.add(item.path)
  }
  function resetFilters() {
    filters.value = { type: 'all', favorites: false, tag: '' }
    query.value = ''
  }
  return reactive({
    query,
    filters,
    sort,
    folders,
    collection,
    tags,
    filtered,
    items,
    selection,
    picked,
    selectMatches,
    resetFilters
  })
}
