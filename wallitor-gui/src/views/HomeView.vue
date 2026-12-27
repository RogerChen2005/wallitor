<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElButton, ElInput, ElMessage, ElMessageBox, ElOption, ElSelect } from 'element-plus'
import ApplyBar from '@/components/ApplyBar.vue'
import CRMenu from '@/components/CRMenu.vue'
import CRMenuCell from '@/components/CRMenuCell.vue'
import ItemCard from '@/components/ItemCard.vue'
import RotationPanel from '@/components/RotationPanel.vue'
import SvgIcon from '@/components/SvgIcon.vue'
import WallpaperEditor from '@/components/WallpaperEditor.vue'
import { useWallpaperStore } from '@/store'
import { wallpaperId } from '@/ts/playback'
import type { Cell } from '@/ts/types'

const store = useWallpaperStore()
const query = ref('')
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
    store.loading ||
    store.applying ||
    store.queueBusy ||
    deleting.value ||
    stopping.value ||
    refreshing.value
)
const current = computed(() => store.wpList.find((cell) => cell.path === store.currentPath))
const inQueue = computed(
  () => selected.value && store.queue.ids.includes(wallpaperId(selected.value.path))
)
const keyword = computed(() => query.value.trim().toLowerCase())
const items = computed(() => {
  const result = store.wpList.filter(({ config }) => {
    const type = config.info.media_type === 'html' ? 'html 网页' : 'video 视频'
    return [config.name, config.info.description, config.info.entry_point, type].some((value) =>
      value.toLowerCase().includes(keyword.value)
    )
  })
  return result.sort((a, b) => {
    if (sort.value === 'name')
      return a.config.name.localeCompare(b.config.name, 'zh-CN', { numeric: true })
    const diff = a.config.info.created - b.config.info.created
    return sort.value === 'newest' ? -diff : diff
  })
})

onMounted(() => store.loadWallpapers())

async function refreshDisplays() {
  refreshing.value = true
  try {
    await store.refreshDisplays()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    refreshing.value = false
  }
}

async function toggleQueued() {
  menu.value = undefined
  if (!selected.value || busy.value) return
  const id = wallpaperId(selected.value.path)
  const queue = store.queue
  const removing = inQueue.value
  const ids = removing ? queue.ids.filter((item) => item !== id) : [...queue.ids, id]
  try {
    await store.saveQueue({ ...queue, ids, enabled: queue.enabled && ids.length >= 2 })
    ElMessage.success(removing ? '已移出轮换队列' : '已加入轮换队列')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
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

function openEditor(item?: Cell) {
  menu.value = undefined
  applying.value = false
  selected.value = item
  editing.value = true
}

function onSaved() {
  editing.value = false
  query.value = ''
}

async function stop() {
  menu.value = undefined
  if (busy.value) return
  stopping.value = true
  try {
    await store.stopWallpaper()
    ElMessage.success('已停止播放')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    stopping.value = false
  }
}

async function remove(item?: Cell) {
  menu.value = undefined
  if (!item || busy.value) return
  if (store.isPlaying(item)) {
    ElMessage.warning(`${store.playingOn(item)} 正在播放这张壁纸，请先停止播放或切换到其他壁纸。`)
    return
  }
  try {
    await ElMessageBox.confirm(
      `将永久删除「${item.config.name}」及其在壁纸库中的文件。原始文件不受影响。`,
      '删除壁纸',
      {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger',
        type: 'warning'
      }
    )
  } catch {
    return
  }

  deleting.value = true
  try {
    await store.deleteWallpaper(item)
    ElMessage.success('已删除壁纸')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <main class="page library">
    <header class="toolbar">
      <h1>壁纸库</h1>
      <span class="count" aria-live="polite">
        <template v-if="keyword">{{ items.length }} / </template>{{ store.wpList.length }} 张
      </span>
      <ElInput
        v-model="query"
        clearable
        placeholder="搜索壁纸"
        aria-label="搜索壁纸"
        title="按标题、描述、文件名或类型（视频、HTML）搜索"
        class="search"
      >
        <template #prefix>
          <svg
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
          >
            <circle cx="8.5" cy="8.5" r="6.1" />
            <path d="m13 13 5 5" />
          </svg>
        </template>
      </ElInput>
      <ElSelect v-model="sort" aria-label="排序方式" class="sort">
        <ElOption value="newest" label="最新添加" />
        <ElOption value="oldest" label="最早添加" />
        <ElOption value="name" label="按名称" />
      </ElSelect>
      <button
        class="icon-button"
        title="刷新"
        aria-label="刷新"
        :disabled="busy"
        @click="store.loadWallpapers()"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M20 10a8 8 0 1 0 0 5m0-11v6h-6" />
        </svg>
      </button>
      <ElButton type="primary" :disabled="busy" @click="openEditor()">
        <SvgIcon name="add" size="18px" />添加壁纸
      </ElButton>
    </header>

    <section class="playback" aria-label="播放控制">
      <ElSelect
        class="target"
        aria-label="显示器 / 模式"
        placeholder="选择显示器"
        :model-value="store.targetId"
        :disabled="busy || !store.targets.length"
        @change="store.selectTarget($event)"
      >
        <template #prefix>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="20" height="13" rx="2" />
            <path d="M12 17v4m-4 0h8" />
          </svg>
        </template>
        <ElOption
          v-for="target in store.targets"
          :key="target.id"
          :value="target.id"
          :label="target.label"
        >
          <span>{{ target.label }}</span>
          <span class="target-detail">{{ target.detail }}</span>
        </ElOption>
      </ElSelect>
      <button
        class="icon-button"
        title="刷新显示器"
        aria-label="刷新显示器"
        :disabled="busy"
        @click="refreshDisplays"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M20 10a8 8 0 1 0 0 5m0-11v6h-6" />
        </svg>
      </button>
      <div class="active-name" role="status">
        <span v-if="current" :title="current.config.name">
          <span>正在播放</span> · {{ current.config.name }}
        </span>
        <span v-else>{{ store.canStop ? '多屏播放中' : '尚未应用壁纸' }}</span>
      </div>
      <ElButton v-if="store.canStop" :disabled="busy" :loading="stopping" @click="stop">
        <SvgIcon name="stop" />停止播放
      </ElButton>
      <ElButton
        aria-label="轮换队列"
        :disabled="store.loading || deleting || refreshing"
        :class="{ rotating: store.queue.enabled }"
        @click="showQueue = true"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M3 11V9a3 3 0 0 1 3-3h14m-3-3 3 3-3 3M21 13v2a3 3 0 0 1-3 3H4m3 3-3-3 3-3" />
        </svg>
        {{ store.queue.enabled ? '轮换中' : '轮换队列' }} · {{ store.queueItems.length }}
      </ElButton>
    </section>
    <div v-if="store.displayError" class="warning" role="alert">
      <span>{{ store.displayError }}</span>
      <ElButton size="small" :disabled="busy" @click="refreshDisplays">重新检测</ElButton>
    </div>
    <div v-if="store.queueError && !showQueue" class="warning" role="alert">
      <span>{{ store.queueError }}</span>
      <ElButton size="small" @click="showQueue = true">查看队列</ElButton>
    </div>
    <div
      v-if="store.loadError && store.wpList.length && !store.loading"
      class="warning"
      role="alert"
    >
      <span>{{ store.loadError }}</span>
      <ElButton size="small" :disabled="busy" @click="store.loadWallpapers()">重试</ElButton>
    </div>
    <div v-if="store.loading || deleting" class="notice" role="status">
      <div class="spinner"></div>
      {{ deleting ? '正在删除壁纸…' : '正在读取壁纸库…' }}
    </div>
    <div v-else-if="store.loadError && !store.wpList.length" class="notice" role="alert">
      <h2>读取壁纸库失败</h2>
      <p>{{ store.loadError }}</p>
      <ElButton @click="store.loadWallpapers()">重试</ElButton>
    </div>
    <div v-else-if="!store.wpList.length" class="notice">
      <img src="@/assets/landscape.svg" alt="" class="empty-art" />
      <h2>添加第一张动态壁纸</h2>
      <p>选择本地视频或单文件 HTML，自定义封面和标题。</p>
      <ElButton type="primary" @click="openEditor()">添加第一张壁纸</ElButton>
    </div>
    <div v-else-if="!items.length" class="notice">
      <h2>没有找到匹配的壁纸</h2>
      <ElButton @click="query = ''">清空搜索</ElButton>
    </div>
    <section v-else class="cards" aria-label="壁纸列表">
      <ItemCard
        v-for="item in items"
        :key="item.path"
        :cell="item"
        :current="item.path === store.currentPath"
        :playing-on="store.playingOn(item)"
        @open="openDetails(item)"
        @menu="(x, y) => openMenu(item, x, y)"
      />
    </section>
    <CRMenu v-if="menu && selected" :x="menu.x" :y="menu.y" @close="menu = undefined">
      <CRMenuCell
        v-if="store.canStop && selected.path === store.currentPath"
        icon="stop"
        @click="stop"
        >停止播放</CRMenuCell
      >
      <CRMenuCell
        v-if="store.targetId"
        :icon="inQueue ? 'window-minimize' : 'add'"
        @click="toggleQueued"
      >
        {{ inQueue ? '移出轮换队列' : '加入轮换队列' }}
      </CRMenuCell>
      <CRMenuCell icon="edit" @click="openEditor(selected)">编辑</CRMenuCell>
      <CRMenuCell icon="delete" class="danger" @click="remove(selected)">删除</CRMenuCell>
    </CRMenu>
    <ApplyBar
      v-if="applying && selected"
      :cell="selected"
      @close="applying = false"
      @edit="openEditor(selected)"
    />
    <WallpaperEditor v-if="editing" :cell="selected" @close="editing = false" @saved="onSaved" />
    <RotationPanel v-if="showQueue" @close="showQueue = false" />
  </main>
</template>

<style scoped>
.library {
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

.target {
  width: 174px;
}

.target-detail {
  margin-left: 18px;
  font-size: 12px;
  color: var(--muted);
  font-weight: 400;
}

.active-name {
  flex: 1;
  min-width: 100px;
  font-size: 13px;
  color: var(--muted);
  border-left: 1px solid var(--bd-color);
  padding-left: 14px;
}

.active-name > span {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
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

.sort {
  width: 110px;
}

.cards {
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

.empty-art {
  width: 174px;
  border-radius: 15px;
  box-shadow: var(--shadow);
  margin: 12px 0;
  border: 5px solid var(--surface);
  transform: rotate(-5deg);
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
