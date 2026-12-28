<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElButton, ElDrawer, ElMessage, ElSwitch } from 'element-plus'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useWallpaperStore } from '@/store'
import type { Cell } from '@/ts/types'
import WallpaperCover from './WallpaperCover.vue'
import { Pencil, X } from '@lucide/vue'

const props = defineProps<{ cell: Cell }>()
const emit = defineEmits<{ close: []; edit: [] }>()
const store = useWallpaperStore()
const visible = ref(true)
const isHtml = computed(() => props.cell.config.info.media_type === 'html')
const mute = ref(props.cell.config.option.mute)
const error = ref('')

async function apply() {
  if (store.applying || store.queueBusy) return
  error.value = ''
  const { config } = props.cell
  try {
    await store.applyWallpaper({
      ...props.cell,
      config: { ...config, option: { ...config.option, mute: isHtml.value || mute.value } }
    })
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason)
    return
  }

  emit('close')
  try {
    await getCurrentWebviewWindow().minimize()
  } catch {
    ElMessage.warning('已应用壁纸，窗口未能最小化。')
  }
}
</script>

<template>
  <ElDrawer
    v-model="visible"
    class="wallitor-drawer"
    size="min(380px, 100%)"
    :show-close="false"
    :close-on-click-modal="!store.applying"
    :close-on-press-escape="!store.applying"
    @closed="emit('close')"
  >
    <template #header="{ close, titleId, titleClass }">
      <h2 :id="titleId" :class="titleClass">壁纸详情</h2>
      <button v-if="!store.applying" class="icon-button" aria-label="关闭壁纸详情" @click="close">
        <X :size="18" />
      </button>
    </template>
    <div class="cover"><WallpaperCover :cell="cell" /></div>
    <h2>{{ cell.config.name }}</h2>
    <p class="meta">
      {{ isHtml ? 'HTML 网页' : '视频' }} ·
      {{ new Date(cell.config.info.created * 1000).toLocaleDateString('zh-CN') }} 添加
    </p>
    <p v-if="cell.config.info.description" class="description">
      {{ cell.config.info.description }}
    </p>
    <p v-if="isHtml" class="meta">{{ cell.config.info.entry_point }}</p>
    <div v-else class="mute">
      本次播放静音
      <ElSwitch v-model="mute" :disabled="store.applying" aria-label="本次播放静音" />
    </div>
    <template #footer>
      <div class="target">
        <span>应用到</span>
        <strong>{{ store.targetLabel }}</strong>
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <ElButton :disabled="store.applying" @click="emit('edit')"> <Pencil />编辑 </ElButton>
      <ElButton
        type="primary"
        :loading="store.applying"
        :disabled="store.queueBusy || !store.targetId"
        @click="apply"
      >
        {{ store.applying ? '正在应用…' : '应用壁纸' }}
      </ElButton>
    </template>
  </ElDrawer>
</template>

<style scoped>
.cover {
  aspect-ratio: 16 / 9;
  background: #35547d;
  border-radius: 12px;
  overflow: hidden;
  margin-bottom: 16px;
}

p,
h2 {
  overflow-wrap: anywhere;
}

.meta {
  font-size: 13px;
  color: var(--muted);
  margin-top: 4px;
}

.description {
  margin-top: 14px;
  white-space: pre-wrap;
}

.mute {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-top: 1px solid var(--bd-color);
  margin-top: 16px;
  padding-top: 12px;
}

.target {
  display: flex;
  gap: 10px;
  justify-content: space-between;
  color: var(--muted);
  margin-bottom: 12px;
}

.target strong {
  color: var(--text-color);
  overflow-wrap: anywhere;
}

.error {
  color: var(--danger);
  text-align: left;
  margin-bottom: 12px;
  max-height: 24vh;
  overflow: auto;
}
</style>
