<script setup lang="ts">
import { t, errorMessage, wallpaperCount } from '@/i18n'
import {
  computed,
  defineAsyncComponent,
  onActivated,
  onDeactivated,
  ref,
  watch,
  onBeforeUnmount
} from 'vue'
import { storeToRefs } from 'pinia'
import { useLibraryView } from '@/store/libraryView'
import { onBeforeRouteLeave } from 'vue-router'
import { ElButton, ElInput, ElMessage, ElMessageBox, ElOption, ElSelect } from 'element-plus'
import PlaybackStatus from '@/components/PlaybackStatus.vue'
import LibraryDrop from '@/components/LibraryDrop.vue'
import DisplayPicker from '@/components/DisplayPicker.vue'
import { uncommittedStyle, whileBusy } from '@/ts/operations'
import { useWallpaperDraft, wallpaperSource } from '@/ts/wallpaperDraft'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import ItemCard from '@/components/ItemCard.vue'
import {
  ChevronDown,
  CircleStop,
  Folder,
  CheckCheck,
  SkipForward,
  ArrowUpDown,
  Tags,
  FolderInput,
  Plus,
  RefreshCw,
  Repeat2,
  Search,
  X
} from '@lucide/vue'
import { useWallpaperStore } from '@/store'
import { wallpaperId } from '@/ts/playback'
import { hasVisibleModal, noFolder } from '@/ts/library'
import type { Cell, WallpaperSample } from '@/ts/types'

const WallpaperSamples = defineAsyncComponent(() => import('@/components/WallpaperSamples.vue'))
const FolderDialog = defineAsyncComponent(() => import('@/components/FolderDialog.vue'))
const WallpaperDetails = defineAsyncComponent(() => import('@/components/WallpaperDetails.vue'))
const ApplyBar = defineAsyncComponent(() => import('@/components/ApplyBar.vue'))
const WallpaperContextMenu = defineAsyncComponent(
  () => import('@/components/WallpaperContextMenu.vue')
)
const WallpaperEditor = defineAsyncComponent(() => import('@/components/WallpaperEditor.vue'))
const RotationPanel = defineAsyncComponent(() => import('@/components/RotationPanel.vue'))
const store = useWallpaperStore()
const view = useLibraryView()
const { filters, query, folders, filtered, items, sort } = storeToRefs(view)
const { resetFilters } = view
const folderLabel = computed(() =>
  filters.value.folder === noFolder ? t('uncategorized') : filters.value.folder || ''
)
const search = ref<InstanceType<typeof ElInput>>()
const cards = ref<HTMLElement>()
let scrollPosition = 0
watch(
  [query, filters, sort, () => store.settings.library_layout],
  () => {
    scrollPosition = 0
    if (cards.value) cards.value.scrollTop = 0
  },
  { deep: true }
)
const minimize = ref(true)
const initialSample = ref<WallpaperSample>()
const media = ref('')
const savingFavorite = ref(false)
const types = ['all', 'video', 'html'] as const
const pendingPath = ref('')
const queued = computed(() => new Set(store.queue.ids))
const selected = ref<Cell>()
const menu = ref<{ x: number; y: number; cell: Cell }>()
const folderCells = ref<Cell[]>([])
const selecting = ref(false)
const selection = ref(new Set<string>())
const picked = computed(() => store.wpList.filter((item) => selection.value.has(item.path)))
const widthQuery = matchMedia('(min-width: 1160px)')
const wide = ref(widthQuery.matches)
const docked = computed(() => wide.value && store.wpList.length > 0)
const inspected = computed(() => {
  if (!docked.value) return selected.value
  // Keep an unsaved draft pinned, even if the user filters its card out of view.
  if (selected.value && (uncommittedStyle.value || items.value.includes(selected.value))) {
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
    uncommittedStyle.value = dirty
  }
)
onBeforeUnmount(() => {
  uncommittedStyle.value = false
})
function resize() {
  if (widthQuery.matches) applying.value = false
  else if (wide.value && uncommittedStyle.value && inspected.value) {
    selected.value = inspected.value
    applying.value = true
  }
  wide.value = widthQuery.matches
}
widthQuery.addEventListener('change', resize)
onBeforeUnmount(() => widthQuery.removeEventListener('change', resize))
watch(
  () => store.wpList,
  (items) => {
    selected.value = items.find((item) => item.path === selected.value?.path)
    if (!selected.value) applying.value = false
    const paths = new Set(items.map((item) => item.path))
    selection.value = new Set([...selection.value].filter((path) => paths.has(path)))
  }
)
async function confirmLeave() {
  if (!uncommittedStyle.value) return true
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
  selection.value.clear()
}
function folderSaved() {
  folderCells.value = []
  endSelection()
  filters.value.folder = ''
}
function selectMatches() {
  const remove = items.value.every((item) => selection.value.has(item.path))
  for (const item of items.value)
    if (remove) selection.value.delete(item.path)
    else selection.value.add(item.path)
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
const refreshing = ref(false)
const showQueue = ref(false)
const busy = computed(
  () =>
    savingFavorite.value ||
    store.busy ||
    store.updating ||
    store.loading ||
    store.applying ||
    store.queueBusy ||
    deleting.value ||
    stopping.value ||
    refreshing.value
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

function focusSearch(event: KeyboardEvent) {
  if (
    event.key.toLowerCase() !== 'f' ||
    !event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    !search.value ||
    applying.value ||
    editing.value ||
    showQueue.value ||
    menu.value ||
    deleting.value ||
    hasVisibleModal()
  )
    return
  event.preventDefault()
  search.value.select()
}
onBeforeRouteLeave(async () => {
  if (!(await confirmLeave())) return false
  scrollPosition = cards.value?.scrollTop ?? 0
})
onActivated(() => {
  if (cards.value) cards.value.scrollTop = scrollPosition
  window.addEventListener('keydown', focusSearch)
})
onDeactivated(() => window.removeEventListener('keydown', focusSearch))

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

async function refresh(includeLibrary = false) {
  if (includeLibrary && !(await confirmLeave())) return
  refreshing.value = true
  try {
    await Promise.all([store.refreshDisplays(), includeLibrary && store.loadWallpapers()])
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    refreshing.value = false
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
    if (selection.value.has(item.path)) selection.value.delete(item.path)
    else selection.value.add(item.path)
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

async function openEditor(item?: Cell, sample?: WallpaperSample, path = '') {
  if (!(await confirmLeave())) return
  media.value = path
  initialSample.value = sample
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
      confirmButtonClass: 'el-button--danger',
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
      <header class="toolbar">
        <h1>{{ t(filters.favorites ? 'favorites' : 'library') }}</h1>
        <span class="count" aria-live="polite">
          <template v-if="filtered">{{ items.length }} / </template
          >{{ wallpaperCount(store.wpList.length) }}
        </span>
        <ElInput
          v-if="store.wpList.length"
          ref="search"
          v-model="query"
          aria-keyshortcuts="Control+f"
          @keydown.esc="query = ''"
          clearable
          :placeholder="t('search')"
          :aria-label="t('search')"
          :title="t('searchHint')"
          class="search"
        >
          <template #prefix>
            <Search />
          </template>
        </ElInput>
        <button
          class="icon-button"
          :title="t('refreshAll')"
          :aria-label="t('refresh')"
          :disabled="busy"
          @click="refresh(true)"
        >
          <RefreshCw :class="{ spinning: refreshing }" />
        </button>
        <ElButton class="add" :disabled="busy" @click="openEditor()">
          <Plus :size="18" />{{ t('add') }}
        </ElButton>
      </header>

      <div v-if="store.wpList.length" class="filters">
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
          v-if="store.tags.length || filters.tag"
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
          <ElOption v-for="tag in store.tags" :key="tag" :value="tag" :label="tag" />
        </ElSelect>
        <button
          v-if="filters.folder"
          class="folder-chip"
          :aria-label="t('clearFolder', { name: folderLabel })"
          :title="folderLabel"
          @click="filters.folder = ''"
        >
          <Folder :size="15" />
          <span>{{ folderLabel }}</span>
          <X :size="14" />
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
        <ElSelect :suffix-icon="ChevronDown" v-model="sort" :aria-label="t('sort')" class="sort">
          <template #prefix><ArrowUpDown :size="15" /></template>
          <ElOption value="newest" :label="t('newest')" />
          <ElOption value="oldest" :label="t('oldest')" />
          <ElOption value="name" :label="t('byName')" />
        </ElSelect>
      </div>
      <div v-if="selecting" class="selection">
        <span>{{ t('selectedCount', { count: picked.length }) }}</span>
        <button @click="selectMatches">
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
      <section v-else-if="!store.wpList.length" class="welcome">
        <h2>{{ t('samples') }}</h2>
        <p>{{ t('sampleHint') }}</p>
        <WallpaperSamples @select="openEditor(undefined, $event)" />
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
          @menu="(x, y) => openMenu(item, x, y)"
        />
      </section>
      <section class="playback" :aria-label="t('controls')">
        <DisplayPicker :disabled="busy" />
        <PlaybackStatus v-model:visible="view.displaysOpen" :disabled="busy" />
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
      :cells="folderCells"
      :folders="folders"
      @saved="folderSaved"
      @close="folderCells = []"
    />
    <LibraryDrop
      :disabled="busy || editing || applying || showQueue || !!menu"
      @open="openEditor(undefined, undefined, $event)"
      @saved="resetFilters"
    />
    <WallpaperEditor
      v-if="editing"
      :initial-sample="initialSample"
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
  min-height: 0;
  min-width: 0;
  padding: 10px clamp(16px, 1.7vw, 28px) 14px clamp(10px, 1.6vw, 25px);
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

.toolbar,
.playback,
.filters,
.types,
.select-mode,
.folder-chip {
  display: flex;
  align-items: center;
}
.toolbar {
  gap: 9px;
  margin-bottom: 12px;
  min-height: 40px;
}
.toolbar h1 {
  flex: none;
  font-size: clamp(23px, 2.1vw, 30px);
}

.toolbar .add {
  background: var(--accent-fill);
  border-color: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--accent);
  border-radius: 11px;
  height: 38px;
  font-weight: 600;
  padding-inline: clamp(14px, 1.75vw, 30px);
}
.toolbar .add:enabled:hover {
  background: color-mix(in srgb, var(--accent) 12%, var(--accent-fill));
}
.toolbar .add:disabled {
  opacity: 0.62;
}
.toolbar .icon-button {
  color: var(--muted);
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
.folder-chip {
  padding: 5px clamp(8px, 0.78vw, 14px);
  border-radius: 9px;
  font-weight: 600;
}
.filters button:hover {
  color: var(--accent);
  background: var(--bg-hover-fill);
}
.filters button[aria-pressed='true'],
.folder-chip {
  color: var(--accent);
  background: var(--accent-fill);
}
.types button[aria-pressed='true'] {
  background: var(--panel);
  box-shadow: var(--control-shadow);
}
.select-mode,
.folder-chip {
  gap: 5px;
}
.select-mode {
  margin-left: auto;
}
.folder-chip span {
  overflow: hidden;
  max-width: 100px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.reset {
  width: 30px;
  height: 30px;
}
.tag-filter {
  width: 132px;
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

.count {
  margin-right: auto;
  font-size: 13px;
  color: var(--muted);
  white-space: nowrap;
}

.search {
  width: clamp(165px, 23vw, 326px);
  min-width: 138px;
  flex-shrink: 1;
}
.search:lang(en) {
  min-width: 196px;
}
.search :deep(.el-input__wrapper) {
  border-radius: 11px;
  min-height: 36px;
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
  .toolbar {
    min-height: 50px;
    margin-bottom: 16px;
  }
  .toolbar .add {
    height: 41px;
  }
  .search :deep(.el-input__wrapper) {
    min-height: 39px;
  }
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

.welcome {
  overflow: auto;
  min-height: 140px;
  padding: 6px 5px 20px;
  margin: 0 -5px;
}
.welcome p {
  color: var(--muted);
  margin: 3px 0 13px;
}
.welcome :deep(.samples) {
  max-width: 960px;
}

.spinning {
  animation: spin 0.8s linear infinite;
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
