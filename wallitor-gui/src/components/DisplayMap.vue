<script setup lang="ts">
import { t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import type { DisplayScreen } from './useDisplayScreens'
import WallpaperCover from './WallpaperCover.vue'

defineProps<{ screens: DisplayScreen[]; disabled: boolean; compact?: boolean }>()
const store = useWallpaperStore()
</script>

<template>
  <div class="desktop" :class="{ compact }" role="group" :aria-label="t('screenMap')">
    <button
      v-for="screen in screens"
      :key="screen.id"
      class="monitor"
      :style="screen.position"
      :disabled="disabled"
      :title="screen.label"
      :aria-label="screen.label"
      :aria-pressed="screen.selected"
      @click="store.selectTarget(screen.id)"
    >
      <WallpaperCover v-if="screen.cell" :cell="screen.cell" />
      <b>{{ screen.number }}</b>
    </button>
  </div>
</template>

<style scoped>
.desktop {
  position: relative;
  aspect-ratio: 2;
  width: 100%;
  max-width: max(380px, 70vh);
  margin-inline: auto;
}
.compact {
  max-width: 220px;
  margin-block: 10px 0;
}
.monitor {
  position: absolute;
  box-sizing: border-box;
  border: 3px solid transparent;
  overflow: hidden;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: linear-gradient(145deg, var(--accent-fill), var(--panel)) padding-box;
}
.monitor img {
  position: absolute;
  inset: 0;
}
.monitor::after {
  content: '';
  position: absolute;
  inset: 0;
  border: 1px solid var(--bd-color);
  border-radius: 9px;
}
.monitor[aria-pressed='true']::after,
.monitor:enabled:hover::after {
  border: 3px solid var(--accent);
}
.monitor b {
  z-index: 1;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: rgb(5 16 33 / 67%);
  color: white;
  width: 36px;
  height: 36px;
  font-size: 20px;
}
.compact b {
  width: 22px;
  height: 22px;
  font-size: 14px;
}
</style>
