<script setup lang="ts">
import { t, errorMessage, locale, wallpaperCount } from '@/i18n'
import { computed, ref, watch } from 'vue'
import { ElButton, ElDrawer, ElInput, ElInputNumber } from 'element-plus'
import { useWallpaperStore } from '@/store'
import { wallpaperId } from '@/ts/playback'
import { timeOrder } from '@/ts/rotationPlan'
import type { RotationQueue } from '@/ts/types'
import { ChevronDown, ChevronUp, GripVertical, ListPlus, Search, X } from '@lucide/vue'
import { useQueueDrag } from '@/ts/queueDrag'
import { filterWallpapers, toggleSelection } from '@/ts/library'
import DisplayPicker from './DisplayPicker.vue'
import WallpaperCover from './WallpaperCover.vue'

const emit = defineEmits<{ close: [] }>()
const store = useWallpaperStore()
const visible = ref(true)
const error = ref('')
const pending = ref(false)
const { drag, start, track, finish, cancel } = useQueueDrag(move)
const busy = computed(() => pending.value || store.applying || store.queueBusy || !store.targetId)
const ready = computed(() => store.queueItems.length >= 2)
const modes = ['sequential', 'shuffle', 'schedule'] as const
const mode = computed(() => store.queue.mode ?? 'sequential')
const timed = computed(() => mode.value === 'schedule')
const playbackLabel = computed(() => {
  const ids = store.targetId === 'all' ? store.displays.map((d) => d.id) : [store.targetId]
  const count = ids.filter((id) => store.pauseFor(id)).length
  return count === 0 ? t('playing') : count === ids.length ? t('paused') : t('partPaused')
})
const rows = computed(() => {
  const cells = new Map(store.queueItems.map((cell) => [wallpaperId(cell.path), cell]))
  const ids = timed.value ? timeOrder(store.queue) : store.queue.ids
  return ids.map((id) => ({ id, cell: cells.get(id) }))
})
const available = computed(() => {
  const included = new Set(store.queue.ids)
  return store.wpList.filter((cell) => !included.has(wallpaperId(cell.path)))
})
const picking = ref(false)
const search = ref('')
const selected = ref<string[]>([])
const positions = computed(() => new Map(selected.value.map((id, i) => [id, i + 1])))
const choices = computed(() =>
  filterWallpapers(available.value, search.value).map((cell) => ({
    cell,
    id: wallpaperId(cell.path)
  }))
)
const allSelected = computed(
  () => choices.value.length > 0 && choices.value.every(({ id }) => positions.value.has(id))
)

function showPicker(open: boolean) {
  cancel()
  search.value = ''
  selected.value = []
  error.value = ''
  picking.value = open
}

watch(
  () => store.targetId,
  () => showPicker(!rows.value.length && !!available.value.length),
  { immediate: true }
)

function addSelected() {
  if (!selected.value.length) return
  const next = { ...store.queue, ids: [...store.queue.ids, ...selected.value] }
  void run(async () => {
    await store.saveQueue(next)
    showPicker(false)
  })
}

const nextTime = computed(() => {
  if (!store.queue.enabled || !store.queueNextAt) return ''
  return new Date(store.queueNextAt).toLocaleString(locale.value, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
})

async function run(action: () => Promise<void>) {
  if (busy.value) return
  pending.value = true
  error.value = ''
  try {
    await action()
  } catch (reason) {
    error.value = errorMessage(reason)
  } finally {
    pending.value = false
  }
}

function save(change: Partial<RotationQueue>) {
  const next = { ...store.queue, ...change }
  if (next.ids.length < 2) next.enabled = false
  return run(() => store.saveQueue(next))
}

function changeInterval(interval: number | null | undefined) {
  if (interval != null && interval !== store.queue.interval) {
    void save({ interval })
  }
}

async function changeTime(id: string, event: Event) {
  const input = event.target as HTMLInputElement
  const times = store.queue.times
  if (times?.[id] === input.value) return
  await save({ times: { ...times, [id]: input.value } })
  // Restore the committed start on conflict or an unsuccessful settings write.
  input.value = store.queue.times?.[id] ?? ''
}

function move(index: number, direction: number) {
  const ids = [...store.queue.ids]
  const destination = index + direction
  if (destination < 0 || destination >= ids.length) return
  ids.splice(destination, 0, ...ids.splice(index, 1))
  void save({ ids })
}

function remove(id: string) {
  void save({ ids: store.queue.ids.filter((entry) => entry !== id) })
}
</script>

<template>
  <ElDrawer
    v-model="visible"
    class="wallitor-drawer"
    :show-close="false"
    size="min(450px, 100%)"
    :close-on-click-modal="!pending"
    :close-on-press-escape="!pending"
    @closed="emit('close')"
  >
    <template #header="{ close, titleId, titleClass }">
      <h2 :id="titleId" :class="titleClass">{{ t('queue') }}</h2>
      <button class="icon-button" :disabled="pending" :aria-label="t('closeQueue')" @click="close">
        <X :size="18" />
      </button>
    </template>
    <div class="summary">
      <DisplayPicker :disabled="busy || selected.length > 0" />
      <span
        >{{ wallpaperCount(store.queueItems.length) }} ·
        {{ store.queue.enabled ? t('rotating') : t('off') }}</span
      >
    </div>
    <template v-if="picking">
      <div class="pick-tools">
        <ElInput v-model="search" clearable :placeholder="t('search')" :aria-label="t('search')">
          <template #prefix><Search /></template>
        </ElInput>
        <ElButton
          :disabled="busy || !choices.length"
          @click="
            selected = toggleSelection(
              selected,
              choices.map(({ id }) => id)
            )
          "
          >{{ allSelected ? t('clearSelection') : t('selectAll') }}</ElButton
        >
      </div>
      <div class="picks">
        <button
          v-for="{ id, cell } in choices"
          :key="id"
          :disabled="busy"
          :aria-pressed="positions.has(id)"
          :title="cell.config.name"
          @click="selected = toggleSelection(selected, [id])"
        >
          <WallpaperCover :cell="cell" />
          <span>{{ cell.config.name }}</span>
          <b aria-hidden="true">{{ positions.get(id) }}</b>
        </button>
      </div>
      <p v-if="!choices.length" class="empty">{{ t('noResults') }}</p>
    </template>
    <template v-else>
      <div class="modes" role="group" :aria-label="t('modePicker')">
        <button
          v-for="choice in modes"
          :key="choice"
          :aria-pressed="mode === choice"
          :disabled="busy"
          @click="choice !== mode && save({ mode: choice })"
        >
          {{ t(choice) }}
        </button>
      </div>
      <p v-if="timed" class="timing">{{ t('scheduleHint') }}</p>
      <ElButton
        v-if="store.wpList.length"
        class="add"
        :disabled="busy || !available.length"
        @click="showPicker(true)"
      >
        <ListPlus />{{ available.length ? t('addToQueue') : t('allQueued') }}
      </ElButton>
      <ol v-if="rows.length" :aria-label="t('order')">
        <li
          v-for="({ id, cell }, index) in rows"
          :key="id"
          :class="{
            current: cell && cell.path === store.currentPath,
            dragging: drag?.from === index,
            before: drag?.to === index && drag.from > index,
            after: drag?.to === index && drag.from < index
          }"
        >
          <button
            v-if="!timed"
            class="grip"
            :disabled="busy || rows.length < 2"
            :title="t('reorder')"
            :aria-label="t('reorder')"
            @pointerdown="start($event, index)"
            @pointermove="track"
            @pointerup="finish"
            @pointercancel="cancel"
            @lostpointercapture="cancel"
            @keydown.up.prevent="move(index, -1)"
            @keydown.down.prevent="move(index, 1)"
            @keydown.esc="cancel"
          >
            <GripVertical />
          </button>
          <span v-if="!timed" class="number">{{ index + 1 }}</span>
          <div class="thumbnail">
            <WallpaperCover v-if="cell" :cell="cell" />
          </div>
          <div class="info">
            <span :title="cell?.config.name">{{ cell?.config.name || t('unavailable') }}</span>
            <small v-if="cell && cell.path === store.currentPath">{{ playbackLabel }}</small>
          </div>
          <input
            v-if="timed"
            class="start-time"
            type="time"
            required
            :value="store.queue.times?.[id]"
            :aria-label="t('startsAt', { name: cell?.config.name || id })"
            :disabled="busy || !cell"
            @change="changeTime(id, $event)"
          />
          <button
            v-if="!timed"
            class="icon-button"
            :title="t('up')"
            :aria-label="t('moveUp', { name: cell?.config.name || id })"
            :disabled="busy || !index"
            @click="move(index, -1)"
          >
            <ChevronUp :size="18" />
          </button>
          <button
            v-if="!timed"
            class="icon-button"
            :title="t('down')"
            :aria-label="t('moveDown', { name: cell?.config.name || id })"
            :disabled="busy || index === rows.length - 1"
            @click="move(index, 1)"
          >
            <ChevronDown :size="18" />
          </button>
          <button
            class="icon-button remove"
            :title="t('remove')"
            :aria-label="t('removeItem', { name: cell?.config.name || id })"
            :disabled="busy"
            @click="remove(id)"
          >
            <X />
          </button>
        </li>
      </ol>
      <div v-else class="empty">
        <h2>{{ t('emptyQueue') }}</h2>
        <p>
          {{ store.wpList.length ? t('queueHint') : t('queueFirst') }}
        </p>
      </div>
    </template>
    <template #footer>
      <p v-if="error || store.queueError" class="error" role="alert">
        {{ error || store.queueError }}
      </p>
      <div v-if="picking" class="pick-footer">
        <small>{{ t('pickHint') }}</small>
        <ElButton :disabled="pending" @click="showPicker(false)">{{ t('cancel') }}</ElButton>
        <ElButton
          type="primary"
          :loading="pending"
          :disabled="busy || !selected.length"
          @click="addSelected"
        >
          {{ t('addSelected', { count: selected.length }) }}
        </ElButton>
      </div>
      <template v-else>
        <div v-if="!timed" class="interval">
          <label for="rotation-minutes">{{ t('interval') }}</label>
          <ElInputNumber
            id="rotation-minutes"
            :aria-label="t('interval')"
            controls-position="right"
            :model-value="store.queue.interval"
            :min="1"
            :max="1440"
            :precision="0"
            :value-on-clear="store.queue.interval"
            :disabled="busy"
            @change="changeInterval"
          />
          {{ store.queue.interval === 1 ? t('minute') : t('minutes') }}
        </div>
        <p class="schedule" role="status">
          <template v-if="!ready">{{ t('needTwo') }}</template>
          <template v-else-if="store.paused">{{ t('manualReason') }}</template>
          <template v-else-if="nextTime">{{ t('nextTime', { time: nextTime }) }}</template>
          <template v-else>{{ t('autoSave') }}</template>
        </p>
        <ElButton
          :disabled="busy || !ready || store.paused"
          @click="run(() => store.advanceQueue())"
          >{{ t('next') }}</ElButton
        >
        <ElButton
          type="primary"
          :disabled="busy || (!ready && !store.queue.enabled)"
          @click="save({ enabled: !store.queue.enabled })"
        >
          {{ store.queue.enabled ? t('pauseRotation') : t('startRotation') }}
        </ElButton>
      </template>
    </template>
  </ElDrawer>
</template>

<style scoped>
.pick-tools,
.pick-footer,
.summary,
.interval,
li {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pick-tools {
  position: sticky;
  top: 0;
  background: var(--panel);
  z-index: 1;
  padding: 6px 0;
}

.pick-footer {
  flex-wrap: wrap;
  justify-content: flex-end;
  border-top: 1px solid var(--bd-color);
  padding-top: 14px;
}

.pick-footer small {
  margin-right: auto;
  color: var(--muted);
}

.pick-footer .el-button + .el-button {
  margin: 0;
}

.add {
  width: 100%;
}

.modes {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 3px;
  padding: 3px;
  margin-bottom: 12px;
  border-radius: 10px;
  background: var(--bg-hover-fill);
}
.modes button {
  height: 30px;
  border-radius: 8px;
  color: var(--muted);
}
.modes button:not(:disabled):hover {
  color: var(--text-color);
}
.modes button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--panel);
  box-shadow: var(--shadow);
  font-weight: 600;
}
.timing {
  font-size: 13px;
  color: var(--muted);
  margin-bottom: 12px;
}
.start-time {
  color: var(--text-color);
  background: var(--surface);
  border: 1px solid var(--bd-color);
  font: inherit;
  font-variant-numeric: tabular-nums;
  padding: 4px 6px;
  border-radius: 7px;
}
.start-time:focus-visible {
  outline: 2px solid var(--accent);
}
.picks {
  margin-top: 6px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(148px, 100%), 1fr));
  gap: 12px;
}
.picks button {
  position: relative;
  aspect-ratio: 1.9;
  max-height: 138px;
  width: 100%;
  border-radius: 10px;
  overflow: hidden;
  color: white;
}
.picks button:hover {
  box-shadow: var(--shadow);
}
.picks button[aria-pressed='true'] {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.picks button:focus-visible {
  outline: 3px solid var(--text-color);
}
.picks b {
  display: grid;
  place-content: center;
  border-radius: 50%;
  min-width: 21px;
  height: 21px;
  background: rgb(15 24 37 / 45%);
  border: 1px solid #fffd;
  font-size: 12px;
  position: absolute;
  right: 9px;
  top: 9px;
}
.picks button[aria-pressed='true'] b {
  background: #196bc9;
}
.picks span {
  position: absolute;
  text-align: left;
  font-weight: 600;
  inset: auto 0 0;
  padding: 20px 10px 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  background: linear-gradient(transparent, rgb(3 12 28 / 89%));
}
.summary {
  flex-wrap: wrap;
  justify-content: space-between;
  margin-bottom: 14px;
}
.summary span,
.number,
.schedule,
.empty p {
  color: var(--muted);
  font-size: 13px;
}

ol {
  margin: 14px 0 0;
  padding: 0;
}

li {
  padding: 7px 4px;
  gap: 4px;
  border-radius: 9px;
}
li.current {
  background: var(--bg-hover-fill);
}
.grip {
  color: var(--muted);
  cursor: grab;
  width: 22px;
  height: 36px;
  touch-action: none;
  user-select: none;
}
.grip:active {
  cursor: grabbing;
}
li.dragging {
  opacity: 0.55;
}
li.before {
  box-shadow: inset 0 2px var(--accent);
}
li.after {
  box-shadow: inset 0 -2px var(--accent);
}
.number {
  flex: none;
  min-width: 24px;
  text-align: center;
}

.thumbnail {
  background: var(--bg-hover-fill);
  border-radius: 7px;
  width: 54px;
  aspect-ratio: 1.5;
  overflow: hidden;
  margin-right: 6px;
}

.info {
  flex: 1;
  min-width: 0;
}
.info span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
small {
  color: var(--accent);
}
.remove:hover {
  color: var(--danger);
}
button:disabled {
  opacity: 0.46;
}

.empty {
  text-align: center;
  padding: 48px 16px;
}
.empty p {
  margin-top: 8px;
}
.interval {
  border-top: 1px solid var(--bd-color);
  padding-top: 14px;
}
.interval label {
  margin-right: auto;
}
.interval .el-input-number {
  width: 116px;
}
.schedule,
.error {
  text-align: left;
  margin: 8px 0 14px;
}
.error {
  color: var(--danger);
  overflow-wrap: anywhere;
  max-height: 16vh;
  overflow: auto;
}
</style>
