import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { errorMessage } from '@/i18n'
import { useWallpaperStore } from '@/store'

export function usePageRefresh(scope: 'library' | 'displays', confirm?: () => Promise<boolean>) {
  const store = useWallpaperStore()
  const refreshing = ref(false)
  const busy = computed(
    () =>
      refreshing.value ||
      store.busy ||
      store.loading ||
      store.updating ||
      store.applying ||
      store.queueBusy
  )

  async function refresh() {
    if (busy.value || (confirm && !(await confirm()))) return
    refreshing.value = true
    try {
      await Promise.all([store.refreshDisplays(), scope === 'library' && store.loadWallpapers()])
    } catch (error) {
      ElMessage.error(errorMessage(error))
    } finally {
      refreshing.value = false
    }
  }
  return { busy, refreshing, refresh }
}
