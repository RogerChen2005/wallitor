import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useWallpaperStore } from '@/store'
import { wallpaperId } from './playback'
import { hasVisibleModal } from './library'
import { uncommittedStyle, whileBusy } from './operations'

type Request = { requestId: number } & (
  | { action: 'displays' }
  | { action: 'apply'; id: string; display: string | null }
  | { action: 'import' }
  | { action: 'update'; id: string }
  | { action: 'export'; id: string }
)

type Store = ReturnType<typeof useWallpaperStore>

async function waitForStartup(store: Store, updating = false) {
  const deadline = Date.now() + 15000
  while (
    (!updating && !store.displays.length) ||
    !store.settingsReady ||
    store.applying ||
    store.loading
  ) {
    if (!updating && !store.displays.length && store.displayError)
      throw new Error(store.displayError)
    // Existing or restoring players must be checked under the store lock.
    // An in-progress switch fails immediately instead of silently waiting it out.
    if (updating && store.applying) return
    if (Date.now() >= deadline) throw new Error(store.displayError || 'Wallitor is not ready')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

async function runLibraryCommand(store: Store, request: Request) {
  const saved = await invoke<{ id: string; path?: string }>('agent_execute', {
    requestId: request.requestId
  })
  if (request.action === 'export') return saved
  // Never report a failed import merely because the UI could not refresh.
  try {
    const refreshed = await store.loadWallpapers()
    if (refreshed !== false && store.wpList.some((item) => wallpaperId(item.path) === saved.id))
      return saved
  } catch {
    // The file is already committed under saved.id.
  }
  return { ...saved, warning: store.loadError || 'Refresh the library to see this entry' }
}

function requireIdleEditor() {
  if (uncommittedStyle.value || hasVisibleModal())
    throw new Error('Finish editing in Wallitor first')
}

export async function executeAgentRequest(store: Store, request: Request) {
  if (request.action === 'update') await waitForStartup(store, true)
  if (request.action === 'update' || request.action === 'apply') requireIdleEditor()
  if (request.action === 'update') {
    return store.guardedWallpaperUpdate(request.id, () => runLibraryCommand(store, request))
  }
  if (request.action === 'import' || request.action === 'export')
    return runLibraryCommand(store, request)

  if (request.action === 'apply' && (await store.loadWallpapers()) === false)
    throw new Error(store.loadError || 'Library scan did not complete')
  // The cold-start poll can still own the display lock when the first CLI
  // request arrives. Wait for a fresh scan instead of returning cached IDs.
  const deadline = Date.now() + 15000
  while ((await store.refreshDisplays()) === false) {
    if (Date.now() >= deadline) throw new Error('Display refresh in progress. Try again.')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  await waitForStartup(store)
  if (request.action === 'displays') {
    return { displays: store.displays, targets: store.targets, selected: store.targetId }
  }
  // Editing may have started while the library or display scan was pending.
  requireIdleEditor()
  const target = request.display ?? store.targetId
  const cell = store.wpList.find((item) => wallpaperId(item.path) === request.id)
  if (!cell) throw new Error('Unknown wallpaper ID')
  if (!store.targets.some((item) => item.id === target)) throw new Error('Unknown display ID')
  const previous = store.targetId
  store.selectTarget(target)
  if (store.targetId !== target) throw new Error('Display unavailable')
  try {
    await store.applyWallpaper(cell)
    return { id: request.id, display: target }
  } catch (err) {
    if (store.targetId === target) store.selectTarget(previous)
    throw err
  }
}

export function startAgent() {
  const store = useWallpaperStore()
  async function drain() {
    const request = await invoke<Request | null>('agent_next')
    if (!request) return
    await whileBusy(async () => {
      const result = await executeAgentRequest(store, request).catch((error) => ({
        error: error instanceof Error ? error.message : String(error)
      }))
      await invoke('agent_reply', { requestId: request.requestId, result })
    })
  }

  const listener = listen('wallitor-agent-request', drain, { target: 'main' })
  void listener.then(drain)
  return () => void listener.then((unlisten) => unlisten())
}
