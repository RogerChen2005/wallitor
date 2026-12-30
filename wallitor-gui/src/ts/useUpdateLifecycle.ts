import { onUnmounted, watch } from 'vue'
import type { useWallpaperStore } from '@/store'
import { hasVisibleModal } from './library'
import { canRestart } from './operations'
import {
  deferUpdate,
  installWhenIdle,
  startupUpdates,
  stopAutomaticUpdate,
  updatePhase
} from './updates'

export function useUpdateLifecycle(store: ReturnType<typeof useWallpaperStore>) {
  let active = true
  let timer: number | undefined
  let lastInteraction = Date.now()
  const activity = ['pointerdown', 'keydown', 'input', 'wheel'] as const
  const allowed = () =>
    active && store.settingsReady && store.settings.check_updates && !!store.settings.silent_update
  const resetIdle = () => {
    lastInteraction = Date.now()
  }
  function tryInstall() {
    const ready =
      canRestart.value &&
      store.settingsReady &&
      !store.busy &&
      !store.loading &&
      !store.updating &&
      !store.applying &&
      !store.queueBusy &&
      !store.layoutSaveFailed &&
      !hasVisibleModal()
    void installWhenIdle(allowed(), Date.now() - lastInteraction >= 30000, ready)
  }
  watch(updatePhase, (phase) => {
    window.clearInterval(timer)
    if (phase !== 'ready') return
    resetIdle()
    timer = window.setInterval(tryInstall, 2000)
    tryInstall()
  })
  watch(allowed, (enabled) => {
    if (!enabled) stopAutomaticUpdate()
  })
  watch(
    () => store.settingsReady,
    (ready) => {
      if (ready) void startupUpdates(store.settings.check_updates, allowed)
      else deferUpdate()
    },
    { immediate: true }
  )
  activity.forEach((event) => window.addEventListener(event, resetIdle, true))
  onUnmounted(() => {
    active = false
    window.clearInterval(timer)
    activity.forEach((event) => window.removeEventListener(event, resetIdle, true))
    deferUpdate()
  })
}
