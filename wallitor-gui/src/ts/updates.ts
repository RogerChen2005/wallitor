import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ElMessage } from 'element-plus'
import { t } from '@/i18n'
import { recordDiagnostic } from './diagnostics'

export const availableUpdate = ref<string | null>(null)
export const checkingUpdates = ref(false)
let request: Promise<void> | undefined
let showResult = false

// The app and Settings share one check. Only an explicit request needs a
// notification when GitHub is unavailable or the installed version is current.
export function checkForUpdates(manual = true) {
  showResult ||= manual
  if (request) return request
  checkingUpdates.value = true
  request = invoke<string | null>('check_for_updates')
    .then((version) => {
      availableUpdate.value = version
      recordDiagnostic('update', 'ok')
      if (!version && showResult) ElMessage.success(t('latestVersion'))
    })
    .catch(() => {
      recordDiagnostic('update', 'failed')
      if (showResult) ElMessage.error(t('updateFailed'))
    })
    .finally(() => {
      request = undefined
      showResult = false
      checkingUpdates.value = false
    })
  return request
}

export async function openReleases() {
  try {
    await invoke('open_releases')
  } catch {
    ElMessage.error(t('openReleaseFailed'))
  }
}
