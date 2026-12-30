<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onActivated, ref } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { ElButton, ElMessage, ElMessageBox } from 'element-plus'
import { FolderOpen, X } from '@lucide/vue'
import type { FolderAction } from '@/components/FolderDialog.vue'
import FolderContextMenu from '@/components/FolderContextMenu.vue'
import { whileBusy } from '@/ts/operations'
import FolderCard from '@/components/FolderCard.vue'
import LibraryToolbar from '@/components/LibraryToolbar.vue'
import { errorMessage, locale, t, wallpaperCount } from '@/i18n'
import { usePageRefresh } from './usePageRefresh'
import { useWallpaperStore } from '@/store'
import { folderPreviews, noFolder } from '@/ts/library'

const FolderDialog = defineAsyncComponent(() => import('@/components/FolderDialog.vue'))
const store = useWallpaperStore()
const router = useRouter()
const query = ref('')
const dialog = ref<FolderAction>()
const menu = ref<{ name: string; x: number; y: number }>()
const selected = ref<string>()
const { busy, refreshing, refresh } = usePageRefresh('library')
const grid = ref<HTMLElement>()
let scrollPosition = 0

const groups = computed(() =>
  folderPreviews(store.wpList, store.settings.library_sort, locale.value)
)
const folderNames = computed(() =>
  groups.value.map((group) => group.name).filter((name) => name !== noFolder)
)
const displayName = (name: string) => (name === noFolder ? t('uncategorized') : name)
const matches = computed(() => {
  const term = query.value.trim().toLowerCase()
  return groups.value.filter((group) => displayName(group.name).toLowerCase().includes(term))
})

function open(name: string) {
  router.push({ name: 'folder', query: name === noFolder ? {} : { name } })
}

function select(event: MouseEvent, name: string) {
  selected.value = name
  // Keyboard and assistive technology activate buttons without a pointer click.
  if (event.detail === 0) open(name)
}
function showMenu(event: MouseEvent | KeyboardEvent, name: string) {
  const card = event.currentTarget as HTMLElement
  card.focus({ preventScroll: true })
  selected.value = name
  const bounds = card.getBoundingClientRect()
  menu.value = {
    name,
    x: ('clientX' in event && event.clientX) || bounds.left,
    y: ('clientY' in event && event.clientY) || bounds.bottom
  }
}
function rename(name: string) {
  if (!busy.value && name !== noFolder) dialog.value = { kind: 'rename', name }
}

async function saved(name: string) {
  dialog.value = undefined
  if (!matches.value.some((group) => group.name === name)) query.value = ''
  selected.value = name
  await nextTick()
  const card = grid.value?.querySelector<HTMLButtonElement>('.selected')
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'nearest' })
}

async function dissolve(name: string) {
  if (busy.value || name === noFolder) return
  const cells = store.wpList.filter((cell) => cell.config.folder === name)
  if (!cells.length) return
  const confirmed = await ElMessageBox.confirm(
    t('dissolveFolderHint', { name, count: wallpaperCount(cells.length) }),
    t('dissolveFolder'),
    { confirmButtonText: t('dissolveFolder'), cancelButtonText: t('cancel'), closeIcon: X }
  ).then(
    () => true,
    () => false
  )
  if (!confirmed) return
  try {
    await whileBusy(() => store.moveWallpapers(cells, ''))
    await saved(noFolder)
    ElMessage.success(t('saved'))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  }
}

onBeforeRouteLeave(() => {
  scrollPosition = grid.value?.scrollTop ?? 0
})
onActivated(() => {
  if (grid.value) grid.value.scrollTop = scrollPosition
})
</script>

<template>
  <main class="page folders">
    <LibraryToolbar
      v-model="query"
      :heading="t('folderNav')"
      :total="t(groups.length === 1 ? 'oneFolder' : 'folderCount', { count: groups.length })"
      :matches="query.trim() ? matches.length : undefined"
      :search-label="groups.length ? t('searchFolders') : ''"
      :add-label="groups.length ? t('newFolder') : undefined"
      :busy="busy"
      :refreshing="refreshing"
      @refresh="refresh"
      @add="dialog = { kind: 'create' }"
    />
    <div v-if="store.loadError && !store.loading" class="error" role="alert">
      <span>{{ store.loadError }}</span>
      <ElButton :disabled="busy" @click="refresh">{{ t('retry') }}</ElButton>
    </div>
    <p v-if="matches.length" class="folder-hint">{{ t('folderActions') }}</p>
    <div v-if="matches.length" ref="grid" class="folder-grid" @click.self="selected = undefined">
      <FolderCard
        v-for="group in matches"
        :key="group.name"
        :name="displayName(group.name)"
        :count="group.count"
        :covers="group.covers"
        :class="{ selected: selected === group.name }"
        :aria-pressed="selected === group.name"
        aria-haspopup="menu"
        :aria-keyshortcuts="group.name === noFolder ? 'Shift+F10' : 'F2 Shift+F10'"
        @click="select($event, group.name)"
        @dblclick="open(group.name)"
        @keydown.f2.exact.prevent="!$event.repeat && rename(group.name)"
        @contextmenu.prevent="showMenu($event, group.name)"
        @keydown.shift.f10.prevent="showMenu($event, group.name)"
        @keydown.context-menu.prevent="showMenu($event, group.name)"
      />
    </div>
    <div v-else-if="!groups.length && store.loading" class="empty" role="status">
      {{ t('loading') }}
    </div>
    <div v-else-if="groups.length || !store.loadError" class="empty">
      <FolderOpen :size="44" :stroke-width="1.4" aria-hidden="true" />
      <h2>{{ t(groups.length ? 'noMatchingFolders' : 'emptyFolders') }}</h2>
      <ElButton v-if="groups.length" @click="query = ''">{{ t('clearSearch') }}</ElButton>
      <ElButton v-else @click="router.push('/')">{{ t('back') }}</ElButton>
    </div>
    <FolderContextMenu
      v-if="menu"
      v-bind="menu"
      :busy="busy"
      :can-add="store.wpList.some((cell) => cell.config.folder !== menu?.name)"
      @close="menu = undefined"
      @open="open"
      @rename="rename"
      @add="dialog = { kind: 'add', name: $event }"
      @dissolve="dissolve"
    />
    <FolderDialog
      v-if="dialog"
      :action="dialog"
      :folders="folderNames"
      @saved="saved"
      @close="dialog = undefined"
    />
  </main>
</template>

<style scoped>
.folders {
  display: flex;
  flex-direction: column;
}
.folder-hint {
  color: var(--muted);
  font-size: 13px;
  margin-bottom: 14px;
}
.folder-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(168px, 100%), 1fr));
  align-content: start;
  gap: 14px 18px;
  overflow: auto;
  padding: 8px;
  margin-inline: -8px;
  scrollbar-width: thin;
}
.empty,
.error {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 14px;
  color: var(--muted);
}
.empty {
  flex: 1;
  flex-direction: column;
}
.empty h2 {
  font-size: 18px;
  color: var(--text-color);
}
.error {
  color: var(--danger);
  overflow-wrap: anywhere;
  margin-bottom: 12px;
}
</style>
