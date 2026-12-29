<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { ElSelectV2 } from 'element-plus'
import { ChevronDown, RefreshCw, RotateCcw, Type } from '@lucide/vue'
import { invoke } from '@tauri-apps/api/core'
import { locale, t } from '@/i18n'
import { uiFontStack } from '@/ts/uiFont'

const props = defineProps<{ modelValue: string; disabled: boolean }>()
const emit = defineEmits<{ change: [family: string] }>()
const families = shallowRef<string[]>([])
const loading = ref(true)
const failed = computed(() => !loading.value && !families.value.length)
const missing = computed(
  () =>
    !!props.modelValue && families.value.length > 0 && !families.value.includes(props.modelValue)
)
const options = computed(() => {
  const order = new Intl.Collator(locale.value, { numeric: true })
  const names = [...families.value].sort(order.compare)
  // Keep the saved name visible even if this PC doesn't have that font.
  if (props.modelValue && !names.includes(props.modelValue)) names.unshift(props.modelValue)
  return [
    { label: t('defaultFont'), value: '' },
    ...names.map((name) => ({ label: name, value: name }))
  ]
})

async function load() {
  loading.value = true
  try {
    families.value = await invoke<string[]>('list_font_families')
  } catch {
    families.value = []
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<template>
  <div class="font-info">
    <h3>{{ t('uiFont') }}</h3>
    <p role="status">{{ t(failed ? 'fontListFailed' : missing ? 'missingFont' : 'uiFontHint') }}</p>
  </div>
  <div class="font-picker">
    <ElSelectV2
      class="family-select"
      :aria-label="t('uiFont')"
      :model-value="modelValue"
      :disabled="disabled || failed"
      :loading="loading"
      :options="options"
      :empty-values="[null, undefined]"
      :placeholder="t('defaultFont')"
      :suffix-icon="ChevronDown"
      :height="228"
      :item-height="38"
      filterable
      @change="emit('change', $event)"
    >
      <template #prefix><Type :size="16" /></template>
      <template #default="{ item }">
        <span class="family-option">
          <span :title="item.label">{{ item.label }}</span>
          <span aria-hidden="true" :style="{ fontFamily: uiFontStack(item.value) }">Aa 字 12</span>
        </span>
      </template>
    </ElSelectV2>
    <button
      v-if="failed"
      class="icon-button"
      :aria-label="t('retry')"
      :title="t('retry')"
      @click="load"
    >
      <RefreshCw />
    </button>
    <button
      class="icon-button reset-font"
      :aria-label="t('resetFont')"
      :title="t('resetFont')"
      :disabled="disabled || !modelValue"
      @click="emit('change', '')"
    >
      <RotateCcw />
    </button>
  </div>
</template>

<style scoped>
.font-info {
  min-width: 0;
  overflow-wrap: anywhere;
}
h3 {
  font-size: 15px;
  font-weight: 600;
  margin: 0 0 4px;
}
p {
  font-size: 13px;
  color: var(--muted);
}
.font-picker,
.family-option {
  display: flex;
  align-items: center;
  gap: 6px;
  /* Preserve a readable way to switch back from a decorative font. */
  font-family: var(--system-ui-font);
}
.font-picker {
  flex: none;
}
.family-select {
  width: clamp(240px, 28vw, 304px);
}
.family-option {
  width: 100%;
  gap: 12px;
  justify-content: space-between;
  font-size: 14px;
  line-height: 38px;
}
.family-option span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.family-option span:last-child {
  flex: none;
  max-width: 40%;
  color: var(--muted);
}
.icon-button {
  color: var(--muted);
}
</style>
