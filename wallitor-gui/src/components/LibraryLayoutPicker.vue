<script setup lang="ts">
import { computed } from 'vue'
import { ElMessage, ElSegmented } from 'element-plus'
import { Grid3X3, LayoutGrid, List } from '@lucide/vue'
import { t, errorMessage } from '@/i18n'
import { useWallpaperStore } from '@/store'
import type { LibraryLayout } from '@/ts/types'

defineProps<{ disabled: boolean; iconsOnly?: boolean }>()
const store = useWallpaperStore()
const layouts = computed(
  () =>
    [
      { value: 'comfortable', label: t('layoutComfortable'), icon: LayoutGrid },
      { value: 'compact', label: t('layoutCompact'), icon: Grid3X3 },
      { value: 'list', label: t('layoutList'), icon: List }
    ] satisfies { value: LibraryLayout; label: string; icon: typeof List }[]
)

async function change(layout: LibraryLayout) {
  if (layout === store.settings.library_layout) return
  try {
    await store.saveSettings({ ...store.settings, library_layout: layout })
  } catch (error) {
    ElMessage.error(errorMessage(error))
  }
}
</script>

<template>
  <ElSegmented
    class="library-layout"
    :class="{ icons: iconsOnly }"
    :aria-label="t('libraryViews')"
    :model-value="store.settings.library_layout"
    :options="layouts"
    :disabled="disabled || !store.settingsReady || store.busy"
    @change="change"
  >
    <template #default="{ item }">
      <span class="layout-option" :title="iconsOnly ? item.label : undefined">
        <component :is="item.icon" :size="16" aria-hidden="true" />
        <span :class="{ 'visually-hidden': iconsOnly }">{{ item.label }}</span>
      </span>
    </template>
  </ElSegmented>
</template>

<style scoped>
.library-layout {
  --el-segmented-bg-color: var(--bg-hover-fill);
  --el-segmented-color: var(--muted);
  --el-segmented-item-hover-bg-color: var(--surface);
  --el-segmented-padding: 3px;
  --el-border-radius-base: 10px;
  min-height: 36px;
}

.layout-option {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.library-layout.icons {
  min-height: 32px;
  flex: none;
  --el-segmented-padding: 2px;
}
.icons :deep(.el-segmented__item) {
  padding: 0;
}
.icons .layout-option {
  width: 32px;
  height: 28px;
  gap: 0;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
