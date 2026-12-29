import { ref } from 'vue'
import { Channel, invoke } from '@tauri-apps/api/core'
import { ElMessage } from 'element-plus'
import { t } from '@/i18n'
import { recordDiagnostic } from './diagnostics'

export const availableUpdate = ref<string | null>(null)
export const checkingUpdates = ref(false)
export const silentUpdateAvailable = ref(false)
export const updatePhase = ref<
  'notice' | 'deferred' | 'downloading' | 'verifying' | 'ready' | 'installing'
>('notice')
type Progress = { received: number; total: number | null }
export const downloadProgress = ref<Progress>({ received: 0, total: null })
let attempt: { request: string; manual: boolean; version: string } | undefined
let cancelling: Promise<unknown> = Promise.resolve()
let request: Promise<void> | undefined
let showResult = false

// The app and Settings share one check. Only an explicit request needs a
// notification when GitHub is unavailable or the installed version is current.
export function checkForUpdates(manual = true) {
  if (attempt) return Promise.resolve()
  showResult ||= manual
  if (request) return request
  checkingUpdates.value = true
  request = invoke<string | null>('check_for_updates')
    .then((version) => {
      availableUpdate.value = version
      updatePhase.value = 'notice'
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

export async function openGitHub(page: 'repository' | 'releases') {
  try {
    await invoke('open_github', { page })
  } catch {
    ElMessage.error(t(page === 'repository' ? 'openRepositoryFailed' : 'openReleaseFailed'))
  }
}

// "Check now" never downloads. One explicit click authorizes only this
// attempt, regardless of the user's automatic update preferences.
export async function startManualUpdate() {
  if (!availableUpdate.value || attempt || checkingUpdates.value) return
  if (!silentUpdateAvailable.value) return openGitHub('releases')
  await download(availableUpdate.value, true, () => true)
}

export function deferUpdate() {
  if (updatePhase.value === 'installing') return
  const old = attempt
  attempt = undefined
  updatePhase.value = 'deferred'
  downloadProgress.value = { received: 0, total: null }
  if (old) {
    cancelling = invoke('defer_update', { request: old.request }).catch(() => {})
  }
}

export function stopAutomaticUpdate() {
  if (attempt && !attempt.manual) deferUpdate()
}

export async function startupUpdates(automatic: boolean, optedIn: () => boolean) {
  silentUpdateAvailable.value = await invoke<boolean>('silent_update_available').catch(() => false)
  if (!automatic) return
  await checkForUpdates(false)
  const version = availableUpdate.value
  if (!version || !silentUpdateAvailable.value || !optedIn() || attempt) return
  await download(version, false, optedIn)
}

async function download(version: string, manual: boolean, allowed: () => boolean) {
  const current = { version, manual, request: crypto.randomUUID() }
  attempt = current
  downloadProgress.value = { received: 0, total: null }
  updatePhase.value = 'downloading'
  try {
    await cancelling
    if (attempt !== current) return
    const progress = new Channel<Progress & { verifying: boolean }>((event) => {
      if (attempt !== current || !['downloading', 'verifying'].includes(updatePhase.value)) return
      downloadProgress.value = { received: event.received, total: event.total }
      if (event.verifying) updatePhase.value = 'verifying'
    })
    const verified = await invoke<Progress>('prepare_silent_update', { ...current, progress })
    if (attempt !== current) {
      await invoke('defer_update', { request: current.request })
      return
    }
    if (!allowed() || availableUpdate.value !== version) return deferUpdate()
    // The final channel callback can be queued behind the command response.
    if (verified) downloadProgress.value = { received: verified.received, total: verified.total }
    updatePhase.value = 'ready'
  } catch {
    if (attempt !== current) return
    attempt = undefined
    updatePhase.value = 'notice'
    recordDiagnostic('update', 'failed')
    if (manual) ElMessage.error(t('updateDownloadFailed'))
  }
}

export async function installWhenIdle(allowed: boolean, idle: boolean, canRestart = true) {
  if (updatePhase.value !== 'ready' || !attempt) return
  const { version, manual, request } = attempt
  if ((!manual && !allowed) || version !== availableUpdate.value) return deferUpdate()
  if (!canRestart || (!manual && !idle)) return
  updatePhase.value = 'installing'
  try {
    await invoke('install_silent_update', { version, request })
  } catch {
    // If validation or launching the installer fails, keep playing and
    // retain the trusted manual download link. Never retry in a loop.
    updatePhase.value = 'notice'
    recordDiagnostic('update', 'failed')
    if (manual) ElMessage.error(t('updateDownloadFailed'))
  } finally {
    attempt = undefined
  }
}
