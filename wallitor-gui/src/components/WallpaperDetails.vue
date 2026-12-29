<script setup lang="ts">
import { t, errorMessage } from '@/i18n'
import { computed, ref, toRefs } from 'vue'
import { ElButton, ElMessage, ElSwitch, ElCheckbox } from 'element-plus'
import { Pencil, Ellipsis } from '@lucide/vue'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import type { Cell } from '@/ts/types'
import { useWallpaperStore } from '@/store'
import type { WallpaperDraft } from '@/ts/wallpaperDraft'
import EffectControls from './EffectControls.vue'
import LiveWallpaper from './LiveWallpaper.vue'
import DisplayPicker from './DisplayPicker.vue'

const props = defineProps<{
  cell: Cell
  draft: WallpaperDraft
  docked?: boolean
  disabled?: boolean
}>()
const minimize = defineModel<boolean>('minimize', { required: true })
const emit = defineEmits<{ close: []; edit: []; menu: [event: MouseEvent] }>()
const store = useWallpaperStore()
const error = ref('')
const saving = ref(false)
const { style, mute, dirty } = toRefs(props.draft)
const pending = computed(
  () => saving.value || store.busy || store.applying || store.queueBusy || !!props.disabled
)
async function submit(apply: boolean) {
  if (pending.value) return
  saving.value = true
  error.value = ''
  try {
    if (dirty.value) {
      const option = { ...style.value, mute: props.cell.config.option.mute }
      await store.saveStyle(props.cell, JSON.parse(JSON.stringify(option)))
      if (!apply) ElMessage.success(t('styleSaved'))
    }
    if (!apply) return
    await store.applyWallpaper(props.cell, mute.value)
    if (!props.docked) {
      emit('close')
      if (minimize.value)
        await getCurrentWebviewWindow()
          .minimize()
          .catch(() => ElMessage.warning(t('minimizeFailed')))
    }
  } catch (reason) {
    error.value = errorMessage(reason)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <section class="details" :class="{ docked }" @contextmenu.prevent="emit('menu', $event)">
    <div class="title">
      <div>
        <h2>{{ cell.config.name }}</h2>
        <small
          >{{ cell.config.info.media_type === 'html' ? 'HTML' : t('video') }} ·
          {{ cell.path === store.currentPath ? t('activeWallpaper') : t('previewPick') }}</small
        >
      </div>
      <button class="icon-button" :disabled="pending" :aria-label="t('edit')" @click="emit('edit')">
        <Pencil />
      </button>
      <button
        class="icon-button"
        :disabled="pending"
        :aria-label="t('viewMore')"
        @click="emit('menu', $event)"
      >
        <Ellipsis />
      </button>
    </div>
    <LiveWallpaper :cell="cell" :options="style" />
    <p v-if="cell.config.info.description">{{ cell.config.info.description }}</p>
    <p v-if="cell.config.tags?.length">{{ cell.config.tags.map((v) => '#' + v).join('  ') }}</p>
    <div v-if="cell.config.info.media_type !== 'html'" class="target">
      {{ t('muteOnce') }}<ElSwitch v-model="mute" :disabled="pending" :aria-label="t('muteOnce')" />
    </div>
    <fieldset :disabled="pending">
      <EffectControls v-model="style" :config="cell.config" />
    </fieldset>
    <footer>
      <div v-if="!docked" class="target">
        <span>{{ t('applyTo') }}</span><DisplayPicker :disabled="pending" />
      </div>
      <ElCheckbox v-if="!docked" v-model="minimize" :disabled="pending">{{
        t('minimizeOnApply')
      }}</ElCheckbox>
      <p role="alert" class="error" v-if="error">{{ error }}</p>
      <div class="actions">
        <ElButton v-if="dirty" :disabled="pending" @click="submit(false)">{{
          t('saveStyle')
        }}</ElButton>
        <ElButton type="primary" :disabled="pending || !store.targetId" @click="submit(true)">{{
          store.applying
            ? t('applying')
            : docked
              ? t('applyHere', { target: store.targetLabel })
              : t('apply')
        }}</ElButton>
      </div>
    </footer>
  </section>
</template>
<style scoped>
.details {
  min-width: 0;
  overflow-wrap: anywhere;
}
.title,
.target,
.actions {
  display: flex;
  align-items: center;
  gap: 7px;
}
.title {
  margin-bottom: 12px;
}
.title div {
  flex: 1;
}
.title h2 {
  font-size: 17px;
}
.docked .title {
  padding-top: 12px;
}
.target {
  margin-top: 10px;
  justify-content: space-between;
}
fieldset {
  padding: 0;
  margin: 0;
  border: 0;
  min-width: 0;
}
p,
small {
  color: var(--muted);
  font-size: 13px;
}
p {
  margin: 8px 0;
  white-space: pre-wrap;
}
footer {
  position: sticky;
  bottom: 0;
  background: var(--panel);
  backdrop-filter: blur(18px);
  margin-top: 12px;
  padding: 10px 0 14px;
  border-top: 1px solid var(--bd-color);
  z-index: 12;
}
.actions {
  flex-wrap: wrap;
}
.actions .el-button {
  margin: 0;
  flex: auto;
  padding-inline: 9px;
  white-space: normal;
  height: auto;
  min-height: 34px;
  line-height: 1.3;
}
.error {
  color: var(--danger);
}
</style>
