<script setup lang="ts">
import { computed } from 'vue'
import { FolderOpen, FolderInput, FolderMinus, Pencil } from '@lucide/vue'
import { t } from '@/i18n'
import { noFolder } from '@/ts/library'
import ContextMenu from './ContextMenu.vue'

const props = defineProps<{ x: number; y: number; name: string; busy: boolean; canAdd: boolean }>()
const emit = defineEmits<{
  close: []
  open: [name: string]
  rename: [name: string]
  add: [name: string]
  dissolve: [name: string]
}>()
const items = computed(() => {
  const { name, busy } = props
  const open = { icon: FolderOpen, label: t('openFolder'), run: () => emit('open', name) }
  if (name === noFolder) return [open]
  return [
    open,
    {
      icon: FolderInput,
      label: t('addToFolder'),
      disabled: busy || !props.canAdd,
      run: () => emit('add', name)
    },
    {
      icon: Pencil,
      label: t('rename'),
      shortcut: 'F2',
      disabled: busy,
      run: () => emit('rename', name)
    },
    {
      icon: FolderMinus,
      label: t('dissolveFolder'),
      danger: true,
      separator: true,
      disabled: busy,
      run: () => emit('dissolve', name)
    }
  ]
})
</script>

<template>
  <ContextMenu
    :x="x"
    :y="y"
    :items="items"
    :label="t('actionsFor', { name: name === noFolder ? t('uncategorized') : name })"
    @close="emit('close')"
  />
</template>
