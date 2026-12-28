<script setup lang="ts">
import { ElOption, ElSelect } from 'element-plus'
import { ChevronDown, Monitor } from '@lucide/vue'
import { t } from '@/i18n'
import { useWallpaperStore } from '@/store'

defineProps<{ disabled?: boolean }>()
const store = useWallpaperStore()
</script>

<template>
  <ElSelect
    class="display-picker"
    :suffix-icon="ChevronDown"
    :aria-label="t('displayMode')"
    :placeholder="t('chooseDisplay')"
    :model-value="store.targetId"
    :disabled="disabled || !store.targets.length"
    @change="store.selectTarget($event)"
  >
    <template #prefix><Monitor /></template>
    <ElOption
      v-for="target in store.targets"
      :key="target.id"
      :value="target.id"
      :label="target.label"
      class="display-option"
    >
      <span>{{ target.label }}</span>
      <small>{{ target.detail }}</small>
    </ElOption>
  </ElSelect>
</template>

<style scoped>
.display-picker {
  width: 174px;
  max-width: 100%;
}
.display-picker:lang(en) {
  width: 208px;
}
.display-option {
  display: flex;
  flex-direction: column;
  justify-content: center;
  height: 52px;
  line-height: 1.45;
}
small {
  font-size: 12px;
  color: var(--muted);
  font-weight: 400;
  max-width: min(290px, calc(100vw - 80px));
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
