<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useRouter } from 'vue-router'
import { useWallpaperStore } from '@/store'
import SvgIcon from './SvgIcon.vue'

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
    </div>
    <button
      id="titlebar-settings"
      class="icon-button"
      title="设置"
      aria-label="设置"
      @click="router.push('/settings')"
    >
      <SvgIcon name="setting" color="currentColor" size="18px" />
    </button>
    <div class="controls">
      <button class="minimize" title="最小化" aria-label="最小化" @click="appWindow.minimize()">
        <SvgIcon name="window-minimize" />
      </button>
      <button
        class="maximize"
        :title="maximized ? '还原' : '最大化'"
        :aria-label="maximized ? '还原' : '最大化'"
        @click="appWindow.toggleMaximize()"
      >
        <SvgIcon :name="maximized ? 'window-maximized' : 'window-maximize'" size="14px" />
      </button>
      <button class="close" title="隐藏到托盘" aria-label="隐藏到托盘" @click="appWindow.hide()">
        <SvgIcon name="window-close" />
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
  padding: 0 14px 0 16px;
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
  border-radius: 24px;
  border: 1px solid var(--bd-color);
  box-shadow: var(--shadow-edge-glow), var(--shadow);
  background: var(--surface);
  padding: 2px 4px;
  gap: 2px;
}

.controls button {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  justify-content: center;
}

.controls button:hover {
  background: var(--bg-hover-fill);
}

.controls .close:hover {
  background: #d9414b;
  color: white;
}

.mac .controls {
  order: -1;
  gap: 7px;
  padding: 0 4px;
  border: none;
  box-shadow: none;
  background: none;
}

.mac button.minimize {
  background: #ffbc38;
}
.mac button.maximize {
  background: #2ac841;
}
.mac button.close {
  background: #ff5d5b;
  order: -1;
}

.mac .controls button {
  height: 13px;
  width: 13px;
  color: #30251e;
}

.mac .controls .svg-icon {
  opacity: 0;
  scale: 0.7;
}

.mac .controls:hover .svg-icon,
.mac button:focus-visible .svg-icon {
  opacity: 1;
}
</style>
