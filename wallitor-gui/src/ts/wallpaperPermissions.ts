import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { whileBusy } from './operations'
import { wallpaperId } from './playback'
import type { Cell } from './types'

// The main window can only present known, translated choices. The Rust
// command independently checks the document, its declaration and its digest.
export const channels = {
  'system.theme': ['permissionsTheme', 'permissionsThemeHint'],
  'system.language': ['permissionsLanguage', 'permissionsLanguageHint'],
  'system.load': ['permissionsLoad', 'permissionsLoadHint'],
  'system.power': ['permissionsPower', 'permissionsPowerHint'],
  'audio.spectrum': ['permissionsAudio', 'permissionsAudioHint'],
  'desktop.icons': ['permissionsIcons', 'permissionsIconsHint']
} as const

export type Permission = keyof typeof channels
type Review = { requested: Permission[]; granted: Permission[]; digest: string }
type Subject = { id: string; entry: string }
type Failure = 'permissionsChanged' | 'permissionsFailed' | 'invalidApi'

function failureKey(error: unknown): Failure {
  if (error === 'wallitor:permissionsChanged') return 'permissionsChanged'
  if (error === 'wallitor:invalidApi') return 'invalidApi'
  return 'permissionsFailed'
}

// The drawer and the dock can replace each other during a write. If so,
// refresh the newly mounted view after the old write has settled.
const revision = ref(0)

export function useWallpaperPermissions(
  cell: () => Cell,
  confirm: (permission: Permission) => Promise<boolean>
) {
  const review = shallowRef<Review>()
  const error = ref<Failure>()
  const reading = ref(false)
  const saving = ref(false)
  let subject: Subject
  let generation = 0

  async function reload() {
    const token = ++generation
    const wallpaper = cell()
    review.value = undefined
    error.value = undefined
    saving.value = false
    reading.value = true
    try {
      subject = { id: wallpaperId(wallpaper.path), entry: wallpaper.config.info.entry_point }
      const response = await invoke<Review>('wallpaper_permissions', subject)
      if (token !== generation) return
      const { requested, granted, digest } = response
      if (
        !Array.isArray(requested) ||
        !Array.isArray(granted) ||
        requested.some((key) => !Object.hasOwn(channels, key)) ||
        granted.some((key) => !requested.includes(key)) ||
        (requested.length && (typeof digest !== 'string' || !digest))
      )
        throw new Error()
      review.value = { requested: [...new Set(requested)], granted: [...new Set(granted)], digest }
    } catch (reason) {
      if (token === generation) error.value = failureKey(reason)
    } finally {
      if (token === generation) reading.value = false
    }
  }

  async function change(key?: Permission, enabled = false) {
    const current = review.value
    if (!current || saving.value) return
    if (key && (!current.requested.includes(key) || current.granted.includes(key) === enabled))
      return
    if (!key && !current.granted.length) return
    const token = generation
    const granted = !key
      ? []
      : enabled
        ? [...current.granted, key]
        : current.granted.filter((k) => k !== key)
    saving.value = true
    let submitted = false
    try {
      if (enabled && (key === 'audio.spectrum' || key === 'desktop.icons')) {
        if (!(await confirm(key)) || token !== generation) return
      }
      const args = { ...subject, digest: current.digest, granted }
      submitted = true
      await whileBusy(() => invoke<void>('set_wallpaper_permissions', args))
      if (token === generation) review.value = { ...current, granted }
    } catch (reason) {
      if (token === generation) {
        review.value = undefined
        error.value = failureKey(reason)
      }
    } finally {
      if (token === generation) saving.value = false
      else if (submitted) revision.value++
    }
  }

  // Library refreshes replace the cell even when the path is unchanged.
  watch([cell, () => cell().config.info.entry_point, revision], reload, {
    immediate: true,
    flush: 'sync'
  })
  onScopeDispose(() => {
    generation++
  })
  return { review, error, reading, saving, change, reload }
}
