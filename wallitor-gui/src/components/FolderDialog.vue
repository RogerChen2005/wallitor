<script lang="ts">
import type { Cell } from '@/ts/types'

export type FolderAction =
  { kind: 'move'; cells: Cell[] } | { kind: 'create' } | { kind: 'add' | 'rename'; name: string }
</script>

<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ElDialog,
  ElInput,
  ElSelect,
  ElSelectV2,
  ElOption,
  ElButton,
  ElMessage
} from 'element-plus'
import { X } from '@lucide/vue'
import { t, errorMessage } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { whileBusy } from '@/ts/operations'
import { isValidFolderName } from '@/ts/library'

const store = useWallpaperStore()
const props = defineProps<{ action: FolderAction; folders: string[] }>()
const emit = defineEmits<{ close: []; saved: [name: string] }>()
const action = props.action
function initialName() {
  if (action.kind === 'create') return ''
  if (action.kind === 'move')
    return action.cells.length === 1 ? (action.cells[0].config.folder ?? '') : ''
  return action.name
}
const folder = ref(initialName())
const nameInput = ref<InstanceType<typeof ElInput>>()
const saving = ref(false)
const paths = ref<string[]>([])
const title = computed(() => {
  if (action.kind === 'move') return t('moveSelected', { count: action.cells.length })
  if (action.kind === 'rename') return t('renameFolder')
  if (action.kind === 'add') return t('addToNamedFolder', { name: action.name })
  return t('newFolder')
})
const buttons = {
  move: 'save',
  create: 'createAndMove',
  rename: 'rename',
  add: 'moveHere'
} as const
const choices = computed(() =>
  store.wpList
    .filter((cell) => action.kind !== 'add' || cell.config.folder !== action.name)
    .map(({ config, path }) => ({
      value: path,
      label: config.folder ? config.name + ' · ' + config.folder : config.name
    }))
)
const targets = computed(() => {
  if (action.kind === 'move') return action.cells
  if (action.kind === 'rename')
    return store.wpList.filter((cell) => cell.config.folder === action.name)
  const selected = new Set(paths.value)
  return store.wpList.filter((cell) => selected.has(cell.path))
})
const name = computed(() => folder.value.trim())
const error = computed(() => {
  if (!isValidFolderName(name.value)) return t('badFolder')
  if (action.kind === 'rename' && name.value === action.name) return ''
  if ((action.kind === 'create' || action.kind === 'rename') && props.folders.includes(name.value))
    return t('folderExists')
  return ''
})
const canSave = computed(
  () =>
    !error.value &&
    (action.kind === 'move' || !!name.value) &&
    (action.kind !== 'rename' || name.value !== action.name) &&
    targets.value.length > 0
)
function enter(event: Event) {
  if (!(event instanceof KeyboardEvent) || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  void move()
}
async function move() {
  if (saving.value || !canSave.value) return
  saving.value = true
  try {
    const value = name.value
    await whileBusy(() => store.moveWallpapers(targets.value, value))
    ElMessage.success(t('saved'))
    emit('saved', value)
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
    :title="title"
    @opened="nameInput?.select()"
    @close="emit('close')"
  >
    <label v-if="action.kind === 'move'"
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
        <ElOption v-for="item in folders" :key="item" :value="item" :label="item" />
      </ElSelect>
    </label>
    <div v-else class="folder-fields">
      <ElInput
        v-if="action.kind !== 'add'"
        ref="nameInput"
        v-model="folder"
        :placeholder="t('folderName')"
        :aria-label="t('folderName')"
        :disabled="saving"
        autofocus
        @keydown.enter="enter"
      />
      <template v-if="action.kind !== 'rename'">
        <ElSelectV2
          v-model="paths"
          :options="choices"
          :disabled="saving"
          :placeholder="t('pickWallpapers')"
          :aria-label="t('pickWallpapers')"
          multiple
          collapse-tags
          collapse-tags-tooltip
          filterable
          clearable
        />
        <p>{{ t('folderHint') }}</p>
      </template>
    </div>
    <p v-if="error" class="invalid" role="alert">{{ error }}</p>
    <template #footer>
      <ElButton :disabled="saving" @click="emit('close')">{{ t('cancel') }}</ElButton>
      <ElButton type="primary" :loading="saving" :disabled="!canSave" @click="move">{{
        t(buttons[action.kind])
      }}</ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.folder-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  color: var(--muted);
  line-height: 1.6;
}
.invalid {
  color: var(--danger);
  margin-top: 8px;
}
</style>
