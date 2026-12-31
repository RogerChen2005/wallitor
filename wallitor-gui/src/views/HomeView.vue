<script setup lang="ts">
import { t, errorMessage, wallpaperCount } from '@/i18n'
import {
  computed,
  defineAsyncComponent,
  h,
  onActivated,
  onDeactivated,
  ref,
  watch,
  toRefs
} from 'vue'
import { useLibraryView, type LibraryScope } from '@/store/libraryView'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import { ElButton, ElMessage, ElMessageBox, ElOption, ElSelect } from 'element-plus'
import PlaybackStatus from '@/components/PlaybackStatus.vue'
import LibraryLayoutPicker from '@/components/LibraryLayoutPicker.vue'
import LibraryToolbar from '@/components/LibraryToolbar.vue'
import LibraryDrop from '@/components/LibraryDrop.vue'
import DisplayPicker from '@/components/DisplayPicker.vue'
import { uncommittedStyle, whileBusy } from '@/ts/operations'
import { useWallpaperDraft, wallpaperSource } from '@/ts/wallpaperDraft'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import ItemCard from '@/components/ItemCard.vue'
import {
  ArrowLeft,
  Compass,
  Images,
  FolderOpen,
  ChevronDown,
  Star,
  CircleStop,
  Folder,
  CheckCheck,
  SkipForward,
  ArrowUpDown,
  Tags,
  FolderInput,
  Trash2,
  Repeat2,
  X
} from '@lucide/vue'
import { usePageRefresh } from './usePageRefresh'
import { useWallpaperStore } from '@/store'
import { wallpaperId } from '@/ts/playback'
import { noFolder } from '@/ts/library'
import type { Cell } from '@/ts/types'

const FolderDialog = defineAsyncComponent(() => import('@/components/FolderDialog.vue'))
const WallpaperDetails = defineAsyncComponent(() => import('@/components/WallpaperDetails.vue'))
const ApplyBar = defineAsyncComponent(() => import('@/components/ApplyBar.vue'))
const WallpaperContextMenu = defineAsyncComponent(
  () => import('@/components/WallpaperContextMenu.vue')
)
const WallpaperEditor = defineAsyncComponent(() => import('@/components/WallpaperEditor.vue'))
const RotationPanel = defineAsyncComponent(() => import('@/components/RotationPanel.vue'))
const store = useWallpaperStore()
const scope = defineProps<LibraryScope>()
const router = useRouter()
const view = useLibraryView(scope)
const { filters, query, folders, collection, tags, filtered, items, sort, picked } = toRefs(view)
const { resetFilters, selection, selectMatches } = view
const isLibrary = computed(() => !scope.favorites && !scope.folder)
const heading = computed(() => {
  if (scope.folder) return scope.folder === noFolder ? t('uncategorized') : scope.folder
  return t(scope.favorites ? 'favorites' : 'library')
})
const cards = ref<HTMLElement>()
let scrollPosition = 0
watch(
  [query, filters, sort, () => scope.folder, () => store.settings.library_layout],
  () => {
    scrollPosition = 0
    if (cards.value) cards.value.scrollTop = 0
  },
  { deep: true }
)
const minimize = ref(true)
const media = ref('')
const savingFavorite = ref(false)
const types = ['all', 'video', 'html'] as const
const pendingPath = ref('')
const queued = computed(() => new Set(store.queue.ids))
const selected = ref<Cell>()
const menu = ref<{ x: number; y: number; cell: Cell }>()
const folderCells = ref<Cell[]>([])
const selecting = ref(false)
const widthQuery = matchMedia('(min-width: 1160px)')
const wide = ref(widthQuery.matches)
const pinned = ref(false)
let active = false
const docked = computed(() => wide.value && (collection.value.length > 0 || pinned.value))
const inspected = computed(() => {
  if (!docked.value) return selected.value
  // Keep an unsaved draft pinned, even if the user filters its card out of view.
  if (selected.value && (pinned.value || items.value.includes(selected.value))) {
    return selected.value
  }
  return items.value.find((cell) => cell.path === store.currentPath) ?? items.value[0]
})
const draft = useWallpaperDraft(inspected)
watch(
  () => draft.dirty,
  (dirty) => {
    // Pin the displayed fallback before changing the inspector's selection rules.
    if (dirty) selected.value = inspected.value
    pinned.value = dirty
    if (active) uncommittedStyle.value = dirty
  }
)
function resize() {
  if (widthQuery.matches) applying.value = false
  else if (wide.value && pinned.value && inspected.value) {
    selected.value = inspected.value
    applying.value = true
  }
  wide.value = widthQuery.matches
}
watch(
  () => store.wpList,
  (items) => {
    selected.value = items.find((item) => item.path === selected.value?.path)
    if (!selected.value) applying.value = false
  }
)
async function confirmLeave() {
  if (!draft.dirty) return true
  return ElMessageBox.confirm(t('discardStyle'), t('personalize'), {
    confirmButtonText: t('discard'),
    cancelButtonText: t('cancel'),
    closeIcon: X
  }).then(
    () => {
      draft.reset()
      return true
    },
    () => false
  )
}
function endSelection() {
  selecting.value = false
  selection.clear()
}
function folderSaved() {
  folderCells.value = []
  endSelection()
}
async function batch(action: 'queue' | 'favorite') {
  if (!picked.value.length || busy.value) return
  savingFavorite.value = true
  try {
    await whileBusy(async () => {
      if (action === 'queue')
        await store.saveQueue({
          ...store.queue,
          ids: [...store.queue.ids, ...picked.value.map((item) => wallpaperId(item.path))]
        })
      else
        for (const cell of picked.value) if (!cell.config.favorite) await store.toggleFavorite(cell)
    })
    ElMessage.success(t('saved'))
    endSelection()
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    savingFavorite.value = false
  }
}
async function exportPackage(cell: Cell) {
  try {
    await whileBusy(async () => {
      const path = await save({
        defaultPath: wallpaperId(cell.path) + '.wallitor',
        filters: [{ name: t('packageLabel'), extensions: ['wallitor'] }]
      })
      if (!path) return
      await invoke('export_package', { id: wallpaperId(cell.path), path })
      ElMessage.success(t('exportSuccess'))
    })
  } catch (error) {
    ElMessage.error(errorMessage(error))
  }
}
function detailMenu(cell: Cell, event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  openMenu(cell, event.clientX || rect.left, event.clientY || rect.bottom)
}
const editing = ref(false)
const applying = ref(false)
const deleting = ref(false)
const stopping = ref(false)
const { busy: pageBusy, refreshing, refresh } = usePageRefresh('library', confirmLeave)
const showQueue = ref(false)
const busy = computed(
  () => pageBusy.value || savingFavorite.value || deleting.value || stopping.value
)
const pauseLabels = computed(() => {
  const paused = new Set<string>()
  const playing = new Set<string>()
  for (const id of [...store.displays.map((d) => d.id), 'span']) {
    const cell = store.activeFor(id)
    if (cell) (store.pauseFor(id) ? paused : playing).add(cell.path)
  }
  return new Map(
    [...paused].map((path) => [path, playing.has(path) ? t('partPaused') : t('paused')])
  )
})

onBeforeRouteLeave(async () => {
  if (!(await confirmLeave())) return false
  scrollPosition = cards.value?.scrollTop ?? 0
})
onBeforeRouteUpdate(() => confirmLeave())
watch(
  () => scope.folder,
  () => {
    selected.value = undefined
    applying.value = false
    endSelection()
    resetFilters()
    sort.value = store.settings.library_sort
  }
)
onActivated(() => {
  active = true
  uncommittedStyle.value = draft.dirty
  resize()
  widthQuery.addEventListener('change', resize)
  if (cards.value) cards.value.scrollTop = scrollPosition
})
onDeactivated(() => {
  active = false
  uncommittedStyle.value = false
  widthQuery.removeEventListener('change', resize)
})

async function favorite(item: Cell) {
  if (busy.value) return
  savingFavorite.value = true
  try {
    await store.toggleFavorite(item)
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    savingFavorite.value = false
  }
}

async function quickApply(item: Cell) {
  if (busy.value || !store.targetId || selecting.value) return
  if (item.path === inspected.value?.path && !(await confirmLeave())) return
  pendingPath.value = item.path
  try {
    await store.applyWallpaper(item)
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    pendingPath.value = ''
  }
}

async function nextWallpaper() {
  if (busy.value) return
  try {
    await store.advanceQueue()
  } catch (error) {
    ElMessage.error(errorMessage(error))
  }
}

async function toggleQueued(item?: Cell) {
  menu.value = undefined
  if (!item || busy.value || !store.targetId || !store.settingsReady) return
  const id = wallpaperId(item.path)
  const queue = store.queue
  const removing = queued.value.has(id)
  const ids = removing ? queue.ids.filter((item) => item !== id) : [...queue.ids, id]
  try {
    await store.saveQueue({ ...queue, ids, enabled: queue.enabled && ids.length >= 2 })
    ElMessage.success(removing ? t('removed') : t('queued'))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  }
}

async function openDetails(item: Cell) {
  if (busy.value) return
  if (selecting.value) {
    if (selection.has(item.path)) selection.delete(item.path)
    else selection.add(item.path)
    return
  }
  if (item.path !== inspected.value?.path && !(await confirmLeave())) return
  selected.value = item
  applying.value = !docked.value
}

function openMenu(item: Cell, x: number, y: number) {
  if (busy.value) return
  if (!selecting.value) menu.value = { x, y, cell: item }
}

async function openEditor(item?: Cell, path = '') {
  if (!(await confirmLeave())) return
  media.value = path
  menu.value = undefined
  applying.value = false
  selected.value = item
  editing.value = true
}

function closeDetails() {
  applying.value = false
  draft.reset()
}
function onSaved() {
  editing.value = false
  if (!selected.value) resetFilters()
}

async function stop() {
  menu.value = undefined
  if (busy.value) return
  stopping.value = true
  try {
    await store.stopWallpaper()
    ElMessage.success(t('stopped'))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    stopping.value = false
  }
}

async function removeSelected() {
  if (busy.value || !picked.value.length) return
  // Snapshot the actual selection, including items outside the current filters.
  const candidates = picked.value.filter((cell) => !store.isPlaying(cell))
  const playing = picked.value.length - candidates.length
  if (!candidates.length) {
    ElMessage.warning(t('stopFirst'))
    return
  }
  const visible = new Set(items.value.map((cell) => cell.path))
  const hidden = candidates.filter((cell) => !visible.has(cell.path)).length
  const prompt = h('div', [
    h('p', t('bulkDeletePrompt', { count: wallpaperCount(candidates.length) })),
    playing ? h('p', t('bulkPlaying', { count: playing })) : null,
    hidden ? h('p', t('bulkHidden', { count: hidden })) : null,
    h(
      'ul',
      { class: 'delete-list' },
      candidates.map((cell) => h('li', cell.config.name))
    )
  ])
  const confirmed = await ElMessageBox.confirm(prompt, t('bulkDelete'), {
    confirmButtonText: t('delete'),
    cancelButtonText: t('cancel'),
    confirmButtonType: 'danger',
    autofocus: false,
    closeIcon: X,
    type: 'warning'
  }).catch(() => false)
  if (!confirmed || !active || busy.value) return
  if (candidates.some((cell) => cell.path === inspected.value?.path) && !(await confirmLeave()))
    return
  deleting.value = true
  try {
    const result = await whileBusy(() => store.deleteWallpapers(candidates))
    const { deleted, failed, skipped } = result
    if (failed.length) {
      selection.clear()
      for (const cell of failed) selection.add(cell.path)
      if (failed.some((cell) => !visible.has(cell.path))) resetFilters()
    } else endSelection()
    const kept = playing + skipped.length
    if (kept || failed.length) {
      ElMessage.warning(
        t('bulkResult', { deleted: deleted.length, skipped: kept, failed: failed.length })
      )
    } else ElMessage.success(t('bulkDeleted', { count: wallpaperCount(deleted.length) }))
    if (result.warning) ElMessage.warning(result.warning)
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    deleting.value = false
  }
}

async function remove(item?: Cell) {
  menu.value = undefined
  if (!item || busy.value) return
  if (store.isPlaying(item)) {
    ElMessage.warning(t('inUse', { target: store.playingOn(item) }))
    return
  }
  if (item.path === inspected.value?.path && !(await confirmLeave())) return
  try {
    await ElMessageBox.confirm(t('deletePrompt', { name: item.config.name }), t('deleteTitle'), {
      confirmButtonText: t('delete'),
      cancelButtonText: t('cancel'),
      confirmButtonType: 'danger',
      closeIcon: X,
      type: 'warning'
    })
  } catch {
    return
  }

  deleting.value = true
  try {
    await store.deleteWallpaper(item)
    ElMessage.success(t('deleted'))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <main class="page workspace" :class="{ wide: docked }">
    <section class="library">
      <LibraryToolbar
        v-model="query"
        :heading="heading"
        :total="wallpaperCount(collection.length)"
        :matches="filtered ? items.length : undefined"
        :search-label="collection.length ? t('search') : ''"
        :search-hint="t('searchHint')"
        :add-label="isLibrary ? t('add') : undefined"
        :busy="busy"
        :refreshing="refreshing"
        @refresh="refresh"
        @add="openEditor()"
      >
        <button
          v-if="scope.folder"
          class="icon-button back-folders"
          :aria-label="t('backFolders')"
          :title="t('backFolders')"
          @click="router.push('/folders')"
        >
          <ArrowLeft :size="20" />
        </button>
      </LibraryToolbar>

      <div v-if="collection.length" class="filters">
        <div class="types" role="group" :aria-label="t('filterType')">
          <button
            v-for="kind in types"
            :key="kind"
            :aria-pressed="filters.type === kind"
            @click="filters.type = kind"
          >
            {{ kind === 'all' ? t('all') : kind === 'video' ? t('video') : 'HTML' }}
          </button>
        </div>
        <ElSelect
          v-if="tags.length || filters.tag"
          class="tag-filter"
          clearable
          filterable
          v-model="filters.tag"
          value-on-clear=""
          :suffix-icon="ChevronDown"
          :aria-label="t('filterTags')"
          :placeholder="t('filterTags')"
        >
          <template #prefix><Tags :size="15" /></template>
          <ElOption v-for="tag in tags" :key="tag" :value="tag" :label="tag" />
        </ElSelect>
        <ElSelect
          v-if="scope.favorites && (folders.length || filters.folder)"
          v-model="filters.folder"
          class="folder-filter"
          clearable
          :aria-label="t('folderAll')"
          :placeholder="t('folderAll')"
          :suffix-icon="ChevronDown"
        >
          <template #prefix><Folder :size="15" /></template>
          <ElOption :value="noFolder" :label="t('uncategorized')" />
          <ElOption v-for="name in folders" :key="name" :label="name" :value="name" />
        </ElSelect>
        <button
          v-if="scope.folder"
          class="favorite-filter"
          :aria-label="t('favorites')"
          :title="t('favorites')"
          :aria-pressed="filters.favorites"
          @click="filters.favorites = !filters.favorites"
        >
          <Star :fill="filters.favorites ? 'currentColor' : 'none'" />
        </button>
        <button
          class="select-mode"
          :aria-pressed="selecting"
          @click="selecting ? endSelection() : (selecting = true)"
        >
          <CheckCheck />{{ selecting ? t('cancel') : t('batchSelect') }}
        </button>
        <button
          v-if="filtered"
          class="icon-button reset"
          :title="t('clearFilters')"
          :aria-label="t('clearFilters')"
          @click="resetFilters"
        >
          <X />
        </button>
        <div class="view-options">
          <ElSelect :suffix-icon="ChevronDown" v-model="sort" :aria-label="t('sort')" class="sort">
            <template #prefix><ArrowUpDown :size="15" /></template>
            <ElOption value="newest" :label="t('newest')" />
            <ElOption value="oldest" :label="t('oldest')" />
            <ElOption value="name" :label="t('byName')" />
          </ElSelect>
          <LibraryLayoutPicker icons-only :disabled="busy" />
        </div>
      </div>
      <div v-if="selecting" class="selection">
        <span>{{ t('selectedCount', { count: picked.length }) }}</span>
        <button :disabled="busy" @click="selectMatches">
          {{ items.every((c) => selection.has(c.path)) ? t('clearSelection') : t('selectAll') }}
        </button>
        <button :disabled="!picked.length || busy" @click="folderCells = picked">
          <FolderInput />{{ t('moveFolder') }}
        </button>
        <button :disabled="!picked.length || busy" @click="batch('favorite')">
          {{ t('bulkFavorite') }}
        </button>
        <button :disabled="!picked.length || !store.targetId || busy" @click="batch('queue')">
          {{ t('bulkQueue') }}
        </button>
        <button
          class="bulk-delete"
          :disabled="!picked.length || busy || !store.settingsReady || !!store.loadError"
          @click="removeSelected"
        >
          <Trash2 />{{ t('bulkDelete') }}
        </button>
      </div>
      <div v-if="store.layoutSaveFailed" class="warning" role="alert">
        <span>{{ t('layoutWriteFailed') }}</span>
        <ElButton size="small" :disabled="busy" @click="store.rememberLayout()">{{
          t('retry')
        }}</ElButton>
      </div>
      <div v-if="store.displayError" class="warning" role="alert">
        <span>{{ store.displayError }}</span>
        <ElButton size="small" :disabled="busy" @click="store.displayChanged()">{{
          t('detect')
        }}</ElButton>
      </div>
      <div v-if="store.queueError && !showQueue" class="warning" role="alert">
        <span>{{ store.queueError }}</span>
        <ElButton size="small" @click="showQueue = true">{{ t('viewQueue') }}</ElButton>
      </div>
      <div
        v-if="store.loadError && store.wpList.length && !store.loading"
        class="warning"
        role="alert"
      >
        <span>{{ store.loadError }}</span>
        <ElButton size="small" :disabled="busy" @click="store.loadWallpapers()">{{
          t('retry')
        }}</ElButton>
      </div>
      <div v-if="(store.loading && !store.wpList.length) || deleting" class="notice" role="status">
        <div class="spinner"></div>
        {{ deleting ? t('deleting') : t('loading') }}
      </div>
      <div v-else-if="store.loadError && !store.wpList.length" class="notice" role="alert">
        <h2>{{ t('libraryFailed') }}</h2>
        <p>{{ store.loadError }}</p>
        <ElButton @click="store.loadWallpapers()">{{ t('retry') }}</ElButton>
      </div>
      <div v-else-if="!collection.length && !isLibrary" class="notice">
        <component
          :is="scope.favorites ? Star : Folder"
          :size="42"
          :stroke-width="1.3"
          aria-hidden="true"
        />
        <h2>{{ t(scope.favorites ? 'emptyFavorites' : 'emptyFolder') }}</h2>
        <p v-if="scope.favorites">{{ t('favoritesHint') }}</p>
        <ElButton @click="router.push(scope.favorites ? '/' : '/folders')">{{
          t(scope.favorites ? 'back' : 'backFolders')
        }}</ElButton>
      </div>
      <section v-else-if="!store.wpList.length" class="notice welcome">
        <div class="library-art" aria-hidden="true"><Images :size="44" :stroke-width="1.5" /></div>
        <h2>{{ t('emptyLibrary') }}</h2>
        <p>{{ t('emptyLibraryHint') }}</p>
        <div class="start-actions">
          <ElButton type="primary" :icon="Compass" @click="router.push({ name: 'workshop' })">
            {{ t('openWorkshop') }}
          </ElButton>
          <ElButton :icon="FolderOpen" :disabled="busy" @click="openEditor()">
            {{ t('localImport') }}
          </ElButton>
        </div>
      </section>
      <div v-else-if="!items.length" class="notice">
        <h2>{{ t('noResults') }}</h2>
        <ElButton @click="resetFilters">{{ t('clearFilters') }}</ElButton>
      </div>
      <section
        v-else
        ref="cards"
        class="cards"
        :data-layout="store.settings.library_layout"
        :aria-label="t('wallpapers')"
      >
        <ItemCard
          v-for="item in items"
          :key="item.path"
          :cell="item"
          :layout="store.settings.library_layout"
          :picked="
            selecting
              ? selection.has(item.path)
              : (docked ? inspected?.path : store.currentPath) === item.path
          "
          :selecting="selecting"
          :current="item.path === store.currentPath"
          :playing-on="store.playingOn(item)"
          :target="store.targetId ? store.targetLabel : ''"
          :pending="pendingPath === item.path"
          :pause-label="pauseLabels.get(item.path)"
          @favorite="favorite(item)"
          :disabled="busy"
          :can-queue="!!store.targetId && store.settingsReady"
          :queued="queued.has(wallpaperId(item.path))"
          @queue="toggleQueued(item)"
          @apply="quickApply(item)"
          @open="openDetails(item)"
          @rename="openEditor(item)"
          @menu="(x, y) => openMenu(item, x, y)"
        />
      </section>
      <section class="playback" :aria-label="t('controls')">
        <DisplayPicker :disabled="busy" />
        <PlaybackStatus :disabled="busy" />
        <button
          v-if="store.queue.enabled && store.queueItems.length >= 2"
          class="icon-button"
          :aria-label="t('next')"
          :title="t(store.paused ? 'manualReason' : 'next')"
          :disabled="busy || store.paused"
          @click="nextWallpaper"
        >
          <SkipForward />
        </button>
        <ElButton v-if="store.canStop" :disabled="busy" :loading="stopping" @click="stop">
          <CircleStop />{{ t('stop') }}
        </ElButton>
        <ElButton
          :aria-label="t('queue')"
          :disabled="!store.settingsReady || busy"
          :class="{ rotating: store.queue.enabled }"
          @click="showQueue = true"
        >
          <Repeat2 />
          {{ store.queue.enabled ? t('rotating') : t('queue') }} · {{ store.queueItems.length }}
        </ElButton>
      </section>
    </section>
    <aside v-if="docked" class="inspector" :aria-label="t('details')">
      <PlaybackStatus v-if="!inspected" docked :disabled="busy" />
      <WallpaperDetails
        v-if="inspected"
        :key="wallpaperSource(inspected)"
        :draft="draft"
        :cell="inspected"
        docked
        :disabled="busy"
        v-model:minimize="minimize"
        @favorite="favorite"
        @edit="openEditor(inspected)"
        @menu="detailMenu(inspected!, $event)"
      />
      <p class="empty-hint" v-else>{{ t('selectPrompt') }}</p>
    </aside>
    <WallpaperContextMenu
      v-if="menu"
      v-bind="menu"
      :busy="busy"
      @close="menu = undefined"
      @apply="quickApply"
      @details="openDetails"
      @stop="stop"
      @queue="toggleQueued"
      @favorite="favorite"
      @move="folderCells = [$event]"
      @export="exportPackage"
      @edit="openEditor($event)"
      @remove="remove"
    />
    <ApplyBar
      v-if="!docked && applying && selected"
      :key="wallpaperSource(selected)"
      :draft="draft"
      v-model:minimize="minimize"
      :cell="selected"
      :confirm-leave="confirmLeave"
      @menu="detailMenu(selected!, $event)"
      @close="closeDetails"
      @edit="openEditor(selected)"
    />
    <FolderDialog
      v-if="folderCells.length"
      :action="{ kind: 'move', cells: folderCells }"
      :folders="folders"
      @saved="folderSaved"
      @close="folderCells = []"
    />
    <LibraryDrop
      v-if="isLibrary"
      :disabled="busy || editing || applying || showQueue || !!menu"
      @open="openEditor(undefined, $event)"
      @saved="resetFilters"
    />
    <WallpaperEditor
      v-if="editing"
      :initial-media="media"
      :cell="selected"
      @close="editing = false"
      @saved="onSaved"
    />
    <RotationPanel v-if="showQueue" @close="showQueue = false" />
  </main>
</template>

<style scoped>
.workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}
.workspace.wide {
  grid-template-columns: minmax(0, 1fr) clamp(336px, 29vw, 418px);
  column-gap: clamp(18px, 2vw, 32px);
}
.inspector {
  display: flex;
  flex-direction: column;
  overflow: auto;
  min-width: 0;
  padding: 0 clamp(16px, 1.6vw, 22px);
  background: var(--panel);
  border: 1px solid var(--bd-color);
  border-radius: 20px;
  box-shadow: var(--shadow-edge-glow);
  scrollbar-width: thin;
  scroll-padding-bottom: 96px;
}
.empty-hint {
  color: var(--muted);
  padding: 20px 0;
  text-align: center;
}
.selection {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px;
  background: var(--surface);
  border-radius: 10px;
  font-size: 13px;
}
.selection button {
  padding: 6px 9px;
  display: flex;
  gap: 6px;
  align-items: center;
  color: var(--accent);
}
.selection .bulk-delete {
  margin-left: auto;
  color: var(--danger);
  border-radius: 8px;
}
.selection .bulk-delete:enabled:hover {
  background: color-mix(in srgb, var(--danger) 10%, transparent);
}
:global(.el-message-box .delete-list) {
  margin: 12px 0 0;
  padding-left: 18px;
  max-height: min(190px, 30vh);
  overflow: auto;
  overflow-wrap: anywhere;
  color: var(--muted);
}
.selection button:disabled {
  color: var(--muted);
  opacity: 0.65;
}
.library {
  min-width: 0;
  padding: 0 10px;
  margin: 0 -10px;
  overflow: auto;
  display: flex;
  flex-direction: column;
}

.playback,
.filters,
.types,
.select-mode,
.favorite-filter {
  display: flex;
  align-items: center;
}
.playback {
  flex: none;
  margin-top: auto;
  gap: 6px;
  flex-wrap: wrap;
  background: var(--surface);
  border: 1px solid var(--bd-color);
  border-radius: 12px;
  padding: 7px 9px;
  box-shadow: var(--shadow-edge-glow);
}

.filters {
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 6px;
  color: var(--muted);
  font-size: 13px;
}
.types {
  gap: 2px;
  padding: 2px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--muted) 8%, transparent);
}
.types button,
.select-mode,
.favorite-filter {
  padding: 5px clamp(8px, 0.78vw, 14px);
  border-radius: 9px;
  font-weight: 600;
}
.filters button:hover {
  color: var(--accent);
  background: var(--bg-hover-fill);
}
.filters button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--accent-fill);
}
.types button[aria-pressed='true'] {
  background: var(--panel);
  box-shadow: var(--control-shadow);
}
.select-mode,
.favorite-filter {
  gap: 5px;
}
.select-mode {
  margin-left: auto;
}
.favorite-filter {
  min-height: 31px;
}
.folder-filter {
  width: 142px;
}
.reset {
  width: 30px;
  height: 30px;
}
.tag-filter {
  width: 132px;
}
.view-options {
  display: flex;
  gap: 6px;
  align-items: center;
}
.sort {
  width: 130px;
}
.filters :deep(.el-select__wrapper) {
  background: transparent;
  box-shadow: none;
  border-radius: 9px;
  padding-inline: 8px;
}
.filters :deep(.el-select__wrapper:hover) {
  background: var(--bg-hover-fill);
}
.filters :deep(.el-select__wrapper.is-focused) {
  box-shadow: inset 0 0 0 1px var(--accent);
}
.filters :deep(.el-select__placeholder),
.filters :deep(.el-select__prefix),
.filters :deep(.el-select__caret) {
  color: var(--muted);
  font-size: 13px;
}
.playback .el-button {
  margin: 0;
  padding-inline: 11px;
}

.rotating {
  color: var(--accent);
}

.warning {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  color: var(--danger);
  background: var(--surface);
  border-radius: 10px;
  overflow-wrap: anywhere;
  margin-bottom: 6px;
}

.cards {
  min-height: 125px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr));
  align-content: start;
  gap: clamp(16px, 1.4vw, 22px);
  overflow: auto;
  margin: 0 -10px 4px;
  padding: 10px 10px 16px;
  scrollbar-width: thin;
}
.cards[data-layout='compact'] {
  grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
  gap: 16px;
}
.cards[data-layout='list'] {
  grid-template-columns: minmax(0, 1fr);
  gap: 9px;
}
@media (min-width: 1280px) {
  .types button {
    padding-inline: 15px;
    font-size: 14px;
  }
}
.notice {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: safe center;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
  text-align: center;
  padding: 12px 12px 54px;
}

.notice p {
  color: var(--muted);
  overflow-wrap: anywhere;
  max-width: 100%;
}

.notice button {
  margin-top: 8px;
}

.library-art {
  width: 92px;
  height: 72px;
  display: grid;
  place-items: center;
  color: var(--accent);
  margin: 20px 0 12px;
  isolation: isolate;
  position: relative;
}
.library-art::before,
.library-art::after {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 0;
  border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--accent) 18%, transparent);
}
.library-art::before {
  transform: rotate(-12deg) translate(-13px, -8px);
  background: color-mix(in srgb, var(--accent) 21%, transparent);
}
.library-art::after {
  background: linear-gradient(135deg, var(--panel), var(--accent-fill));
  box-shadow: var(--shadow);
}
.welcome p {
  max-width: 450px;
}
.start-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
.start-actions .el-button {
  margin-left: 0;
  height: 37px;
}

.danger {
  color: var(--danger);
}

.spinner {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 3px solid var(--bd-color);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
