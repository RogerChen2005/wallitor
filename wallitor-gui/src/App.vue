<script setup lang="ts">
import { onBeforeMount, onUnmounted } from 'vue'
import { RouterView } from 'vue-router'
import { ElMessage } from 'element-plus'
import TitleBar from '@/components/TitleBar.vue'
import { useWallpaperStore } from '@/store'

const theme = window.matchMedia('(prefers-color-scheme: dark)')
const store = useWallpaperStore()
function updateTheme() {
  document.documentElement.classList.toggle('dark', theme.matches)
}

onBeforeMount(async () => {
  updateTheme()
  theme.addEventListener('change', updateTheme)
  try {
    await store.loadSettings()
  } catch (error) {
    ElMessage.error(`读取设置失败，${error instanceof Error ? error.message : String(error)}`)
  }
})
onUnmounted(() => theme.removeEventListener('change', updateTheme))
</script>

<template>
  <TitleBar />
  <RouterView />
</template>
