<script setup lang="ts">
import { onBeforeMount, onUnmounted, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { setLucideProps, X } from '@lucide/vue'
import { RouterView } from 'vue-router'
import { ElButton, ElMessage, ElMessageBox } from 'element-plus'
import TitleBar from '@/components/TitleBar.vue'
import { useWallpaperStore } from '@/store'

setLucideProps({ size: 16, strokeWidth: 1.6, nonScalingStroke: true })
const theme = window.matchMedia('(prefers-color-scheme: dark)')
const store = useWallpaperStore()
const settingsError = ref('')
const restoring = ref(false)
let refreshTimer: number | undefined
function updateTheme() {
  document.documentElement.classList.toggle('dark', theme.matches)
}

async function loadSettings(reset = false) {
  if (restoring.value) return
  restoring.value = true
  try {
    if (reset) {
      const confirmed = await ElMessageBox.confirm(
        '将先在程序目录备份损坏的 settings.json，再恢复默认偏好并清空轮换队列。壁纸库不受影响。',
        '备份并重置设置',
        { confirmButtonText: '备份并重置', cancelButtonText: '取消', type: 'warning', closeIcon: X }
      ).catch(() => false)
      if (!confirmed) return
      const backup = await invoke<string>('reset_invalid_settings')
      ElMessage.success('原设置已备份到 ' + backup)
    }
    await store.loadSettings()
    settingsError.value = ''
  } catch (error) {
    settingsError.value = error instanceof Error ? error.message : String(error)
  } finally {
    restoring.value = false
  }
}

onBeforeMount(() => {
  updateTheme()
  theme.addEventListener('change', updateTheme)
  void store.refreshDisplays()
  window.addEventListener('focus', store.refreshDisplays)
  refreshTimer = window.setInterval(store.refreshDisplays, 10000)
  void loadSettings()
})
onUnmounted(() => {
  theme.removeEventListener('change', updateTheme)
  window.removeEventListener('focus', store.refreshDisplays)
  clearInterval(refreshTimer)
})
</script>

<template>
  <TitleBar />
  <section v-if="settingsError" class="settings-error" role="alert">
    <span>设置暂不可用，已暂停保存和轮换。{{ settingsError }}</span>
    <ElButton size="small" :disabled="restoring" @click="loadSettings()">重试读取</ElButton>
    <ElButton size="small" :disabled="restoring" @click="loadSettings(true)">备份并重置</ElButton>
  </section>
  <RouterView />
</template>

<style scoped>
.settings-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  margin: 0 clamp(16px, 3.5vw, 52px);
  padding: 10px 12px;
  gap: 8px;
  color: var(--danger);
  background: var(--surface);
  border-radius: 10px;
}
.settings-error span {
  flex: 1 1 240px;
  overflow-wrap: anywhere;
}
</style>
