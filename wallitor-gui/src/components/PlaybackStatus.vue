<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { ChevronRight, MonitorCog, Pause, VolumeX } from '@lucide/vue'
import { t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import DisplayMap from './DisplayMap.vue'
import { useDisplayScreens } from './useDisplayScreens'

defineProps<{ disabled: boolean; docked?: boolean }>()
const router = useRouter()
const store = useWallpaperStore()
const screens = useDisplayScreens()
const selection = computed(() => screens.value.filter((screen) => screen.selected && screen.cell))
const paused = computed(() => selection.value.filter((screen) => screen.reasons.length))
const status = computed(() => {
  const first = selection.value[0]
  if (!first) return t('idle')
  const name = first.cell!.config.name
  if (paused.value.length && paused.value.length < selection.value.length) return t('partPaused')
  if (
    !store.activeFor('span') &&
    selection.value.some((screen) => screen.cell?.path !== first.cell?.path)
  )
    return paused.value.length ? t('paused') : t('multiPlaying')
  const prefix = store.activeFor('span') ? t('span') : ''
  return [prefix, paused.value.length ? t('paused') : t('playing'), name]
    .filter(Boolean)
    .join(' · ')
})
const hint = computed(() =>
  [
    t('screenStatus'),
    ...paused.value.flatMap((screen) =>
      screen.reasons.map((line) => screen.label + ' · ' + line.text)
    )
  ].join('\n')
)
</script>
<template>
  <section v-if="docked" class="docked">
    <div class="summary">
      <h2>{{ t('screenMap') }}</h2>
      <button :title="hint" :class="{ paused: paused.length }" @click="router.push('/displays')">
        {{ status }} <ChevronRight :size="14" />
      </button>
    </div>
    <DisplayMap v-if="screens.length" :screens="screens" :disabled="disabled" compact />
    <p v-else>{{ t('noDisplays') }}</p>
    <small v-if="paused.length" class="paused">{{ paused[0].reasons[0]?.text }}</small>
  </section>
  <button
    v-else
    class="status"
    :class="{ paused: paused.length }"
    :title="hint"
    :aria-label="t('screenStatus')"
    @click="router.push('/displays')"
  >
    <Pause v-if="paused.length" fill="currentColor" :size="14" />
    <MonitorCog v-else :size="18" />
    <span role="status">
      <span>{{ status }}</span>
      <small v-if="paused.length">{{ paused[0].reasons[0].text }}</small>
    </span>
    <VolumeX v-if="store.muted" :size="16" :aria-label="t('muteAll')" />
    <ChevronRight :size="14" />
  </button>
</template>

<style scoped>
.docked {
  flex-shrink: 0;
  padding: 14px 0;
  border-bottom: 1px solid var(--bd-color);
  overflow-wrap: anywhere;
}
.docked small {
  font-size: 13px;
}
.docked .summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.summary h2 {
  font-size: 15px;
  flex: none;
}
.summary button {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  font-size: 12px;
  color: var(--muted);
}
.summary svg {
  vertical-align: middle;
}

.status {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 112px;
  text-align: left;
  color: var(--muted);
  padding: 4px 8px;
  border-radius: 7px;
  font-size: 13px;
}
.status:hover,
.summary button:hover {
  background: var(--bg-hover-fill);
  color: var(--accent);
}
.status > span {
  min-width: 0;
}
.status > svg {
  flex-shrink: 0;
}
.status span span,
.status small {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.status small {
  font-size: 12px;
  color: var(--muted);
}
.paused {
  color: light-dark(#925008, #ffc073);
}
</style>
