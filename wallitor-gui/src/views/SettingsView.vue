<script setup lang="ts">
import { t, errorMessage } from '@/i18n'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElButton, ElMessage, ElOption, ElSelect, ElSwitch } from 'element-plus'
import { invoke } from '@tauri-apps/api/core'
import { diagnosticReport } from '@/ts/diagnostics'
import {
  checkForUpdates,
  checkingUpdates,
  openGitHub,
  silentUpdateAvailable,
  availableUpdate,
  updatePhase,
  startManualUpdate
} from '@/ts/updates'
import FontPicker from '@/components/FontPicker.vue'
import Shortcuts from '@/components/GlobalShortcuts.vue'
import { useWallpaperStore } from '@/store'
import PauseExceptions from '@/components/PauseExceptions.vue'
import { ArrowLeft, ArrowUpRight, ChevronDown } from '@lucide/vue'
import LibraryLayoutPicker from '@/components/LibraryLayoutPicker.vue'
import type { Settings } from '@/ts/types'

const router = useRouter()
const store = useWallpaperStore()
const saving = ref(false)
const exporting = ref(false)
async function exportReport() {
  if (exporting.value) return
  exporting.value = true
  try {
    if (await invoke<boolean>('export_diagnostics', { report: diagnosticReport(store) }))
      ElMessage.success(t('exportSuccess'))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    exporting.value = false
  }
}
const disabled = computed(() => saving.value || store.updating || !store.settingsReady)
const powerFailed = ref(false)
let powerTimer: number | undefined
const powerStatus = computed(() => {
  const { onBattery, percent } = store.power
  if (powerFailed.value) return t('powerError')
  if (onBattery === null) return t('powerUnknown')
  const source = onBattery ? t('onBattery') : t('pluggedIn')
  return percent === null ? source : t('powerLevel', { source, percent })
})

async function refreshPower() {
  try {
    await store.refreshPower()
    powerFailed.value = false
  } catch {
    powerFailed.value = true
  }
}

onMounted(() => {
  void refreshPower()
  powerTimer = window.setInterval(refreshPower, 10_000)
})
onUnmounted(() => window.clearInterval(powerTimer))

async function save(change: Partial<Settings>) {
  if (saving.value) return
  saving.value = true
  try {
    await store.saveSettings({ ...store.settings, ...change })
    ElMessage.success(t('settingsSaved'))
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <main class="page settings">
    <div class="container">
      <header>
        <button
          class="icon-button"
          :title="t('back')"
          :aria-label="t('back')"
          @click="router.push('/')"
        >
          <ArrowLeft :size="20" />
        </button>
        <h1>{{ t('settings') }}</h1>
      </header>
      <h2>{{ t('general') }}</h2>
      <div class="group">
        <section>
          <h3>{{ t('language') }}</h3>
          <ElSelect
            :aria-label="t('language')"
            class="title-style"
            :suffix-icon="ChevronDown"
            :model-value="store.settings.language"
            :disabled="disabled"
            @change="save({ language: $event })"
          >
            <ElOption label="简体中文" value="zh-CN" />
            <ElOption label="English" value="en" />
          </ElSelect>
        </section>
        <section>
          <div>
            <h3>{{ t('startup') }}</h3>
            <p>{{ t('startupHint') }}</p>
          </div>
          <ElSwitch
            :aria-label="t('startup')"
            :model-value="store.settings.auto_start"
            :disabled="disabled"
            @change="save({ auto_start: Boolean($event) })"
          />
        </section>
        <section>
          <div>
            <h3>{{ t('resumeLayout') }}</h3>
            <p>{{ t('resumeHint') }}</p>
          </div>
          <ElSwitch
            :aria-label="t('resumeLayout')"
            :model-value="store.settings.restore_wallpapers"
            :disabled="disabled"
            @change="save({ restore_wallpapers: Boolean($event) })"
          />
        </section>
      </div>
      <h2>{{ t('globalKeys') }}</h2>
      <div class="group">
        <section><Shortcuts :disabled="disabled" @save="save" /></section>
      </div>
      <h2>{{ t('performance') }}</h2>
      <div class="group">
        <section>
          <div>
            <h3>{{ t('fullscreen') }}</h3>
            <p>{{ t('fullscreenHint') }}</p>
          </div>
          <ElSwitch
            :aria-label="t('fullscreen')"
            :model-value="store.settings.pause_fullscreen"
            :disabled="disabled"
            @change="save({ pause_fullscreen: Boolean($event) })"
          />
        </section>
        <section>
          <div>
            <h3>{{ t('maximized') }}</h3>
            <p>{{ t('maximizedHint') }}</p>
          </div>
          <ElSwitch
            :aria-label="t('maximized')"
            :model-value="store.settings.auto_pause"
            :disabled="disabled"
            @change="save({ auto_pause: Boolean($event) })"
          />
        </section>
        <section>
          <PauseExceptions v-model:saving="saving" :disabled="disabled" />
        </section>
        <section>
          <div>
            <h3>{{ t('battery') }}</h3>
            <p role="status">{{ powerStatus }}</p>
          </div>
          <ElSwitch
            :aria-label="t('battery')"
            :model-value="store.settings.pause_battery"
            :disabled="disabled"
            @change="save({ pause_battery: Boolean($event) })"
          />
        </section>
        <section>
          <div>
            <h3>{{ t('fps') }}</h3>
            <p>{{ t('fpsHint') }}</p>
          </div>
          <ElSelect
            :aria-label="t('fps')"
            class="title-style"
            :suffix-icon="ChevronDown"
            :model-value="store.settings.fps_limit"
            :disabled="disabled"
            @change="save({ fps_limit: Number($event) })"
          >
            <ElOption :label="t('unlimited')" :value="0" />
            <ElOption
              v-for="fps in [15, 24, 30, 60]"
              :key="fps"
              :label="`${fps} FPS`"
              :value="fps"
            />
          </ElSelect>
        </section>
        <section>
          <div>
            <h3>{{ t('desktopHost') }}</h3>
            <p>{{ t('desktopHint') }}</p>
          </div>
          <ElSelect
            :aria-label="t('desktopHost')"
            class="title-style"
            :suffix-icon="ChevronDown"
            :model-value="store.settings.desktop_backend ?? 'auto'"
            :disabled="disabled || store.busy"
            @change="save({ desktop_backend: $event })"
          >
            <ElOption :label="t('hostAuto')" value="auto" />
            <ElOption label="WorkerW" value="workerw" />
            <ElOption label="Progman" value="progman" />
          </ElSelect>
        </section>
      </div>
      <h2>{{ t('appearance') }}</h2>
      <div class="group">
        <section class="font-setting">
          <FontPicker
            :model-value="store.settings.ui_font"
            :disabled="disabled"
            @change="save({ ui_font: $event })"
          />
        </section>
        <section>
          <h3>{{ t('libraryViews') }}</h3>
          <LibraryLayoutPicker :disabled="disabled" />
        </section>
        <section>
          <h3>{{ t('defaultSort') }}</h3>
          <ElSelect
            :aria-label="t('defaultSort')"
            class="title-style"
            :suffix-icon="ChevronDown"
            :model-value="store.settings.library_sort"
            :disabled="disabled"
            @change="save({ library_sort: $event })"
          >
            <ElOption value="newest" :label="t('newest')" />
            <ElOption value="oldest" :label="t('oldest')" />
            <ElOption value="name" :label="t('byName')" />
          </ElSelect>
        </section>
        <section>
          <div>
            <h3>{{ t('titleStyle') }}</h3>
            <p>{{ t('titleHint') }}</p>
          </div>
          <ElSelect
            :aria-label="t('titleStyle')"
            class="title-style"
            :suffix-icon="ChevronDown"
            :model-value="store.settings.title_bar"
            :disabled="disabled"
            @change="save({ title_bar: $event })"
          >
            <ElOption label="Windows" value="win" />
            <ElOption label="macOS" value="mac" />
          </ElSelect>
        </section>
      </div>
      <h2>{{ t('about') }}</h2>
      <div class="group">
        <section>
          <h3>Wallitor · v{{ store.settings.version }}</h3>
          <ElButton
            v-if="availableUpdate"
            :disabled="checkingUpdates || updatePhase !== 'idle'"
            type="primary"
            @click="startManualUpdate()"
          >
            {{
              updatePhase === 'idle'
                ? t(silentUpdateAvailable ? 'startUpdate' : 'downloadAtGitHub', {
                    version: availableUpdate
                  })
                : t('updateInProgress')
            }}
          </ElButton>
          <ElButton v-else :loading="checkingUpdates" @click="checkForUpdates()">{{
            t('checkNow')
          }}</ElButton>
        </section>
        <section>
          <div>
            <h3>{{ t('checkStartup') }}</h3>
            <p>{{ t('checkHint') }}</p>
          </div>
          <ElSwitch
            :aria-label="t('checkStartup')"
            :model-value="store.settings.check_updates"
            :disabled="disabled"
            @change="
              save({
                check_updates: Boolean($event),
                silent_update: Boolean($event) && store.settings.silent_update
              })
            "
          />
        </section>
        <section v-if="store.settings.check_updates">
          <div>
            <h3>{{ t('silentUpdate') }}</h3>
            <p>{{ t(silentUpdateAvailable ? 'silentUpdateHint' : 'silentUpdateUnavailable') }}</p>
          </div>
          <ElSwitch
            :aria-label="t('silentUpdate')"
            :model-value="!!store.settings.silent_update && silentUpdateAvailable"
            :disabled="disabled || !silentUpdateAvailable"
            @change="save({ silent_update: Boolean($event) })"
          />
        </section>
        <section>
          <div>
            <h3>{{ t('diagnostics') }}</h3>
            <p>{{ t('diagnosticHint') }}</p>
          </div>
          <ElButton :loading="exporting" @click="exportReport">{{ t('exportReport') }}</ElButton>
        </section>
        <section>
          <button class="repository" type="button" @click="openGitHub('repository')">
            <img src="@/assets/github.svg" width="20" height="20" alt="" />
            {{ t('githubRepository') }}
            <span>r3turNO/wallitor<ArrowUpRight :size="16" aria-hidden="true" /></span>
          </button>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
.settings {
  padding: 12px clamp(16px, 3.5vw, 52px) 0;
  overflow-y: auto;
}

.container {
  max-width: 760px;
  margin: auto;
}

header,
section {
  display: flex;
  align-items: center;
  gap: 12px;
}

header {
  margin-left: -6px;
}

h2 {
  font-size: 14px;
  margin: 17px 0 10px;
  color: var(--muted);
}

.group {
  border: 1px solid var(--bd-color);
  background: var(--surface);
  border-radius: 14px;
  box-shadow: var(--shadow-edge-glow);
}

section {
  padding: 12px 20px;
  justify-content: space-between;
}

section + section {
  border-top: 1px solid var(--bd-color);
}

h3 {
  font-size: 15px;
  font-weight: 600;
  margin: 0 0 4px;
}

p {
  font-size: 13px;
  color: var(--muted);
  overflow-wrap: anywhere;
}

.title-style {
  flex: none;
  width: 128px;
}

.repository,
.repository span {
  display: flex;
  align-items: center;
}

.repository {
  width: 100%;
  min-height: 30px;
  gap: 9px;
  font-size: 15px;
  font-weight: 600;
}

html.dark .repository img {
  filter: invert(1);
}

.repository span {
  margin-left: auto;
  gap: 3px;
  color: var(--accent);
  font-size: 14px;
}

.repository:hover span {
  text-decoration: underline;
}

.group:last-child {
  margin-bottom: 20px;
}
</style>
