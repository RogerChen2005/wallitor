<script setup lang="ts">
import { t, errorMessage } from '@/i18n'
import { computed, onUnmounted, ref, toRefs } from 'vue'
import { ElButton, ElMessage, ElSwitch, ElCheckbox } from 'element-plus'
import { Pencil, Ellipsis, Star, MonitorCheck } from '@lucide/vue'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import type { Cell } from '@/ts/types'
import { useWallpaperStore } from '@/store'
import { installFromWorkshop, workshopUpdate } from '@/ts/workshop'
import type { WallpaperDraft } from '@/ts/wallpaperDraft'
import EffectControls from './EffectControls.vue'
import DataPermissions from './DataPermissions.vue'
import LiveWallpaper from './LiveWallpaper.vue'
import DisplayPicker from './DisplayPicker.vue'

const props = defineProps<{
  cell: Cell
  draft: WallpaperDraft
  docked?: boolean
  disabled?: boolean
}>()
const minimize = defineModel<boolean>('minimize', { required: true })
const emit = defineEmits<{
  close: []
  edit: []
  favorite: [cell: Cell]
  menu: [event: MouseEvent]
}>()
const store = useWallpaperStore()
const error = ref('')
const saving = ref(false)
const checking = ref(false)
const available = computed(() => workshopUpdate(props.cell))
let disposed = false
onUnmounted(() => {
  disposed = true
})
const permissions = ref<InstanceType<typeof DataPermissions>>()
const { style, mute, dirty } = toRefs(props.draft)
const pending = computed(
  () =>
    saving.value ||
    checking.value ||
    !!permissions.value?.saving ||
    store.busy ||
    store.applying ||
    store.queueBusy ||
    !!props.disabled
)
async function updateWorkshop() {
  if (pending.value || dirty.value) return
  const cell = props.cell
  checking.value = true
  try {
    await installFromWorkshop(store, cell, () => !disposed && props.cell === cell)
  } finally {
    checking.value = false
  }
}
async function submit(apply: boolean) {
  if (pending.value) return
  // A successful save can unpin this card if it no longer matches the filters.
  const cell = props.cell
  const applyMuted = mute.value
  saving.value = true
  error.value = ''
  try {
    if (dirty.value) {
      const option = { ...style.value, mute: cell.config.option.mute }
      await store.saveStyle(cell, JSON.parse(JSON.stringify(option)))
      if (!apply) ElMessage.success(t('styleSaved'))
    }
    if (!apply) return
    await store.applyWallpaper(cell, applyMuted)
    if (!props.docked) {
      emit('close')
      if (minimize.value)
        await getCurrentWebviewWindow()
          .minimize()
          .catch(() => ElMessage.warning(t('minimizeFailed')))
    }
  } catch (reason) {
    if (props.docked) ElMessage.error(errorMessage(reason))
    else error.value = errorMessage(reason)
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <section class="details" :class="{ docked }" @contextmenu.prevent="emit('menu', $event)">
    <div class="title">
      <div>
        <h2 :title="cell.config.name">{{ cell.config.name }}</h2>
        <small>
          <span class="media-type">{{
            cell.config.info.media_type === 'html' ? 'HTML' : t('video')
          }}</span>
          {{ cell.path === store.currentPath ? t('activeWallpaper') : t('previewPick') }}
        </small>
      </div>
      <button
        v-if="docked"
        class="icon-button"
        :disabled="pending"
        :aria-pressed="!!cell.config.favorite"
        :aria-label="t('favoriteName', { name: cell.config.name })"
        :title="t(cell.config.favorite ? 'unfavorite' : 'favorite')"
        @click="emit('favorite', cell)"
      >
        <Star :size="18" :fill="cell.config.favorite ? 'currentColor' : 'none'" />
      </button>
      <button
        class="icon-button"
        :disabled="pending"
        :aria-label="t('edit')"
        :title="t('edit')"
        @click="emit('edit')"
      >
        <Pencil />
      </button>
      <button
        class="icon-button"
        :disabled="pending"
        :aria-label="t('viewMore')"
        :title="t('viewMore')"
        @click="emit('menu', $event)"
      >
        <Ellipsis />
      </button>
    </div>
    <LiveWallpaper :cell="cell" :options="style" />
    <div v-if="cell.config.workshop" class="target workshop">
      <small>{{ t('workshop') }} · {{ cell.config.workshop.version }}</small>
      <ElButton
        size="small"
        :type="available ? 'primary' : 'default'"
        :loading="checking"
        :disabled="pending || dirty"
        :title="dirty ? t('workshopSaveFirst') : t('workshopUpdate')"
        @click="updateWorkshop"
        >{{ available ? t('startUpdate', { version: available }) : t('checkNow') }}</ElButton
      >
    </div>
    <p v-if="cell.config.info.description">{{ cell.config.info.description }}</p>
    <p v-if="cell.config.tags?.length">{{ cell.config.tags.map((v) => '#' + v).join('  ') }}</p>
    <div v-if="cell.config.info.media_type !== 'html'" class="target">
      {{ t('muteOnce') }}<ElSwitch v-model="mute" :disabled="pending" :aria-label="t('muteOnce')" />
    </div>
    <fieldset :disabled="pending">
      <EffectControls v-model="style" :config="cell.config" :disabled="pending" />
      <DataPermissions
        v-if="cell.config.info.media_type === 'html'"
        ref="permissions"
        :cell="cell"
        :disabled="pending"
      />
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
        <ElButton type="primary" :disabled="pending || !store.targetId" @click="submit(true)">
          <MonitorCheck v-if="!dirty" :size="18" aria-hidden="true" />
          {{
            store.applying
              ? t('applying')
              : docked && store.targetId
                ? t('applyHere', { target: store.targetLabel })
                : t('apply')
          }}</ElButton
        >
      </div>
    </footer>
  </section>
</template>
<style scoped>
.details {
  min-width: 0;
  overflow-wrap: anywhere;
}
.docked {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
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
  min-width: 0;
}
.title h2 {
  font-size: 17px;
}
.title small {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 3px;
  font-size: 12px;
}
.media-type {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border-radius: 5px;
  padding: 1px 7px;
  font-size: 11px;
  font-weight: 600;
}
.title button[aria-pressed='true'] {
  color: var(--accent);
}
.docked .title {
  gap: 3px;
  padding-top: 14px;
}
.docked h2 {
  font-size: clamp(20px, 1.6vw, 23px);
  line-height: 1.35;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.docked :deep(.cover) {
  border-radius: 14px;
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
.docked fieldset {
  padding-bottom: 16px;
}
.docked footer {
  margin-top: auto;
  padding: 14px 0 16px;
}
.actions {
  align-items: stretch;
}
.actions .el-button {
  margin: 0;
  flex: 1 1 0;
  min-width: 0;
  padding-inline: 9px;
  white-space: normal;
  height: auto;
  min-height: 34px;
  line-height: 1.3;
}
.docked .actions .el-button {
  border-radius: 11px;
  min-height: 46px;
  font-weight: 600;
}
.docked .actions .el-button--primary {
  flex-grow: 2;
  font-size: 15px;
}
.error {
  color: var(--danger);
}
</style>
