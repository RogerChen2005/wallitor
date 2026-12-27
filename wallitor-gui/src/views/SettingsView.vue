<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElOption, ElSelect, ElSwitch } from 'element-plus'
import { useWallpaperStore } from '@/store'
import SvgIcon from '@/components/SvgIcon.vue'
import type { Settings } from '@/ts/types'

const router = useRouter()
const store = useWallpaperStore()
const saving = ref(false)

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
          <SvgIcon name="direction-left" size="21px" />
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
            :disabled="saving"
            @change="save({ auto_start: Boolean($event) })"
          />
        </section>
        <section>
          <div>
            <h3>最大化时自动暂停</h3>
            <p>窗口最大化时暂停视频和网页动画，返回桌面后恢复播放</p>
          </div>
          <ElSwitch
            aria-label="最大化时自动暂停"
            :model-value="store.settings.auto_pause"
            :disabled="saving"
            @change="save({ auto_pause: Boolean($event) })"
          />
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
            :model-value="store.settings.title_bar"
            :disabled="saving"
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
  margin: 22px 0 10px;
  color: var(--muted);
}

.group {
  border: 1px solid var(--bd-color);
  background: var(--surface);
  border-radius: 14px;
  box-shadow: var(--shadow-edge-glow);
}

section {
  padding: 15px 20px;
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
}

.title-style {
  flex: none;
  width: 128px;
}

.version {
  margin: 24px 0;
  text-align: center;
}
</style>
