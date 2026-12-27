<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElButton, ElInput, ElMessage, ElMessageBox, ElOption, ElSelect } from 'element-plus'
import ApplyBar from '@/components/ApplyBar.vue'
import CRMenu from '@/components/CRMenu.vue'
import CRMenuCell from '@/components/CRMenuCell.vue'
import ItemCard from '@/components/ItemCard.vue'
import SvgIcon from '@/components/SvgIcon.vue'
import WallpaperEditor from '@/components/WallpaperEditor.vue'
import { useWallpaperStore } from '@/store'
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
const busy = computed(() => store.loading || deleting.value || stopping.value)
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
  if (item.path === store.currentPath) {
    ElMessage.warning('这张壁纸正在播放，请先停止播放或切换到其他壁纸。')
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
      <ElButton v-if="store.currentPath" :disabled="busy" :loading="stopping" @click="stop">
        <SvgIcon name="stop" />停止播放
      </ElButton>
      <ElButton type="primary" :disabled="busy" @click="openEditor()">
        <SvgIcon name="add" size="18px" />添加壁纸
      </ElButton>
    </header>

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
        @open="openDetails(item)"
        @menu="(x, y) => openMenu(item, x, y)"
      />
    </section>
    <CRMenu v-if="menu && selected" :x="menu.x" :y="menu.y" @close="menu = undefined">
      <CRMenuCell v-if="selected.path === store.currentPath" icon="stop" @click="stop"
        >停止播放</CRMenuCell
      >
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
