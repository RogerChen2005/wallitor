<script setup lang="ts">
import { ref } from 'vue'
import { ElDialog, ElSelect, ElOption, ElButton, ElMessage } from 'element-plus'
import { X } from '@lucide/vue'
import { invoke } from '@tauri-apps/api/core'
import { t, errorMessage } from '@/i18n'
import type { Cell } from '@/ts/types'
import { wallpaperId } from '@/ts/playback'
const props = defineProps<{ cells: Cell[]; folders: string[] }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const folder = ref(props.cells.length === 1 ? (props.cells[0].config.folder ?? '') : '')
const saving = ref(false)
async function move() {
  if (saving.value) return
  saving.value = true
  try {
    const value = folder.value.trim()
    await invoke('move_wallpapers', {
      ids: props.cells.map((c) => wallpaperId(c.path)),
      folder: value
    })
    for (const cell of props.cells) cell.config.folder = value
    ElMessage.success(t('saved'))
    emit('saved')
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <ElDialog
    :model-value="true"
    class="wallitor-dialog"
    :close-icon="X"
    align-center
    :show-close="!saving"
    :close-on-click-modal="!saving"
    :close-on-press-escape="!saving"
    :title="t('moveSelected', { count: cells.length })"
    @close="emit('close')"
  >
    <label
      >{{ t('folderPick') }}
      <ElSelect
        v-model="folder"
        :aria-label="t('folderPick')"
        filterable
        allow-create
        default-first-option
        :disabled="saving"
      >
        <ElOption value="" :label="t('uncategorized')" />
        <ElOption v-for="name in folders" :key="name" :value="name" :label="name" />
      </ElSelect>
    </label>
    <template #footer>
      <ElButton :disabled="saving" @click="emit('close')">{{ t('cancel') }}</ElButton>
      <ElButton type="primary" :loading="saving" @click="move">{{ t('save') }}</ElButton>
    </template>
  </ElDialog>
</template>
