<script setup lang="ts">
import { ref } from 'vue'
import { ElDrawer } from 'element-plus'
import { X } from '@lucide/vue'
import { t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import type { Cell } from '@/ts/types'
import type { WallpaperDraft } from '@/ts/wallpaperDraft'
import WallpaperDetails from './WallpaperDetails.vue'
defineProps<{ cell: Cell; draft: WallpaperDraft; confirmLeave: () => Promise<boolean> }>()
const minimize = defineModel<boolean>('minimize', { required: true })
const emit = defineEmits<{ close: []; edit: []; menu: [event: MouseEvent] }>()
const store = useWallpaperStore()
const visible = ref(true)
</script>
<template>
  <ElDrawer
    v-model="visible"
    class="wallitor-drawer"
    body-class="wallpaper-details-body"
    size="min(404px, 100%)"
    :show-close="false"
    :before-close="
      async (done: () => void) => {
        if (!store.applying && !store.updating && (await confirmLeave())) done()
      }
    "
    @closed="emit('close')"
  >
    <template #header="{ close, titleId, titleClass }">
      <h2 :id="titleId" :class="titleClass">{{ t('details') }}</h2>
      <button
        class="icon-button"
        :disabled="store.applying || store.updating"
        :aria-label="t('closeDetails')"
        @click="close"
      >
        <X />
      </button>
    </template>
    <WallpaperDetails
      :cell="cell"
      :draft="draft"
      v-model:minimize="minimize"
      @edit="emit('edit')"
      @menu="emit('menu', $event)"
      @close="visible = false"
    />
  </ElDrawer>
</template>
