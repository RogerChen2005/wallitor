<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { ArrowUpRight, Download, X } from '@lucide/vue'
import { t } from '@/i18n'
import { hasVisibleModal } from '@/ts/library'
import {
  availableUpdate,
  deferUpdate,
  installWhenIdle,
  openGitHub,
  startupUpdates,
  stopAutomaticUpdate,
  updatePhase
} from '@/ts/updates'

const props = defineProps<{ automatic: boolean; silent: boolean; idle: boolean }>()
let active = true
let timer: number | undefined
const activity = ['pointerdown', 'keydown', 'input', 'wheel'] as const
const allowed = () => active && props.automatic && props.silent
let lastInteraction = Date.now()
function resetIdle() {
  lastInteraction = Date.now()
}
function tryInstall() {
  const idle = Date.now() - lastInteraction >= 30000
  void installWhenIdle(allowed(), idle, props.idle && !hasVisibleModal())
}
watch(updatePhase, (phase) => {
  window.clearInterval(timer)
  if (phase === 'ready') {
    resetIdle()
    timer = window.setInterval(tryInstall, 2000)
    tryInstall()
  }
})
watch(allowed, (enabled) => {
  if (!enabled) stopAutomaticUpdate()
})
onMounted(() => {
  activity.forEach((event) => window.addEventListener(event, resetIdle, true))
  void startupUpdates(props.automatic, allowed)
})
onUnmounted(() => {
  active = false
  window.clearInterval(timer)
  activity.forEach((event) => window.removeEventListener(event, resetIdle, true))
  if (availableUpdate.value) deferUpdate()
})
</script>

<template>
  <aside v-if="availableUpdate && updatePhase === 'notice'" role="status">
    <Download :size="16" />
    <span>{{ t('updateAvailable', { version: availableUpdate }) }}</span>
    <button class="release" @click="openGitHub('releases')">
      {{ t('viewRelease') }}<ArrowUpRight :size="15" />
    </button>
    <button
      class="icon-button"
      :title="t('dismissUpdate')"
      :aria-label="t('dismissUpdate')"
      @click="deferUpdate"
    >
      <X />
    </button>
  </aside>
</template>

<style scoped>
aside,
.release {
  display: flex;
  align-items: center;
}
aside {
  margin: 0 clamp(16px, 3.5vw, 52px) 4px;
  padding: 2px 4px 2px 12px;
  gap: 8px;
  border-radius: 9px;
  background: var(--bg-hover-fill);
  font-size: 13px;
}
aside > .lucide,
.release {
  color: var(--accent);
}
.release {
  margin-left: auto;
  gap: 3px;
  font-weight: 600;
  padding: 6px 4px;
}
.release:hover {
  text-decoration: underline;
}
</style>
