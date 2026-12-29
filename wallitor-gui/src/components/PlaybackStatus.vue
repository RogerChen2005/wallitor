<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElDrawer, ElMessage } from 'element-plus'
import { ChevronRight, MonitorCog, Pause, Play, VolumeX, Volume2, X } from '@lucide/vue'
import { errorMessage, t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { layout, reasons } from '@/ts/status'
import { isGroup } from '@/store/displays'
import WallpaperCover from './WallpaperCover.vue'

defineProps<{ disabled: boolean; docked?: boolean }>()
const store = useWallpaperStore()
const visible = defineModel<boolean>('visible', { default: false })
const saving = ref(false)
async function toggle(control: 'pause' | 'mute') {
  if (saving.value) return
  saving.value = true
  try {
    await store.togglePlayback(control)
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    saving.value = false
  }
}
async function ignore(program: string) {
  if (saving.value) return
  saving.value = true
  try {
    await store.setPauseException(program, true)
    ElMessage.success(t('ignoredApp', { name: program }))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    saving.value = false
  }
}
const screens = computed(() => {
  const positions = layout(store.displays)
  const spanning = store.activeFor('span')
  return store.displays.map((display, index) => {
    const active = spanning || store.activeFor(display.id)
    const state = store.pauseFor(spanning ? 'span' : display.id)
    const cell = active && (store.wpList.find((item) => item.path === active.path) ?? active)
    return {
      ...display,
      cell,
      position: positions[index],
      number: index + 1,
      label: store.targets.find((target) => target.id === display.id)?.label,
      selected: isGroup(store.targetId) || store.targetId === display.id,
      reasons: state ? reasons(state, display.id) : []
    }
  })
})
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

function choose(id: string) {
  store.selectTarget(id)
  visible.value = false
}
</script>

<template>
  <section v-if="docked" class="docked">
    <div class="summary">
      <h2>{{ t('screenMap') }}</h2>
      <button :title="hint" :class="{ paused: paused.length }" @click="visible = true">
        {{ status }} <ChevronRight :size="14" />
      </button>
    </div>
    <div v-if="screens.length" class="desktop">
      <button
        v-for="screen in screens"
        :key="screen.id"
        class="monitor"
        :class="{ selected: screen.selected }"
        :style="screen.position"
        :disabled="disabled"
        :title="screen.label"
        :aria-label="screen.label"
        @click="choose(screen.id)"
      >
        <WallpaperCover v-if="screen.cell" :cell="screen.cell" />
        <b>{{ screen.number }}</b>
      </button>
    </div>
    <p v-else>{{ t('noDisplays') }}</p>
    <small v-if="paused.length" class="paused">{{ paused[0].reasons[0]?.text }}</small>
  </section>
  <button
    v-else
    class="status"
    :class="{ paused: paused.length }"
    :title="hint"
    :aria-label="t('screenStatus')"
    @click="visible = true"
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
  <ElDrawer
    v-model="visible"
    class="wallitor-drawer"
    size="min(490px,100%)"
    :show-close="false"
    destroy-on-close
  >
    <template #header="{ close, titleId, titleClass }">
      <h2 :id="titleId" :class="titleClass">{{ t('screenStatus') }}</h2>
      <button class="icon-button" :aria-label="t('closeStatus')" @click="close">
        <X :size="18" />
      </button>
    </template>
    <div v-if="store.hasPlayers || store.paused || store.muted" class="groups controls">
      <button
        v-if="store.hasPlayers || store.paused"
        :disabled="disabled || saving"
        :class="{ current: store.paused }"
        @click="toggle('pause')"
      >
        <Play v-if="store.paused" /><Pause v-else />
        {{ t(store.paused ? 'resumeAll' : 'pauseAll') }}
      </button>
      <button
        v-if="store.hasVideo || store.muted"
        :disabled="disabled || saving"
        :class="{ current: store.muted }"
        @click="toggle('mute')"
      >
        <Volume2 v-if="store.muted" /><VolumeX v-else />
        {{ t(store.muted ? 'unmuteAll' : 'muteAll') }}
      </button>
    </div>
    <p class="hint">{{ t('layoutHint') }}</p>
    <div v-if="screens.length" class="desktop">
      <button
        v-for="screen in screens"
        :key="screen.id"
        class="monitor"
        :class="{ selected: screen.selected }"
        :style="screen.position"
        :disabled="disabled"
        :title="screen.label"
        :aria-label="screen.label"
        @click="choose(screen.id)"
      >
        <WallpaperCover v-if="screen.cell" :cell="screen.cell" />
        <b>{{ screen.number }}</b>
      </button>
    </div>
    <p v-else>{{ t('noDisplays') }}</p>
    <section v-for="screen in screens" :key="screen.id">
      <button class="row" :disabled="disabled" @click="choose(screen.id)">
        <strong>{{ screen.label }}</strong>
        <small>{{ screen.width }} × {{ screen.height }}</small>
      </button>
      <div v-if="screen.cell" class="name" :class="{ paused: screen.reasons.length }">
        <Pause v-if="screen.reasons.length" :size="14" fill="currentColor" /><Play
          v-else
          :size="14"
          fill="currentColor"
        />
        {{ screen.reasons.length ? t('paused') : t('playing') }} · {{ screen.cell.config.name }}
        <span v-if="store.activeFor('span')"> · {{ t('span') }}</span>
      </div>
      <small v-else>{{ t('idle') }}</small>
      <div v-for="(reason, index) in screen.reasons" :key="index" class="reason">
        <span>{{ reason.text }}</span>
        <button
          v-if="store.supportsExceptions && reason.program && /\.exe$/i.test(reason.program)"
          :title="t('ignoreName', { name: reason.program })"
          :aria-label="t('ignoreName', { name: reason.program })"
          :disabled="disabled || saving || !store.settingsReady"
          @click="ignore(reason.program)"
        >
          {{ t('ignoreApp') }}
        </button>
      </div>
    </section>
    <div class="groups">
      <button
        v-for="target in store.targets.filter((target) => isGroup(target.id))"
        :key="target.id"
        :class="{ current: store.targetId === target.id }"
        :disabled="disabled"
        @click="choose(target.id)"
      >
        {{ target.label }}
      </button>
    </div>
  </ElDrawer>
</template>

<style scoped>
.docked {
  flex-shrink: 0;
  padding: 14px 0;
  border: 0;
  border-bottom: 1px solid var(--bd-color);
}
.docked .desktop {
  max-width: 220px;
  margin: 10px auto 0;
}
.docked .monitor b {
  width: 22px;
  height: 22px;
  font-size: 14px;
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

.status,
.name,
.row,
.groups {
  display: flex;
  align-items: center;
  gap: 8px;
}
.status {
  flex: 1;
  min-width: 112px;
  text-align: left;
  color: var(--muted);
  padding: 4px 8px;
  border-radius: 7px;
  font-size: 13px;
}
.status:hover,
.row:hover,
.groups button:hover,
.groups .current {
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
.desktop {
  position: relative;
  aspect-ratio: 2;
  margin: 14px 0;
}
.monitor {
  position: absolute;
  box-sizing: border-box;
  border: 3px solid transparent;
  overflow: hidden;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--bg-hover-fill);
  background-clip: padding-box;
}
.monitor img {
  position: absolute;
  inset: 0;
}
.monitor.selected,
.monitor:hover {
  box-shadow: inset 0 0 0 2px var(--accent);
}
.monitor.selected::after,
.monitor:hover::after {
  content: '';
  position: absolute;
  inset: 0;
  border: 3px solid var(--accent);
  border-radius: 10px;
}
.monitor b {
  z-index: 1;
  display: grid;
  place-items: center;
  border-radius: 8px;
  background: rgb(5 16 33 / 67%);
  color: white;
  width: 34px;
  height: 34px;
  font-size: 20px;
}
section {
  border-top: 1px solid var(--bd-color);
  padding: 14px 0;
  overflow-wrap: anywhere;
}
.row {
  justify-content: space-between;
  width: 100%;
  padding: 4px 0;
  margin-bottom: 4px;
}
small,
.hint,
.reason {
  color: var(--muted);
  font-size: 13px;
}
.reason {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin: 5px 0 0 22px;
  user-select: text;
}
.reason button {
  flex: none;
  padding: 4px 7px;
  color: var(--accent);
  border-radius: 6px;
}
.reason button:hover {
  background: var(--bg-hover-fill);
}
.groups button {
  flex: 1;
  padding: 9px;
  border: 1px solid var(--bd-color);
  border-radius: 8px;
}
.controls {
  margin-bottom: 12px;
}
.controls button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13px;
}
</style>
