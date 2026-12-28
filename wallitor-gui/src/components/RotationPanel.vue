<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElButton, ElDrawer, ElInputNumber, ElOption, ElSelect } from 'element-plus'
import { useWallpaperStore } from '@/store'
import { wallpaperId } from '@/ts/playback'
import type { RotationQueue } from '@/ts/types'
import { ChevronDown, ChevronUp, X } from '@lucide/vue'
import WallpaperCover from './WallpaperCover.vue'

const emit = defineEmits<{ close: [] }>()
const store = useWallpaperStore()
const visible = ref(true)
const error = ref('')
const pending = ref(false)
const busy = computed(() => pending.value || store.applying || store.queueBusy || !store.targetId)
const ready = computed(() => store.queueItems.length >= 2)
const rows = computed(() => {
  const cells = new Map(store.queueItems.map((cell) => [wallpaperId(cell.path), cell]))
  return store.queue.ids.map((id) => ({ id, cell: cells.get(id) }))
})
const available = computed(() => {
  const included = new Set(store.queue.ids)
  return store.wpList.filter((cell) => !included.has(wallpaperId(cell.path)))
})
const nextTime = computed(() => {
  if (!store.queue.enabled || !store.queueNextAt) return ''
  return new Date(store.queueNextAt).toLocaleString('zh-CN', {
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
    error.value = reason instanceof Error ? reason.message : String(reason)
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

function add(id: string) {
  if (id && !store.queue.ids.includes(id)) {
    void save({ ids: [...store.queue.ids, id] })
  }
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
    @closed="emit('close')"
  >
    <template #header="{ close, titleId, titleClass }">
      <h2 :id="titleId" :class="titleClass">轮换队列</h2>
      <button class="icon-button" aria-label="关闭轮换队列" @click="close">
        <X :size="18" />
      </button>
    </template>
    <div class="summary">
      <strong>{{ store.targetLabel }}</strong>
      <span
        >{{ store.queueItems.length }} 张 · {{ store.queue.enabled ? '轮换中' : '未启用' }}</span
      >
    </div>
    <div class="add">
      <ElSelect
        aria-label="添加到队列"
        :suffix-icon="ChevronDown"
        filterable
        :model-value="''"
        :placeholder="
          !store.wpList.length ? '壁纸库为空' : available.length ? '添加到队列' : '已添加全部壁纸'
        "
        :disabled="busy || !available.length"
        @change="add"
      >
        <ElOption
          v-for="item in available"
          :key="item.path"
          :value="wallpaperId(item.path)"
          :label="item.config.name"
        />
      </ElSelect>
    </div>
    <ol v-if="rows.length" aria-label="轮换顺序">
      <li
        v-for="({ id, cell }, index) in rows"
        :key="id"
        :class="{ current: cell && cell.path === store.currentPath }"
      >
        <span class="number">{{ index + 1 }}</span>
        <div class="thumbnail">
          <WallpaperCover v-if="cell" :cell="cell" />
        </div>
        <div class="info">
          <span :title="cell?.config.name">{{ cell?.config.name || '壁纸不可用' }}</span>
          <small v-if="cell && cell.path === store.currentPath">正在播放</small>
        </div>
        <button
          class="icon-button"
          title="上移"
          :aria-label="`上移 ${cell?.config.name || id}`"
          :disabled="busy || !index"
          @click="move(index, -1)"
        >
          <ChevronUp :size="18" />
        </button>
        <button
          class="icon-button"
          title="下移"
          :aria-label="`下移 ${cell?.config.name || id}`"
          :disabled="busy || index === rows.length - 1"
          @click="move(index, 1)"
        >
          <ChevronDown :size="18" />
        </button>
        <button
          class="icon-button remove"
          title="移出队列"
          :aria-label="`移出 ${cell?.config.name || id}`"
          :disabled="busy"
          @click="remove(id)"
        >
          <X />
        </button>
      </li>
    </ol>
    <div v-else class="empty">
      <h2>队列为空</h2>
      <p>
        {{
          store.wpList.length
            ? '从上方选择壁纸，也可以在壁纸卡片的菜单中加入队列。'
            : '请先在壁纸库中添加视频或 HTML 壁纸。'
        }}
      </p>
    </div>
    <template #footer>
      <p v-if="error || store.queueError" class="error" role="alert">
        {{ error || store.queueError }}
      </p>
      <div class="interval">
        <label for="rotation-minutes">轮换间隔</label>
        <ElInputNumber
          id="rotation-minutes"
          aria-label="轮换间隔"
          controls-position="right"
          :model-value="store.queue.interval"
          :min="1"
          :max="1440"
          :precision="0"
          :value-on-clear="store.queue.interval"
          :disabled="busy"
          @change="changeInterval"
        />
        分钟
      </div>
      <p class="schedule" role="status">
        <template v-if="!ready">至少添加 2 张壁纸即可轮换。</template>
        <template v-else-if="nextTime">下一次轮换 · {{ nextTime }}</template>
        <template v-else>按列表顺序循环播放，设置会自动保存。</template>
      </p>
      <ElButton :disabled="busy || !ready" @click="run(() => store.advanceQueue())"
        >下一张</ElButton
      >
      <ElButton
        type="primary"
        :disabled="busy || (!ready && !store.queue.enabled)"
        @click="save({ enabled: !store.queue.enabled })"
      >
        {{ store.queue.enabled ? '暂停轮换' : '开始轮换' }}
      </ElButton>
    </template>
  </ElDrawer>
</template>

<style scoped>
.summary,
.interval,
li {
  display: flex;
  align-items: center;
  gap: 8px;
}

.summary {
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
