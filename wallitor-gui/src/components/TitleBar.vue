<script setup lang="ts">
import { t } from '@/i18n'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useRouter } from 'vue-router'
import { useWallpaperStore } from '@/store'
import UpdateProgress from './UpdateProgress.vue'
import { Copy, Maximize2, Minimize2, Minus, Settings, Square, X } from '@lucide/vue'

const appWindow = getCurrentWebviewWindow()
const router = useRouter()
const store = useWallpaperStore()
const isMac = computed(() => store.settings.title_bar === 'mac')
const maximized = ref(false)

async function updateMaximized() {
  maximized.value = await appWindow.isMaximized()
}
onMounted(() => {
  void updateMaximized()
  window.addEventListener('resize', updateMaximized)
})
onUnmounted(() => window.removeEventListener('resize', updateMaximized))
</script>

<template>
  <header class="titlebar" :class="{ mac: isMac }" data-tauri-drag-region>
    <div class="brand" data-tauri-drag-region>
      <img src="@/assets/logo.svg" alt="" draggable="false" />
      Wallitor
      <UpdateProgress />
    </div>
    <button
      id="titlebar-settings"
      class="icon-button"
      :title="t('settings')"
      :aria-label="t('settings')"
      @click="router.push('/settings')"
    >
      <Settings :size="18" />
    </button>
    <div class="controls" role="group" :aria-label="t('windowControls')">
      <button
        class="minimize"
        :title="t('minimize')"
        :aria-label="t('minimize')"
        @click="appWindow.minimize()"
      >
        <Minus :size="isMac ? 12 : 18" />
      </button>
      <button
        class="maximize"
        :title="maximized ? t('restore') : t('maximize')"
        :aria-label="maximized ? t('restore') : t('maximize')"
        @click="appWindow.toggleMaximize()"
      >
        <template v-if="isMac">
          <Minimize2 v-if="maximized" :size="10" />
          <Maximize2 v-else :size="10" />
        </template>
        <Copy v-else-if="maximized" :size="16" />
        <Square v-else :size="14" />
      </button>
      <button class="close" :title="t('hide')" :aria-label="t('hide')" @click="appWindow.hide()">
        <X :size="isMac ? 12 : 20" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.titlebar,
.brand,
.controls,
.controls button {
  display: flex;
  align-items: center;
}

.titlebar {
  flex: none;
  height: var(--titlebar-height);
  padding: 0 10px 0 16px;
  user-select: none;
  gap: 10px;
}

.brand {
  margin-right: auto;
  font-size: 17px;
  font-weight: 650;
  gap: 8px;
}

.brand img {
  width: 30px;
  pointer-events: none;
}

.controls {
  flex: none;
  gap: 2px;
}

.titlebar:not(.mac) .controls::before {
  content: '';
  height: 16px;
  width: 1px;
  margin-right: 6px;
  background: var(--bd-color);
}

.controls button {
  width: 40px;
  height: 32px;
  border-radius: 8px;
  justify-content: center;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

.controls :deep(svg) {
  stroke-width: 1.5;
  transition:
    transform 100ms ease,
    opacity 120ms ease;
}

.controls :deep(.lucide-copy) {
  scale: -1 1;
}

.controls button:active :deep(svg) {
  transform: scale(0.88);
}

.titlebar:not(.mac) .controls button:hover {
  background: var(--bg-hover-fill);
}

.titlebar:not(.mac) .controls .close:hover {
  background: #c42b3c;
  color: white;
}

.mac .controls {
  order: -1;
  gap: 0;
  margin-left: -4px;
}

.mac .controls button {
  position: relative;
  width: 22px;
  height: 28px;
  color: #30251e;
}

.mac .controls button::before {
  content: '';
  position: absolute;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 10%);
}

.mac button.close {
  order: -1;
}

.mac button.close::before {
  background: #ff605c;
}
.mac button.minimize::before {
  background: #ffbd44;
}
.mac button.maximize::before {
  background: #2dcc4b;
}

.mac .controls :deep(svg) {
  position: relative;
  stroke-width: 1.3;
  opacity: 0;
}

.mac .controls:hover :deep(svg),
.mac .controls:focus-within :deep(svg) {
  opacity: 1;
}
</style>
