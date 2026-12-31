<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from 'vue'
import { ChevronDown } from '@lucide/vue'

defineProps<{ label: string }>()
const menu = useTemplateRef<HTMLDetailsElement>('menu')
const trigger = useTemplateRef<HTMLElement>('trigger')

function close() {
  if (menu.value?.open) {
    menu.value.open = false
    trigger.value?.focus()
  }
}

function dismiss(event: Event) {
  if (menu.value?.open && !event.composedPath().includes(menu.value)) menu.value.open = false
}

function navigate(event: KeyboardEvent) {
  const root = menu.value
  if (!root || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  if (!root.open && (event.key === 'Home' || event.key === 'End')) return
  const items = [...root.querySelectorAll<HTMLElement>('a[href], button:enabled')]
  if (!items.length) return
  event.preventDefault()
  root.open = true
  const current = items.indexOf(document.activeElement as HTMLElement)
  const last = items.length - 1
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
    : event.key === 'ArrowUp' ? (current <= 0 ? last : current - 1)
    : (current + 1) % items.length
  items[next].focus()
}

onMounted(() => {
  document.addEventListener('pointerdown', dismiss, true)
  document.addEventListener('focusin', dismiss)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', dismiss, true)
  document.removeEventListener('focusin', dismiss)
})
</script>

<template>
  <details ref="menu" class="header-menu" name="workshop-actions" @keydown="navigate" @keydown.esc="close">
    <summary ref="trigger" :aria-label="label" :title="label">
      <slot name="trigger" />
      <ChevronDown class="caret" :size="14" aria-hidden="true" />
    </summary>
    <div class="menu-panel" role="group" :aria-label="label">
      <slot :close="close" />
    </div>
  </details>
</template>

<style scoped>
.header-menu {position:relative;flex:none}
summary {
  display:flex;align-items:center;justify-content:center;gap:5px;
  min-height:38px;padding:4px 7px;cursor:pointer;
  color:var(--text);border-radius:10px;list-style:none;
}
summary::-webkit-details-marker {display:none}
summary:hover, details[open] summary {background:var(--soft);color:var(--blue)}
.caret {color:var(--muted);transition:transform .16s}
details[open] .caret {transform:rotate(180deg)}
.menu-panel {
  position:absolute;z-index:10;inset-block-start:calc(100% + 9px);inset-inline-end:0;
  padding:6px;min-width:150px;
  font-size:.9rem;color:var(--text);font-weight:600;
  border:1px solid var(--line);border-radius:14px;
  background:var(--paper);box-shadow:0 12px 32px #0714281c,0 2px 8px #0714280d;
}
.menu-panel :deep(:is(a,button)) {
  display:flex;align-items:center;gap:10px;width:100%;
  padding:9px 11px;border-radius:9px;white-space:nowrap;
}
.menu-panel :deep(:is(a:hover,button:enabled:hover,a:focus-visible,button:focus-visible)) {
  background:var(--soft);color:var(--blue);
}
.menu-panel :deep([aria-current]) {background:var(--tint);color:var(--blue)}
@media(max-width:560px){
  summary {gap:3px;padding:4px}
}
@media(prefers-reduced-motion:no-preference){
  details[open] .menu-panel {animation:menu-in .16s ease-out}
  @keyframes menu-in {from {opacity:0;transform:translateY(-4px)}}
}
</style>
