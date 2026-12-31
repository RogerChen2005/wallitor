import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { Router } from 'vue-router'
import { ElMessage } from 'element-plus'
import { errorMessage } from '@/i18n'

export interface WorkshopLink {
  id: string
  version?: string | null
}

// The notification has no authority over the destination. Only consume a Rust-validated
// work ID and optional version. Navigation never starts a download or changes the mirror.
export function listenForWorkshopLinks(router: Pick<Router, 'isReady' | 'push'>) {
  let disposed = false
  let queue = Promise.resolve()
  function drain() {
    queue = queue
      .then(async () => {
        await router.isReady()
        if (disposed) return
        const target = await invoke<WorkshopLink | null>('take_workshop_link')
        if (!target || disposed) return
        await router.push({
          name: 'workshop',
          query: { id: target.id, version: target.version || undefined }
        })
      })
      .catch((error) => {
        if (!disposed) ElMessage.error(errorMessage(error))
      })
  }
  // Subscribe first so a second instance arriving during cold start cannot lose its link.
  const listener = listen('wallitor:workshop-link', drain, { target: 'main' })
  void listener.then(drain, (error) => {
    if (!disposed) ElMessage.error(errorMessage(error))
  })
  return () => {
    disposed = true
    void listener.then(
      (unlisten) => unlisten(),
      () => {}
    )
  }
}
