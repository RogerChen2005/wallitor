<script setup lang="ts">
import { computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElDropdown, ElDropdownItem, ElDropdownMenu } from 'element-plus'
import { Check, Folder, Images, Monitor, Settings, Star } from '@lucide/vue'
import { t } from '@/i18n'
import { useLibraryView } from '@/store/libraryView'
import { noFolder } from '@/ts/library'

const view = useLibraryView()
const route = useRoute()
const router = useRouter()
const home = computed(() => route.name === 'home')
const folders = computed(() => [
  { id: '', label: t('folderAll') },
  { id: noFolder, label: t('uncategorized') },
  ...view.folders.map((name) => ({ id: name, label: name }))
])

async function browse(action: 'library' | 'favorites' | 'folder' | 'displays', folder = '') {
  const wasHome = home.value
  if (!wasHome && (await router.push('/'))) return
  switch (action) {
    case 'library':
      if (view.filtered) view.resetFilters()
      break
    case 'favorites':
      view.filters.favorites = !wasHome || !view.filters.favorites
      break
    case 'folder':
      view.filters.folder = folder
      break
    case 'displays':
      view.displaysOpen = true
  }
}
</script>

<template>
  <nav class="rail" :aria-label="t('sidebarLabel')">
    <button
      :class="{ active: home && !view.filters.favorites && !view.filters.folder }"
      :aria-current="home && !view.filters.favorites && !view.filters.folder ? 'page' : undefined"
      :aria-label="t('library')"
      :title="t('library')"
      @click="browse('library')"
    >
      <Images />
    </button>
    <button
      :class="{ active: home && view.filters.favorites }"
      :aria-pressed="home && view.filters.favorites"
      :aria-label="t('favorites')"
      :title="t('favorites')"
      @click="browse('favorites')"
    >
      <Star :fill="home && view.filters.favorites ? 'currentColor' : 'none'" />
    </button>
    <ElDropdown
      trigger="click"
      placement="right-start"
      :max-height="320"
      @command="browse('folder', $event)"
    >
      <button
        :class="{ active: home && view.filters.folder }"
        :aria-label="t('folderNav')"
        :title="t('folderNav')"
      >
        <Folder />
      </button>
      <template #dropdown>
        <ElDropdownMenu>
          <ElDropdownItem v-for="folder in folders" :key="folder.id" :command="folder.id">
            <span class="folder-name" :title="folder.label">{{ folder.label }}</span>
            <Check v-if="(view.filters.folder || '') === folder.id" class="check" />
          </ElDropdownItem>
        </ElDropdownMenu>
      </template>
    </ElDropdown>
    <button
      :class="{ active: view.displaysOpen }"
      :aria-label="t('screenMap')"
      :title="t('screenMap')"
      :aria-expanded="view.displaysOpen"
      aria-haspopup="dialog"
      @click="browse('displays')"
    >
      <Monitor />
    </button>
    <button
      class="settings-link"
      :class="{ active: !home }"
      :aria-current="!home ? 'page' : undefined"
      :title="t('settings')"
      :aria-label="t('settings')"
      @click="router.push('/settings')"
    >
      <Settings />
    </button>
  </nav>
</template>

<style scoped>
.rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(6px, 1.6vh, 16px);
  padding: 10px 0 20px;
  --button-size: clamp(40px, 3.7vw, 52px);
}
.rail button {
  position: relative;
  display: grid;
  place-items: center;
  width: var(--button-size);
  height: var(--button-size);
  border-radius: 13px;
  color: var(--muted);
  transition:
    background-color 140ms,
    color 140ms;
}
.rail :deep(svg) {
  width: clamp(21px, 1.8vw, 26px);
  height: clamp(21px, 1.8vw, 26px);
  stroke-width: 1.85;
}
.rail button:hover,
.rail button[aria-expanded='true'] {
  color: var(--accent);
  background: var(--bg-hover-fill);
}
.rail button.active {
  color: var(--accent);
  background: var(--accent-fill);
}
.rail .active::before {
  content: '';
  position: absolute;
  width: 3px;
  height: 43%;
  background: currentColor;
  border-radius: 4px;
  left: 0;
}
.settings-link {
  margin-top: auto;
}
.folder-name {
  min-width: 120px;
  max-width: 240px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  flex: 1;
}
.check {
  color: var(--accent);
  margin-left: 12px;
}
</style>
