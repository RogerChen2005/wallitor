<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Download } from '@lucide/vue'
import {
  availableUpdate,
  downloadProgress,
  updatePhase,
  silentUpdateAvailable,
  deferUpdate,
  startManualUpdate
} from '@/ts/updates'
import { completion, sizeLabel } from '@/ts/progress'
import { t } from '@/i18n'

const expanded = ref(false)
const deferred = computed(() => updatePhase.value === 'deferred')
const percent = computed(() => {
  if (
    updatePhase.value === 'ready' ||
    updatePhase.value === 'installing' ||
    updatePhase.value === 'verifying'
  )
    return 100
  const { received, total } = downloadProgress.value
  return completion(received, total)
})
const summary = computed(() => {
  const { received, total } = downloadProgress.value
  const fraction = total ? sizeLabel(received) + ' / ' + sizeLabel(total) : sizeLabel(received)
  return percent.value == null ? fraction : percent.value + '% · ' + fraction
})
const label = computed(() => {
  const key = deferred.value
    ? silentUpdateAvailable.value
      ? 'downloadNow'
      : 'downloadAtGitHub'
    : updatePhase.value === 'installing'
      ? 'updateInstalling'
      : updatePhase.value === 'ready'
        ? 'updateReady'
        : updatePhase.value === 'verifying'
          ? 'updateVerifying'
          : 'updateDownloading'
  return t(key, { version: availableUpdate.value ?? '' })
})
watch(updatePhase, (phase) => {
  if (phase === 'notice' || phase === 'deferred') expanded.value = false
})
function activate() {
  if (deferred.value) void startManualUpdate()
  else expanded.value = !expanded.value
}
</script>
<template>
  <div
    v-if="availableUpdate && updatePhase !== 'notice'"
    class="update-anchor"
    @mouseenter="expanded = true"
    @mouseleave="expanded = false"
    @focusin="expanded = true"
    @focusout="
      !($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) &&
      (expanded = false)
    "
    @keydown.esc.stop="expanded = false"
  >
    <button class="indicator" :aria-label="label" :aria-expanded="expanded" @click="activate">
      <Download v-if="deferred" :size="18" />
      <svg
        v-else
        viewBox="0 0 24 24"
        width="19"
        height="19"
        role="progressbar"
        :aria-label="label"
        :aria-valuenow="percent"
        :aria-valuetext="summary"
      >
        <circle cx="12" cy="12" r="9" stroke="#d3d5d8" />
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="#575b61"
          pathLength="100"
          stroke-dasharray="100"
          :stroke-dashoffset="100 - (percent ?? 25)"
          :class="{ spin: percent == null }"
        />
      </svg>
    </button>
    <div v-if="expanded" class="pop">
      <strong>{{ label }}</strong>
      <template v-if="!deferred">
        <div class="numbers">{{ summary }}</div>
        <button v-if="updatePhase !== 'installing'" @click="deferUpdate">
          {{ t('deferUpdate') }}
        </button>
      </template>
    </div>
  </div>
</template>
<style scoped>
.update-anchor {
  position: relative;
  display: grid;
  font-size: 13px;
  font-weight: 400;
}
.indicator {
  display: grid;
  place-items: center;
  color: var(--muted);
  width: 27px;
  height: 30px;
  border-radius: 8px;
}
.indicator:hover {
  background: var(--bg-hover-fill);
}
svg[role='progressbar'] {
  fill: none;
  stroke-width: 3.5;
  transform: rotate(-90deg);
}
circle {
  transition: stroke-dashoffset 0.15s linear;
}
.spin {
  transform-origin: center;
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.pop {
  position: absolute;
  top: 100%;
  left: -12px;
  z-index: 2500;
  width: max-content;
  max-width: 264px;
  box-shadow: 0 5px 18px rgb(0 0 0 / 15%);
  background: var(--panel);
  backdrop-filter: blur(16px);
  padding: 11px 14px;
  border: 1px solid var(--bd-color);
  border-radius: 10px;
}
.numbers {
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  margin-top: 4px;
}
.pop button {
  margin-top: 8px;
  color: var(--accent);
}
</style>
