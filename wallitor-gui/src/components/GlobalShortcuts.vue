<script setup lang="ts">
import { t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { X } from '@lucide/vue'
import type { Settings } from '@/ts/types'
const props = defineProps<{ disabled: boolean }>()
const emit = defineEmits<{ save: [value: Partial<Settings>] }>()
const store = useWallpaperStore()
const actions = { open: 'showWallitor', pause: 'pauseAll', mute: 'muteAll', next: 'next' } as const
type Action = keyof typeof actions
function bind(action: Action, value = '') {
  const shortcuts = { ...store.settings.shortcuts }
  if (value) shortcuts[action] = value
  else delete shortcuts[action]
  emit('save', { shortcuts })
}
function capture(action: Action, e: KeyboardEvent) {
  if (props.disabled || e.key === 'Tab' || e.repeat) return
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Backspace' || e.key === 'Delete') return bind(action)
  if (
    !(e.ctrlKey || e.altKey) ||
    e.metaKey ||
    !/^(Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|Space|Arrow(Up|Down|Left|Right))$/.test(e.code)
  )
    return
  bind(
    action,
    [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.code]
      .filter(Boolean)
      .join('+')
  )
}
</script>
<template>
  <div class="keys">
    <p>{{ t('shortcutHint') }}</p>
    <p v-if="store.shortcutError" role="alert">{{ t('shortcutConflict') }}</p>
    <div v-for="(key, action) in actions" :key="action" class="row">
      <label :for="'shortcut-' + action">{{ t(key) }}</label>
      <input
        :id="'shortcut-' + action"
        readonly
        :disabled="disabled"
        :placeholder="t('off')"
        :value="store.settings.shortcuts?.[action]?.replace(/Key|Digit/g, '')"
        @keydown="capture(action, $event)"
      />
      <button
        class="icon-button"
        :aria-label="t('clearBinding', { name: t(key) })"
        :disabled="disabled || !store.settings.shortcuts?.[action]"
        @click="bind(action)"
      >
        <X />
      </button>
    </div>
  </div>
</template>
<style scoped>
.keys {
  width: 100%;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}
label {
  flex: 1;
}
input {
  border: 1px solid var(--bd-color);
  background: var(--surface);
  border-radius: 8px;
  min-height: 32px;
  text-align: center;
  font: inherit;
  color: inherit;
}
p {
  font-size: 13px;
  color: var(--muted);
}
[role='alert'] {
  color: var(--danger);
}
</style>
