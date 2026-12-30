import { computed } from 'vue'
import { useWallpaperStore } from '@/store'
import { isGroup } from '@/store/displays'
import { layout, reasons } from '@/ts/status'

export function useDisplayScreens() {
  const store = useWallpaperStore()
  return computed(() => {
    const positions = layout(store.displays)
    const spanning = store.activeFor('span')
    return store.displays.map((display, index) => {
      const active = spanning || store.activeFor(display.id)
      const state = store.pauseFor(spanning ? 'span' : display.id)
      const cell = active && (store.wpList.find((item) => item.path === active.path) ?? active)
      return {
        ...display,
        cell,
        host: store.hostFor(spanning ? 'span' : display.id),
        position: positions[index],
        number: index + 1,
        label: store.targets.find((target) => target.id === display.id)?.label,
        selected: isGroup(store.targetId) || store.targetId === display.id,
        reasons: state ? reasons(state, display.id) : []
      }
    })
  })
}

export type DisplayScreen = ReturnType<typeof useDisplayScreens>['value'][number]
