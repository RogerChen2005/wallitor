<script setup lang="ts">
import { computed } from 'vue'
import {
  CircleStop,
  ListMinus,
  ListPlus,
  Star,
  Pencil,
  Trash2,
  Play,
  FolderInput,
  PackageOpen,
  SlidersHorizontal
} from '@lucide/vue'
import { t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { wallpaperId } from '@/ts/playback'
import type { Cell } from '@/ts/types'
import ContextMenu from './ContextMenu.vue'

const props = defineProps<{ x: number; y: number; cell: Cell; busy: boolean }>()
const emit = defineEmits<{
  close: []
  details: [cell: Cell]
  apply: [cell: Cell]
  stop: []
  queue: [cell: Cell]
  favorite: [cell: Cell]
  move: [cell: Cell]
  export: [cell: Cell]
  edit: [cell: Cell]
  remove: [cell: Cell]
}>()
const store = useWallpaperStore()
const items = computed(() => {
  const { cell, busy } = props
  const current = store.canStop && cell.path === store.currentPath
  const queued = store.queue.ids.includes(wallpaperId(cell.path))
  return [
    current
      ? { icon: CircleStop, label: t('stop'), run: () => emit('stop') }
      : {
          icon: Play,
          label: t('apply'),
          disabled: !store.targetId,
          run: () => emit('apply', cell)
        },
    { icon: SlidersHorizontal, label: t('personalize'), run: () => emit('details', cell) },
    {
      icon: Star,
      label: t(cell.config.favorite ? 'unfavorite' : 'favorite'),
      run: () => emit('favorite', cell)
    },
    {
      icon: queued ? ListMinus : ListPlus,
      label: t(queued ? 'fromQueue' : 'toQueue'),
      disabled: !store.targetId || !store.settingsReady,
      run: () => emit('queue', cell)
    },
    { icon: FolderInput, label: t('moveFolder'), run: () => emit('move', cell) },
    { icon: Pencil, label: t('edit'), shortcut: 'F2', run: () => emit('edit', cell) },
    { icon: PackageOpen, label: t('exportWallpaper'), run: () => emit('export', cell) },
    {
      icon: Trash2,
      label: t('delete'),
      danger: true,
      separator: true,
      run: () => emit('remove', cell)
    }
  ].map((item) => ({ ...item, disabled: busy || item.disabled }))
})
</script>
<template>
  <ContextMenu
    :x="x"
    :y="y"
    :items="items"
    :label="t('actionsFor', { name: cell.config.name })"
    @close="emit('close')"
  />
</template>
