import { onUnmounted, shallowRef } from 'vue'

// Tauri handles native file drops on Windows. Reorder inside the webview with
// pointer capture so a drag never gets mistaken for a file import.
export function useQueueDrag(move: (index: number, direction: number) => void) {
  const drag = shallowRef<{ from: number; to: number; pointer: number }>()
  let frame = 0

  function cancel() {
    cancelAnimationFrame(frame)
    drag.value = undefined
  }

  function start(event: PointerEvent, index: number) {
    if (event.button !== 0 || !event.isPrimary) return
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    drag.value = { from: index, to: index, pointer: event.pointerId }
  }

  function track(event: PointerEvent) {
    if (drag.value?.pointer !== event.pointerId) return
    cancelAnimationFrame(frame)
    const handle = event.currentTarget as HTMLElement
    const list = handle.closest('ol')!
    const container = list.closest('.el-drawer__body')!
    const y = event.clientY
    function update() {
      const value = drag.value
      if (!value) return
      const bounds = container.getBoundingClientRect()
      const speed = y < bounds.top + 28 ? -8 : y > bounds.bottom - 28 ? 8 : 0
      const before = container.scrollTop
      if (speed) container.scrollTop += speed
      const rows = [...list.children]
      const target = rows.findIndex((row) => y < row.getBoundingClientRect().bottom)
      const to = target < 0 ? rows.length - 1 : target
      if (value.to !== to) drag.value = { ...value, to }
      if (before !== container.scrollTop) frame = requestAnimationFrame(update)
    }
    update()
  }

  function finish(event: PointerEvent) {
    if (drag.value?.pointer !== event.pointerId) return
    const { from, to } = drag.value
    cancel()
    if (from !== to) move(from, to - from)
  }
  onUnmounted(cancel)
  return { drag, start, track, finish, cancel }
}
