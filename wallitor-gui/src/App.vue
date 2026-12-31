<script setup lang="ts">
import { t, errorMessage, locale } from '@/i18n'
import { onBeforeMount, onUnmounted, ref, watchEffect } from 'vue'
import en from 'element-plus/es/locale/lang/en'
import zhCN from 'element-plus/es/locale/lang/zh-cn'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { DESKTOP_STATUS, PAUSE_STATUS, type DesktopUpdate, type PauseUpdate } from '@/ts/playback'
import { setLucideProps, X } from '@lucide/vue'
import { RouterView, useRouter } from 'vue-router'
import { ElButton, ElConfigProvider, ElMessage, ElMessageBox } from 'element-plus'
import LibrarySidebar from '@/components/LibrarySidebar.vue'
import TitleBar from '@/components/TitleBar.vue'
import { useUpdateLifecycle } from '@/ts/useUpdateLifecycle'
import { checkWorkshopUpdates } from '@/ts/workshop'
import { listenForWorkshopLinks } from '@/ts/workshopLinks'
import { useWallpaperStore } from '@/store'
import { useTray } from '@/ts/tray'
import { uiFontStack } from '@/ts/uiFont'
import { recordDiagnostic } from '@/ts/diagnostics'

setLucideProps({ size: 16, strokeWidth: 1.6, nonScalingStroke: true })
const theme = window.matchMedia('(prefers-color-scheme: dark)')
const store = useWallpaperStore()
import { startAgent } from '@/ts/agent'

useTray()
useUpdateLifecycle(store)
onUnmounted(startAgent())
onUnmounted(listenForWorkshopLinks(useRouter()))
const displayListener = listen('wallitor:display-change', () => store.displayChanged(), {
  target: 'main'
})
const statusListener = listen<PauseUpdate>(
  PAUSE_STATUS,
  ({ payload }) => store.updatePause(payload),
  { target: 'main' }
)
const settingsError = ref('')
const hostListener = listen<DesktopUpdate>(
  DESKTOP_STATUS,
  ({ payload }) => store.updateHost(payload),
  { target: 'main' }
)
const restoring = ref(false)
watchEffect(() => {
  document.documentElement.lang = locale.value
})
watchEffect(() => {
  document.documentElement.style.setProperty('--ui-font', uiFontStack(store.settings.ui_font))
})
let refreshTimer: number | undefined
function updateTheme() {
  document.documentElement.classList.toggle('dark', theme.matches)
}

async function loadSettings(reset = false) {
  if (restoring.value) return
  restoring.value = true
  try {
    if (reset) {
      const confirmed = await ElMessageBox.confirm(t('resetPrompt'), t('resetTitle'), {
        confirmButtonText: t('reset'),
        cancelButtonText: t('cancel'),
        type: 'warning',
        closeIcon: X
      }).catch(() => false)
      if (!confirmed) return
      const backup = await invoke<string>('reset_invalid_settings')
      ElMessage.success(t('backupSaved', { path: backup }))
    }
    await store.loadSettings()
    settingsError.value = ''
  } catch (error) {
    settingsError.value = errorMessage(error)
    recordDiagnostic('settings', 'failed')
  } finally {
    restoring.value = false
  }
}

onBeforeMount(() => {
  updateTheme()
  theme.addEventListener('change', updateTheme)
  void store.refreshDisplays()
  void Promise.all([store.loadWallpapers(), loadSettings()]).then(([loaded]) => {
    if (loaded && store.settingsReady && store.settings.check_updates)
      void checkWorkshopUpdates(store.wpList)
  })
  window.addEventListener('focus', store.refreshDisplays)
  refreshTimer = window.setInterval(store.refreshDisplays, 10000)
})
onUnmounted(() => {
  void statusListener.then((unlisten) => unlisten())
  void hostListener.then((unlisten) => unlisten())
  void displayListener.then((unlisten) => unlisten())
  theme.removeEventListener('change', updateTheme)
  window.removeEventListener('focus', store.refreshDisplays)
  clearInterval(refreshTimer)
})
</script>

<template>
  <ElConfigProvider :locale="locale === 'en' ? en : zhCN">
    <TitleBar />
    <section v-if="settingsError" class="settings-error" role="alert">
      <span>{{ t('settingsUnavailable') }} {{ settingsError }}</span>
      <ElButton size="small" :disabled="restoring" @click="loadSettings()">{{
        t('retrySettings')
      }}</ElButton>
      <ElButton size="small" :disabled="restoring" @click="loadSettings(true)">{{
        t('reset')
      }}</ElButton>
    </section>
    <div v-if="store.settingsReady || settingsError" class="app-body">
      <LibrarySidebar />
      <RouterView v-slot="{ Component, route }">
        <KeepAlive include="HomeView,FoldersView">
          <component :is="Component" :key="route.name" />
        </KeepAlive>
      </RouterView>
    </div>
  </ElConfigProvider>
</template>

<style scoped>
.app-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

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
