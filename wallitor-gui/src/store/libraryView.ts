import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { locale } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { filterWallpapers, type LibraryFilters } from '@/ts/library'

// Shared by the persistent navigation rail and the cached library view.
// Filters and temporary sorting are local to this window, never to a wallpaper.
export const useLibraryView = defineStore('libraryView', () => {
  const store = useWallpaperStore()
  const query = ref('')
  const filters = ref<LibraryFilters>({ type: 'all', favorites: false, tag: '' })
  const displaysOpen = ref(false)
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
  const filtered = computed(
    () =>
      !!query.value.trim() ||
      filters.value.type !== 'all' ||
      filters.value.favorites ||
      !!filters.value.folder ||
      !!filters.value.tag
  )
  const items = computed(() => {
    const result = filterWallpapers(store.wpList, query.value, filters.value)
    return result.sort((a, b) => {
      if (sort.value === 'name')
        return a.config.name.localeCompare(b.config.name, locale.value, { numeric: true })
      const diff = a.config.info.created - b.config.info.created
      return sort.value === 'newest' ? -diff : diff
    })
  })
  function resetFilters() {
    filters.value = { type: 'all', favorites: false, tag: '' }
    query.value = ''
  }
  return { query, filters, displaysOpen, sort, folders, filtered, items, resetFilters }
})
