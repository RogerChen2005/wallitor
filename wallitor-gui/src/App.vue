<script setup lang="ts">
import { onBeforeMount, onUnmounted } from 'vue'
import { RouterView } from 'vue-router'
import { ElMessage } from 'element-plus'
import TitleBar from '@/components/TitleBar.vue'
import { useWallpaperStore } from '@/store'

const theme = window.matchMedia('(prefers-color-scheme: dark)')
const store = useWallpaperStore()
let refreshTimer: number | undefined
function updateTheme() {
  document.documentElement.classList.toggle('dark', theme.matches)
}

onBeforeMount(async () => {
  updateTheme()
  theme.addEventListener('change', updateTheme)
  void store.refreshDisplays()
  window.addEventListener('focus', store.refreshDisplays)
  refreshTimer = window.setInterval(store.refreshDisplays, 10000)
  try {
    await store.loadSettings()
  } catch (error) {
    ElMessage.error(`读取设置失败，${error instanceof Error ? error.message : String(error)}`)
  }
})
onUnmounted(() => {
  theme.removeEventListener('change', updateTheme)
  window.removeEventListener('focus', store.refreshDisplays)
  clearInterval(refreshTimer)
})
</script>

<template>
  <TitleBar />
  <RouterView />
</template>
