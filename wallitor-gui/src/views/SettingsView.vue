<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElOption, ElSelect, ElSwitch } from 'element-plus'
import { useWallpaperStore } from '@/store'
import { ArrowLeft, ChevronDown } from '@lucide/vue'
import type { Settings } from '@/ts/types'

const router = useRouter()
const store = useWallpaperStore()
const saving = ref(false)
const disabled = computed(() => saving.value || !store.settingsReady)
const powerFailed = ref(false)
let powerTimer: number | undefined
const powerStatus = computed(() => {
  const { onBattery, percent } = store.power
  if (powerFailed.value) return '暂时无法读取电源状态'
  if (onBattery === null) return '电源状态未知'
  const source = onBattery ? '正在使用电池' : '已接通电源'
  return percent === null ? source : `${source} · 电量 ${percent}%`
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
    ElMessage.success('设置已保存')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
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
          title="返回壁纸库"
          aria-label="返回壁纸库"
          @click="router.push('/')"
        >
          <ArrowLeft :size="20" />
        </button>
        <h1>设置</h1>
      </header>
      <h2>常规</h2>
      <div class="group">
        <section>
          <div>
            <h3>开机自启</h3>
            <p>登录 Windows 后自动启动 Wallitor</p>
          </div>
          <ElSwitch
            aria-label="开机自启"
            :model-value="store.settings.auto_start"
            :disabled="disabled"
            @change="save({ auto_start: Boolean($event) })"
          />
        </section>
      </div>
      <h2>性能</h2>
      <div class="group">
        <section>
          <div>
            <h3>全屏时自动暂停</h3>
            <p>游戏或视频占满壁纸所在屏幕时，暂停壁纸以节省资源</p>
          </div>
          <ElSwitch
            aria-label="全屏时自动暂停"
            :model-value="store.settings.pause_fullscreen"
            :disabled="disabled"
            @change="save({ pause_fullscreen: Boolean($event) })"
          />
        </section>
        <section>
          <div>
            <h3>最大化时自动暂停</h3>
            <p>当同一屏幕的普通窗口最大化时暂停壁纸</p>
          </div>
          <ElSwitch
            aria-label="最大化时自动暂停"
            :model-value="store.settings.auto_pause"
            :disabled="disabled"
            @change="save({ auto_pause: Boolean($event) })"
          />
        </section>
        <section>
          <div>
            <h3>电池供电时暂停</h3>
            <p role="status">{{ powerStatus }}</p>
          </div>
          <ElSwitch
            aria-label="电池供电时暂停"
            :model-value="store.settings.pause_battery"
            :disabled="disabled"
            @change="save({ pause_battery: Boolean($event) })"
          />
        </section>
        <section>
          <div>
            <h3>帧率上限</h3>
            <p>视频仅限制画面显示频率，网页限制 requestAnimationFrame 回调频率</p>
          </div>
          <ElSelect
            aria-label="帧率上限"
            class="title-style"
            :suffix-icon="ChevronDown"
            :model-value="store.settings.fps_limit"
            :disabled="disabled"
            @change="save({ fps_limit: Number($event) })"
          >
            <ElOption label="不限" :value="0" />
            <ElOption
              v-for="fps in [15, 24, 30, 60]"
              :key="fps"
              :label="`${fps} FPS`"
              :value="fps"
            />
          </ElSelect>
        </section>
      </div>
      <h2>外观</h2>
      <div class="group">
        <section>
          <div>
            <h3>标题栏样式</h3>
            <p>更改窗口按钮的样式和位置</p>
          </div>
          <ElSelect
            aria-label="标题栏样式"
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
      <p class="version">Wallitor · v{{ store.settings.version }}</p>
    </div>
  </main>
</template>

<style scoped>
.settings {
  overflow-y: auto;
}

.settings .el-switch {
  --el-switch-off-color: #8995a6;
}

html.dark .settings .el-switch {
  --el-switch-off-color: #526073;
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

.version {
  margin: 13px 0;
  text-align: center;
}
</style>
