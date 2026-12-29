import { onScopeDispose, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { t, errorMessage } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { hasVisibleModal } from './library'

type TrayAction = 'pause' | 'mute' | 'next' | 'refit' | 'settings'

export function trayState(store: ReturnType<typeof useWallpaperStore>) {
  const target = store.targets.find(({ id }) => id === store.trayTarget)
  return {
    open: t('showWallitor'),
    pause: t(store.paused ? 'resumeAll' : 'pauseAll'),
    mute: t(store.muted ? 'unmuteAll' : 'muteAll'),
    next: target ? t('next') + ' · ' + target.label : t('next'),
    refit: t('refit'),
    settings: t('settings'),
    quit: t('quit'),
    canPause: store.paused || store.hasPlayers || !!target,
    canMute: store.muted || store.hasVideo,
    canAdvance: !!target && !store.paused && store.settingsReady && !store.loading,
    canRefit: store.hasPlayers || !!store.displayError
  }
}

export function useTray() {
  const store = useWallpaperStore()
  const router = useRouter()
  const listener = listen<TrayAction>(
    'tray-action',
    async ({ payload }) => {
      try {
        const state = trayState(store)
        if (payload === 'settings') {
          if (hasVisibleModal()) throw new Error(t('closeDialog'))
          await router.push('/settings')
        } else if (payload === 'refit') store.displayChanged()
        else if (payload === 'next' && state.canAdvance) await store.advanceQueue(store.trayTarget)
        else if (payload === 'mute' && state.canMute) await store.togglePlayback('mute')
        else if (payload === 'pause' && state.canPause) await store.togglePlayback('pause')
      } catch (error) {
        // Failed commands should be visible even when the main window was hidden.
        await invoke('restore_main')
        ElMessage.error(errorMessage(error))
      }
    },
    { target: 'main' }
  )
  onScopeDispose(() => void listener.then((unlisten) => unlisten()))

  // Serialize changes so a slow update cannot overwrite newer labels.
  let sync = listener.then(() => {})
  watch(
    () => trayState(store),
    (state, previous) => {
      if (JSON.stringify(state) === JSON.stringify(previous)) return
      sync = sync
        .then(() => invoke<void>('sync_tray', { state }))
        .catch((error) => console.error('Could not update tray menu', error))
    },
    { immediate: true }
  )
}
