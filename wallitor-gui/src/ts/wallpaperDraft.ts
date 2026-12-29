import { computed, reactive, ref, watch, type Ref } from 'vue'
import type { Cell } from './types'
import { editableStyle } from './properties'
import { normalizePersonalization } from './personalization'

export function wallpaperSource(cell: Cell) {
  return JSON.stringify([cell.path, cell.config.info.entry_point])
}

// The inspector and drawer can replace each other during an edit. Keep a
// single draft in the library, scoped to the actual source, not its view.
export function useWallpaperDraft(inspected: Readonly<Ref<Cell | undefined>>) {
  const source = computed(() => inspected.value && wallpaperSource(inspected.value))
  const saved = computed(() => {
    const cell = inspected.value
    return cell && JSON.stringify(editableStyle(cell.config))
  })
  const defaultMute = computed(() => inspected.value?.config.option.mute ?? true)
  const style = ref(normalizePersonalization())
  const mute = ref(true)
  function reset() {
    style.value = inspected.value
      ? editableStyle(inspected.value.config)
      : normalizePersonalization()
    mute.value = defaultMute.value
  }
  watch(source, reset, { immediate: true })
  watch(saved, () => {
    if (inspected.value) style.value = editableStyle(inspected.value.config)
  })
  watch(defaultMute, (value) => {
    mute.value = value
  })
  const dirty = computed(() => !!inspected.value && JSON.stringify(style.value) !== saved.value)
  return reactive({ style, mute, dirty, reset })
}

export type WallpaperDraft = ReturnType<typeof useWallpaperDraft>
