<script setup lang="ts">
import { computed, onActivated, onDeactivated, onUnmounted, ref } from 'vue'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { invoke } from '@tauri-apps/api/core'
import { ElButton, ElDialog, ElMessage } from 'element-plus'
import { Import, X } from '@lucide/vue'
import { droppedFiles, hasVisibleModal, mediaName } from '@/ts/library'
import { errorMessage, t } from '@/i18n'
import { useWallpaperStore } from '@/store'

const props = defineProps<{ disabled: boolean }>()
const emit = defineEmits<{ open: [path: string]; saved: [] }>()
const store = useWallpaperStore()
const dragging = ref(false)
const files = ref<string[]>([])
const errors = ref(new Map<string, string>())
const importing = ref(false)
const progress = ref(0)
const hasHtml = computed(() => files.value.some((path) => /\.(?:html?|wallitor)$/i.test(path)))
let active = false
onActivated(() => {
  active = true
})
onDeactivated(() => {
  active = false
  dragging.value = false
})

const listener = getCurrentWebview().onDragDropEvent(({ payload }) => {
  if (payload.type === 'leave' || payload.type === 'drop') dragging.value = false
  if (!active || props.disabled || files.value.length || hasVisibleModal()) return
  if (payload.type === 'enter') dragging.value = true
  if (payload.type !== 'drop') return
  const accepted = droppedFiles(payload.paths)
  if (accepted.length !== payload.paths.length) ElMessage.warning(t('unsupportedDrop'))
  if (accepted.length === 1 && !/\.wallitor$/i.test(accepted[0]!)) emit('open', accepted[0])
  else if (accepted.length) {
    errors.value.clear()
    files.value = accepted
  }
})
onUnmounted(() => {
  void listener.then((stop) => stop())
})

async function importBatch() {
  if (importing.value) return
  importing.value = true
  progress.value = 0
  const failures = new Map<string, string>()
  try {
    for (const media of files.value) {
      try {
        if (/\.wallitor$/i.test(media)) {
          await invoke('import_package', { path: media })
        } else {
          const info = { media, name: mediaName(media), description: '', preview: '' }
          const result = await invoke<string>('new_wallpaper', { info })
          if (result !== 'Success') throw new Error(result)
        }
      } catch (err) {
        failures.set(media, errorMessage(err))
      }
      progress.value++
    }
    const count = files.value.length - failures.size
    if (count) {
      await store.loadWallpapers()
      emit('saved')
      ElMessage.success(t('batchDone', { count }))
    }
    errors.value = failures
    files.value = [...failures.keys()]
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <div v-if="dragging && !disabled" class="drop" role="status">
    <Import :size="36" />{{ t('dropFiles') }}
  </div>
  <ElDialog
    v-if="files.length"
    :model-value="true"
    class="wallitor-dialog"
    align-center
    :title="t('batchTitle', { count: files.length })"
    :close-icon="X"
    :show-close="!importing"
    :close-on-click-modal="false"
    :close-on-press-escape="!importing"
    @close="files = []"
  >
    <p v-if="hasHtml">{{ t('htmlHint') }}</p>
    <ul>
      <li v-for="file in files" :key="file" :title="file">
        {{ file.split(/[\\/]/).pop() }}
        <small v-if="errors.has(file)">{{ errors.get(file) }}</small>
      </li>
    </ul>
    <template #footer>
      <ElButton :disabled="importing" @click="files = []">{{ t('cancel') }}</ElButton>
      <ElButton type="primary" :loading="importing" @click="importBatch">
        {{
          importing ? progress + ' / ' + files.length : errors.size ? t('retry') : t('addLibrary')
        }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.drop {
  position: fixed;
  inset: 52px 16px 16px;
  z-index: 20;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--accent);
  background: var(--panel);
  border: 2px dashed var(--accent);
  border-radius: 16px;
  font-weight: 600;
}
ul {
  padding: 0;
  list-style: none;
}
li {
  padding: 10px 0;
  border-bottom: 1px solid var(--bd-color);
  overflow-wrap: anywhere;
}
small {
  display: block;
  color: var(--danger);
}
</style>
