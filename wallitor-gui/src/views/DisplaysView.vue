<script setup lang="ts">
import { useRouter } from 'vue-router'
import { onMounted } from 'vue'
import { ElButton, ElMessage } from 'element-plus'
import { Images, MonitorOff, Pause, Play, RefreshCw, Volume2, VolumeX } from '@lucide/vue'
import DisplayMap from '@/components/DisplayMap.vue'
import DisplayPicker from '@/components/DisplayPicker.vue'
import WallpaperCover from '@/components/WallpaperCover.vue'
import { useDisplayScreens } from '@/components/useDisplayScreens'
import { errorMessage, t } from '@/i18n'
import { usePageRefresh } from './usePageRefresh'
import { useWallpaperStore } from '@/store'

const router = useRouter()
const store = useWallpaperStore()
const screens = useDisplayScreens()
const { busy: disabled, refreshing, refresh: refreshDisplays } = usePageRefresh('displays')
onMounted(() => void store.inspectHosts())
async function refresh() {
  await refreshDisplays()
  await store.inspectHosts()
}

async function toggle(control: 'pause' | 'mute') {
  try {
    await store.togglePlayback(control)
  } catch (error) {
    ElMessage.error(errorMessage(error))
  }
}

async function ignore(program: string) {
  try {
    await store.setPauseException(program, true)
    ElMessage.success(t('ignoredApp', { name: program }))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  }
}
</script>

<template>
  <main class="page displays">
    <div class="container">
      <header>
        <h1>{{ t('screenStatus') }}</h1>
        <div class="controls" role="group" :aria-label="t('controls')">
          <ElButton
            v-if="store.hasPlayers || store.paused"
            :disabled="disabled"
            @click="toggle('pause')"
          >
            <Play v-if="store.paused" /><Pause v-else />
            {{ t(store.paused ? 'resumeAll' : 'pauseAll') }}
          </ElButton>
          <ElButton
            v-if="store.hasVideo || store.muted"
            :disabled="disabled"
            @click="toggle('mute')"
          >
            <Volume2 v-if="store.muted" /><VolumeX v-else />
            {{ t(store.muted ? 'unmuteAll' : 'muteAll') }}
          </ElButton>
          <ElButton :loading="refreshing" :disabled="disabled" :icon="RefreshCw" @click="refresh">
            {{ t(store.displayError ? 'detect' : 'refresh') }}
          </ElButton>
        </div>
      </header>
      <p v-if="store.displayError && screens.length" role="alert">{{ store.displayError }}</p>
      <div class="layout">
        <section class="overview" :aria-label="t('screenMap')">
          <div class="canvas">
            <DisplayMap v-if="screens.length" :screens="screens" :disabled="disabled" />
            <div v-else class="empty" role="status">
              <MonitorOff :size="36" />
              <p>{{ store.displayError || t('noDisplays') }}</p>
            </div>
          </div>
          <footer>
            <p v-if="screens.length">{{ t('layoutHint') }}</p>
            <DisplayPicker :disabled="disabled" />
            <ElButton type="primary" @click="router.push('/')">
              <Images />{{ t('back') }}
            </ElButton>
          </footer>
        </section>
        <section v-if="screens.length" class="assignments" :aria-label="t('activeWallpaper')">
          <article
            v-for="screen in screens"
            :key="screen.id"
            :class="{ selected: screen.selected }"
          >
            <button
              class="row"
              :aria-pressed="screen.selected"
              :disabled="disabled"
              @click="store.selectTarget(screen.id)"
            >
              <span class="cover">
                <WallpaperCover v-if="screen.cell" :cell="screen.cell" />
                <b v-else aria-hidden="true">{{ screen.number }}</b>
              </span>
              <span class="info">
                <strong>{{ screen.label }}</strong>
                <small>{{ screen.width }} × {{ screen.height }}</small>
                <span
                  v-if="screen.cell"
                  class="status"
                  :class="{ paused: screen.reasons.length }"
                  :title="screen.cell.config.name"
                >
                  <Pause v-if="screen.reasons.length" :size="13" fill="currentColor" />
                  <Play v-else :size="13" fill="currentColor" />
                  <span>
                    {{ t(screen.reasons.length ? 'paused' : 'playing') }} ·
                    {{ screen.cell.config.name }}
                    <template v-if="store.activeFor('span')"> · {{ t('span') }}</template>
                  </span>
                </span>
                <small v-else>{{ t('idle') }}</small>
                <small v-if="screen.cell && screen.host">
                  {{ t('desktopHost') }} ·
                  {{
                    screen.host.backend === 'workerw'
                      ? 'WorkerW'
                      : screen.host.backend === 'progman'
                        ? 'Progman'
                        : t('hostUnknown')
                  }}
                </small>
              </span>
            </button>
            <div
              v-if="
                screen.cell &&
                screen.host &&
                (!screen.host.attached || screen.host.possibleOcclusion)
              "
              class="reason"
              role="status"
            >
              <span>{{ t(screen.host.attached ? 'hostOccluded' : 'hostLost') }}</span>
              <ElButton size="small" :disabled="disabled" @click="store.displayChanged()">{{
                t('refit')
              }}</ElButton>
            </div>
            <div v-for="(reason, index) in screen.reasons" :key="index" class="reason">
              <span>{{ reason.text }}</span>
              <ElButton
                v-if="store.supportsExceptions && reason.program && /\.exe$/i.test(reason.program)"
                size="small"
                :title="t('ignoreName', { name: reason.program })"
                :aria-label="t('ignoreName', { name: reason.program })"
                :disabled="disabled || !store.settingsReady"
                @click="ignore(reason.program)"
              >
                {{ t('ignoreApp') }}
              </ElButton>
            </div>
          </article>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
.displays {
  overflow: auto;
  padding-bottom: 22px;
}
.container {
  max-width: 1360px;
  margin-inline: auto;
}
header,
.controls,
footer,
.row,
.reason,
.status {
  display: flex;
  align-items: center;
  gap: 10px;
}
header,
footer {
  flex-wrap: wrap;
  justify-content: space-between;
}
header {
  min-height: 44px;
  margin-bottom: 16px;
}
h1 {
  font-size: clamp(23px, 2.1vw, 30px);
}
.controls {
  flex-wrap: wrap;
  margin-left: auto;
}
.controls .el-button {
  margin: 0;
  padding-inline: 11px;
}
[role='alert'] {
  color: var(--danger);
  margin-bottom: 14px;
}
.layout,
.assignments {
  display: grid;
  align-items: start;
  gap: 16px;
}
.overview,
article {
  background: var(--surface);
  border: 1px solid var(--bd-color);
  border-radius: 16px;
  box-shadow: var(--shadow-edge-glow);
  min-width: 0;
}
.overview {
  overflow: hidden;
}
.canvas {
  padding: clamp(16px, 2vw, 28px);
  background: radial-gradient(var(--bd-color) 1px, transparent 1px) center / 16px 16px;
}
.empty {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 10vh 10px;
  text-align: center;
  color: var(--muted);
  overflow-wrap: anywhere;
}
footer {
  padding: 16px 20px;
  background: var(--panel);
  border-top: 1px solid var(--bd-color);
}
footer p,
small,
.reason {
  font-size: 13px;
  color: var(--muted);
}
footer p {
  width: 100%;
}
.assignments {
  grid-template-columns: repeat(auto-fit, minmax(min(315px, 100%), 1fr));
}
article {
  overflow-wrap: anywhere;
  padding: 6px;
}
article.selected {
  border-color: var(--accent);
  background: var(--panel);
}
.row {
  width: 100%;
  gap: 14px;
  padding: 9px;
  text-align: left;
  border-radius: 11px;
}
.row:enabled:hover {
  background: var(--bg-hover-fill);
}
.cover {
  flex: none;
  position: relative;
  display: grid;
  place-items: center;
  overflow: hidden;
  width: clamp(86px, 8vw, 120px);
  aspect-ratio: 16 / 10;
  background: var(--accent-fill);
  border-radius: 9px;
  color: var(--accent);
}
.cover b {
  font-size: 21px;
}
.cover img {
  position: absolute;
  inset: 0;
}
.info {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 3px;
}
.info strong {
  font-size: 15px;
}
.status {
  font-size: 13px;
  gap: 6px;
  color: var(--accent);
}
.status span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.paused {
  color: light-dark(#925008, #ffc073);
}
.reason {
  margin: 0 9px;
  justify-content: space-between;
  border-top: 1px solid var(--bd-color);
  padding: 10px 0 4px;
  user-select: text;
}
@media (min-width: 1060px) {
  .layout:has(.assignments) {
    grid-template-columns: minmax(0, 1.55fr) minmax(350px, 1fr);
    gap: clamp(18px, 2vw, 28px);
  }
  .assignments {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
