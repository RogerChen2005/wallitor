<script setup lang="ts">
import { onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue'
import { ElButton, ElInput } from 'element-plus'
import { Plus, RefreshCw, Search } from '@lucide/vue'
import { t } from '@/i18n'
import { hasVisibleModal } from '@/ts/library'

defineProps<{
  heading: string
  total: string
  matches?: number
  searchLabel: string
  searchHint?: string
  searchLimit?: number
  refreshHint?: string
  addLabel?: string
  busy: boolean
  refreshing: boolean
}>()
defineEmits<{ refresh: []; add: [] }>()
const query = defineModel<string>({ required: true })
const search = ref<InstanceType<typeof ElInput>>()
function focusSearch(event: KeyboardEvent) {
  if (
    event.key.toLowerCase() !== 'f' ||
    !event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    !search.value ||
    hasVisibleModal()
  )
    return
  event.preventDefault()
  search.value.select()
}
function bindShortcut() {
  window.addEventListener('keydown', focusSearch)
}
function unbindShortcut() {
  window.removeEventListener('keydown', focusSearch)
}
onMounted(bindShortcut)
onActivated(bindShortcut)
onDeactivated(unbindShortcut)
onUnmounted(unbindShortcut)
</script>

<template>
  <header class="toolbar">
    <slot />
    <h1 :title="heading">{{ heading }}</h1>
    <span class="count" aria-live="polite">
      <template v-if="matches !== undefined">{{ matches }} / </template>{{ total }}
    </span>
    <ElInput
      v-if="searchLabel"
      ref="search"
      v-model="query"
      :maxlength="searchLimit"
      aria-keyshortcuts="Control+f"
      @keydown.esc="query = ''"
      clearable
      :placeholder="searchLabel"
      :aria-label="searchLabel"
      :title="searchHint ?? searchLabel + ' (Ctrl+F)'"
      class="search"
    >
      <template #prefix><Search /></template>
    </ElInput>
    <button
      class="icon-button"
      :title="refreshHint ?? t('refreshAll')"
      :aria-label="t('refresh')"
      :disabled="busy"
      @click="$emit('refresh')"
    >
      <RefreshCw :class="{ spinning: refreshing }" />
    </button>
    <slot name="actions" />
    <ElButton v-if="addLabel" class="add" :disabled="busy" @click="$emit('add')">
      <Plus :size="18" />{{ addLabel }}
    </ElButton>
  </header>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;

  gap: 9px;
  margin-bottom: 12px;
  min-height: 40px;
}
.toolbar h1 {
  flex: 0 1 auto;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: clamp(23px, 2.1vw, 30px);
}

.toolbar .add {
  background: var(--accent-fill);
  border-color: color-mix(in srgb, var(--accent) 10%, transparent);
  color: var(--accent);
  border-radius: 11px;
  height: 38px;
  font-weight: 600;
  padding-inline: clamp(14px, 1.75vw, 30px);
}
.toolbar .add:enabled:hover {
  background: color-mix(in srgb, var(--accent) 12%, var(--accent-fill));
}
.toolbar .add:disabled {
  opacity: 0.62;
}
.toolbar .icon-button {
  color: var(--muted);
}
.count {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: auto;
  font-size: 13px;
  color: var(--muted);
  white-space: nowrap;
}

.search {
  width: clamp(165px, 23vw, 326px);
  min-width: 138px;
  flex-shrink: 1;
}
.search:lang(en) {
  min-width: 196px;
}
.search :deep(.el-input__wrapper) {
  border-radius: 11px;
  min-height: 36px;
}
@media (min-width: 1280px) {
  .toolbar {
    min-height: 50px;
    margin-bottom: 16px;
  }
  .toolbar .add {
    height: 41px;
  }
  .search :deep(.el-input__wrapper) {
    min-height: 39px;
  }
}
.spinning {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
