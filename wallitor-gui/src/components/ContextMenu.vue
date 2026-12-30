<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue'
import type { LucideIcon } from '@lucide/vue'
const props = defineProps<{
  x: number
  y: number
  label: string
  items: Array<{
    label: string
    icon?: LucideIcon
    disabled?: boolean
    shortcut?: string
    danger?: boolean
    separator?: boolean
    run: () => void
  }>
}>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLDialogElement>()
function choices() {
  return Array.from(panel.value!.querySelectorAll<HTMLButtonElement>('button:enabled'))
}
function place() {
  const menu = panel.value
  if (!menu) return
  menu.style.left = Math.max(6, Math.min(props.x, innerWidth - menu.offsetWidth - 6)) + 'px'
  menu.style.top = Math.max(6, Math.min(props.y, innerHeight - menu.offsetHeight - 6)) + 'px'
}
function close() {
  if (!panel.value?.open) return
  panel.value.close()
  emit('close')
}
function choose(run: () => void) {
  close()
  run()
}
function onKey(e: KeyboardEvent) {
  if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat) {
    const matching = props.items.find((item) => item.shortcut === e.key && !item.disabled)
    if (matching) {
      e.preventDefault()
      choose(matching.run)
      return
    }
  }
  if (e.key === 'Tab') {
    close()
    return
  }
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
  if (!keys.includes(e.key)) return
  e.preventDefault()
  const options = choices()
  const at = options.indexOf(document.activeElement as HTMLButtonElement)
  const next =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? options.length - 1
        : at + (e.key === 'ArrowDown' ? 1 : -1)
  options[(next + options.length) % options.length]?.focus()
}
watch(
  () => [props.x, props.y, props.items],
  () => nextTick(place)
)
onMounted(() => {
  panel.value!.showModal()
  place()
  choices()[0]?.focus()
  window.addEventListener('resize', close)
  window.addEventListener('blur', close)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', close)
  window.removeEventListener('blur', close)
  panel.value?.close()
})
</script>
<template>
  <dialog
    ref="panel"
    :aria-label="label"
    @cancel.prevent="close"
    @click.self="close"
    @contextmenu.prevent="close"
    @keydown="onKey"
  >
    <div role="menu" :aria-label="label">
      <button
        v-for="item in items"
        :key="item.label"
        role="menuitem"
        :disabled="item.disabled"
        :aria-keyshortcuts="item.shortcut"
        :class="{ danger: item.danger, split: item.separator }"
        @click="choose(item.run)"
      >
        <component :is="item.icon" v-if="item.icon" :size="16" />{{ item.label }}
        <kbd v-if="item.shortcut" aria-hidden="true">{{ item.shortcut }}</kbd>
      </button>
    </div>
  </dialog>
</template>
<style scoped>
dialog {
  margin: 0;
  padding: 0;
  max-width: min(360px, calc(100vw - 14px));
  max-height: calc(100vh - 14px);
  overflow: auto;
  color: var(--text-color);
  background: var(--panel);
  border: 1px solid var(--bd-color);
  border-radius: 12px;
  box-shadow: 0 8px 28px rgb(0 0 0 / 16%);
  backdrop-filter: blur(16px);
}
dialog::backdrop {
  background: none;
}
[role='menu'] {
  display: grid;
  gap: 2px;
  padding: 5px;
  min-width: 175px;
}
button {
  display: flex;
  align-items: center;
  gap: 11px;
  border-radius: 7px;
  text-align: left;
  padding: 8px 12px;
  overflow-wrap: anywhere;
}
kbd {
  margin-left: auto;
  padding-left: 10px;
  color: var(--muted);
  font: inherit;
  font-size: 12px;
}
button:is(:hover, :focus-visible):enabled {
  background: var(--bg-hover-fill);
}
button:disabled {
  opacity: 0.52;
}
.split {
  border-top: 1px solid var(--bd-color);
}
.danger {
  color: var(--danger);
}
</style>
