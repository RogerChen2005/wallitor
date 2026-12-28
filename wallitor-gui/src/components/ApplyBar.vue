<script setup lang="ts">
import { t, errorMessage, locale } from '@/i18n'
import { computed, ref } from 'vue'
import { ElButton, ElCheckbox, ElDrawer, ElMessage, ElSwitch } from 'element-plus'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useWallpaperStore } from '@/store'
import type { Cell } from '@/ts/types'
import WallpaperCover from './WallpaperCover.vue'
import DisplayPicker from './DisplayPicker.vue'
import { Pencil, X } from '@lucide/vue'

const props = defineProps<{ cell: Cell }>()
const minimize = defineModel<boolean>('minimize', { required: true })
const emit = defineEmits<{ close: []; edit: [] }>()
const store = useWallpaperStore()
const visible = ref(true)
const isHtml = computed(() => props.cell.config.info.media_type === 'html')
const mute = ref(props.cell.config.option.mute)
const error = ref('')

async function apply() {
  if (store.applying || store.queueBusy) return
  error.value = ''
  try {
    await store.applyWallpaper(props.cell, mute.value)
  } catch (reason) {
    error.value = errorMessage(reason)
    return
  }

  if (!minimize.value) {
    visible.value = false
    return
  }
  emit('close')
  try {
    await getCurrentWebviewWindow().minimize()
  } catch {
    ElMessage.warning(t('minimizeFailed'))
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
      <h2 :id="titleId" :class="titleClass">{{ t('details') }}</h2>
      <button
        v-if="!store.applying"
        class="icon-button"
        :aria-label="t('closeDetails')"
        @click="close"
      >
        <X :size="18" />
      </button>
    </template>
    <div class="cover"><WallpaperCover :cell="cell" /></div>
    <h2>{{ cell.config.name }}</h2>
    <p class="meta">
      {{ isHtml ? t('html') : t('video') }} ·
      {{
        t('addedOn', { date: new Date(cell.config.info.created * 1000).toLocaleDateString(locale) })
      }}
    </p>
    <p v-if="cell.config.info.description" class="description">
      {{ cell.config.info.description }}
    </p>
    <p v-if="cell.config.tags?.length" class="meta">
      {{ cell.config.tags.map((tag) => '#' + tag).join('  ') }}
    </p>
    <p v-if="isHtml" class="meta">{{ cell.config.info.entry_point }}</p>
    <div v-else class="mute">
      {{ t('muteOnce') }}
      <ElSwitch v-model="mute" :disabled="store.applying" :aria-label="t('muteOnce')" />
    </div>
    <template #footer>
      <div class="target">
        <span>{{ t('applyTo') }}</span>
        <DisplayPicker :disabled="store.applying || store.queueBusy" />
      </div>
      <ElCheckbox v-model="minimize" :disabled="store.applying">{{
        t('minimizeOnApply')
      }}</ElCheckbox>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <ElButton :disabled="store.applying" @click="emit('edit')">
        <Pencil />{{ t('edit') }}
      </ElButton>
      <ElButton
        type="primary"
        :loading="store.applying"
        :disabled="store.queueBusy || !store.targetId"
        @click="apply"
      >
        {{ store.applying ? t('applying') : t('apply') }}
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
  align-items: center;
  gap: 10px;
  justify-content: space-between;
  color: var(--muted);
  margin-bottom: 12px;
}

.el-checkbox {
  display: flex;
  margin-bottom: 12px;
}

.error {
  color: var(--danger);
  text-align: left;
  margin-bottom: 12px;
  max-height: 24vh;
  overflow: auto;
}
</style>
