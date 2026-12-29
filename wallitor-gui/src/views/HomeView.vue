<script setup lang="ts">
import { t, errorMessage, locale, wallpaperCount } from '@/i18n'
import { computed, onActivated, onDeactivated, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { ElButton, ElInput, ElMessage, ElMessageBox, ElOption, ElSelect } from 'element-plus'
import PlaybackStatus from '@/components/PlaybackStatus.vue'
import LibraryDrop from '@/components/LibraryDrop.vue'
import DisplayPicker from '@/components/DisplayPicker.vue'
import WallpaperSamples from '@/components/WallpaperSamples.vue'
import ApplyBar from '@/components/ApplyBar.vue'
import CRMenu from '@/components/CRMenu.vue'
import CRMenuCell from '@/components/CRMenuCell.vue'
import ItemCard from '@/components/ItemCard.vue'
import RotationPanel from '@/components/RotationPanel.vue'
import {
  ChevronDown,
  CircleStop,
  ListMinus,
  ListPlus,
  SkipForward,
  Star,
  Tags,
  Pencil,
  Plus,
  RefreshCw,
  Repeat2,
  Search,
  Trash2,
  X
} from '@lucide/vue'
import WallpaperEditor from '@/components/WallpaperEditor.vue'
import { useWallpaperStore } from '@/store'
import { wallpaperId } from '@/ts/playback'
import { filterWallpapers, hasVisibleModal, type LibraryFilters } from '@/ts/library'
import type { Cell, WallpaperSample } from '@/ts/types'

const store = useWallpaperStore()
const query = ref('')
const search = ref<InstanceType<typeof ElInput>>()
const cards = ref<HTMLElement>()
let scrollPosition = 0
const minimize = ref(true)
const initialSample = ref<WallpaperSample>()
const media = ref('')
const savingFavorite = ref(false)
const types = ['all', 'video', 'html'] as const
const filters = ref<LibraryFilters>({ type: 'all', favorites: false, tag: '' })
const filtered = computed(
  () =>
    !!query.value.trim() ||
    filters.value.type !== 'all' ||
    filters.value.favorites ||
    !!filters.value.tag
)
function resetFilters() {
  filters.value = { type: 'all', favorites: false, tag: '' }
  query.value = ''
}
const pendingPath = ref('')
const queued = computed(() => new Set(store.queue.ids))
const sort = ref('newest')
const selected = ref<Cell>()
const menu = ref<{ x: number; y: number }>()
const editing = ref(false)
const applying = ref(false)
const deleting = ref(false)
const stopping = ref(false)
const refreshing = ref(false)
const showQueue = ref(false)
const busy = computed(
  () =>
    savingFavorite.value ||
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
const inQueue = computed(() => selected.value && queued.value.has(wallpaperId(selected.value.path)))
const items = computed(() => {
  const result = filterWallpapers(store.wpList, query.value, filters.value)
  return result.sort((a, b) => {
    if (sort.value === 'name')
      return a.config.name.localeCompare(b.config.name, locale.value, { numeric: true })
    const diff = a.config.info.created - b.config.info.created
    return sort.value === 'newest' ? -diff : diff
  })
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
onBeforeRouteLeave(() => {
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
  if (busy.value || !store.targetId) return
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

function openDetails(item: Cell) {
  if (busy.value) return
  selected.value = item
  applying.value = true
}

function openMenu(item: Cell, x: number, y: number) {
  if (busy.value) return
  selected.value = item
  menu.value = { x, y }
}

function openEditor(item?: Cell, sample?: WallpaperSample, path = '') {
  media.value = path
  initialSample.value = sample
  menu.value = undefined
  applying.value = false
  selected.value = item
  editing.value = true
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
  <main class="page library">
    <header class="toolbar">
      <h1>{{ t('library') }}</h1>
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
      <ElSelect
        v-if="store.wpList.length"
        :suffix-icon="ChevronDown"
        v-model="sort"
        :aria-label="t('sort')"
        class="sort"
      >
        <ElOption value="newest" :label="t('newest')" />
        <ElOption value="oldest" :label="t('oldest')" />
        <ElOption value="name" :label="t('byName')" />
      </ElSelect>
      <button
        class="icon-button"
        :title="t('refreshAll')"
        :aria-label="t('refresh')"
        :disabled="busy"
        @click="refresh(true)"
      >
        <RefreshCw :class="{ spinning: refreshing }" />
      </button>
      <ElButton type="primary" :disabled="busy" @click="openEditor()">
        <Plus :size="18" />{{ t('add') }}
      </ElButton>
    </header>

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
      <button
        class="favorites"
        :aria-pressed="filters.favorites"
        @click="filters.favorites = !filters.favorites"
      >
        <Star :size="15" :fill="filters.favorites ? 'currentColor' : 'none'" />{{ t('favorites') }}
      </button>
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
        v-if="filtered"
        class="icon-button reset"
        :title="t('clearFilters')"
        :aria-label="t('clearFilters')"
        @click="resetFilters"
      >
        <X />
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
    <section v-else ref="cards" class="cards" :aria-label="t('wallpapers')">
      <ItemCard
        v-for="item in items"
        :key="item.path"
        :cell="item"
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
    <CRMenu v-if="menu && selected" :x="menu.x" :y="menu.y" @close="menu = undefined">
      <CRMenuCell
        v-if="store.canStop && selected.path === store.currentPath"
        :icon="CircleStop"
        @click="stop"
        >{{ t('stop') }}</CRMenuCell
      >
      <CRMenuCell
        v-if="store.targetId && store.settingsReady"
        :icon="inQueue ? ListMinus : ListPlus"
        @click="toggleQueued(selected)"
      >
        {{ inQueue ? t('fromQueue') : t('toQueue') }}
      </CRMenuCell>
      <CRMenuCell :icon="Pencil" @click="openEditor(selected)">{{ t('edit') }}</CRMenuCell>
      <CRMenuCell :icon="Trash2" class="danger" @click="remove(selected)">{{
        t('delete')
      }}</CRMenuCell>
    </CRMenu>
    <ApplyBar
      v-if="applying && selected"
      v-model:minimize="minimize"
      :cell="selected"
      @close="applying = false"
      @edit="openEditor(selected)"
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
.library {
  overflow: auto;
  display: flex;
  flex-direction: column;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.toolbar .el-button + .el-button {
  margin-left: 0;
}

.toolbar .el-button {
  padding-inline: 11px;
}

.playback {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  background: var(--surface);
  border: 1px solid var(--bd-color);
  border-radius: 12px;
  padding: 8px 10px;
  margin-bottom: 8px;
  box-shadow: var(--shadow-edge-glow);
}

.filters,
.types,
.favorites {
  display: flex;
  align-items: center;
}
.filters {
  flex-wrap: wrap;
  gap: 8px;
  margin: 3px 0 4px;
  color: var(--muted);
  font-size: 13px;
}
.types {
  gap: 3px;
}
.types button,
.favorites {
  padding: 6px 12px;
  border-radius: 8px;
  font-weight: 600;
}
.filters button:hover,
.filters button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--bg-hover-fill);
}
.favorites {
  gap: 6px;
}
.tag-filter {
  width: 160px;
  margin-left: auto;
}
.reset {
  width: 30px;
  height: 30px;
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
}

.search {
  width: clamp(145px, 21vw, 300px);
}

.search:lang(en) {
  width: clamp(200px, 25vw, 300px);
}

.sort {
  width: 110px;
}

.cards {
  min-height: 135px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
  align-content: start;
  gap: 18px;
  overflow: auto;
  margin: 0 -10px;
  padding: 10px 10px 24px;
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
