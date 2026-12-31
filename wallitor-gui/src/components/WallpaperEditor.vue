<script setup lang="ts">
import { t, errorMessage } from '@/i18n'
import { computed, onUnmounted, ref } from 'vue'
import { open } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import {
  ElButton,
  ElDialog,
  ElInput,
  ElMessage,
  ElMessageBox,
  ElSwitch,
  ElSelect,
  ElOption
} from 'element-plus'
import { cleanTags, mediaName } from '@/ts/library'
import { useWallpaperStore } from '@/store'
import type { AddInfo, Cell, EditInfo, WallpaperSample } from '@/ts/types'
import { ImagePlus, X } from '@lucide/vue'
import WallpaperSamples from './WallpaperSamples.vue'

const sample = ref<WallpaperSample>()
const props = defineProps<{ cell?: Cell; initialSample?: WallpaperSample; initialMedia?: string }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const store = useWallpaperStore()
const visible = ref(true)
const nameField = ref<InstanceType<typeof ElInput>>()
const name = ref(props.cell?.config.name ?? mediaName(props.initialMedia ?? ''))
const tags = ref([...(props.cell?.config.tags ?? [])])
const description = ref(props.cell?.config.info.description ?? '')
const mute = ref(props.cell?.config.option.mute ?? true)
const media = ref(props.initialMedia ?? '')
const project = ref(false)
const filename = computed(() => media.value.split(/[\\/]/).pop() ?? '')
const isHtml = computed(() =>
  props.cell
    ? props.cell.config.info.media_type === 'html'
    : project.value || /\.html?$/i.test(filename.value)
)
const title = computed(() => {
  if (!props.cell && !media.value) return t('add')
  if (isHtml.value) return props.cell ? t('editHtml') : t('addHtml')
  return props.cell ? t('editVideo') : t('addVideo')
})
const preview = ref('')
const previewUrl = ref('')
const cover = computed(() => previewUrl.value || sample.value?.cover || props.cell?.img)
const submitting = ref(false)
const choosing = ref(false)
const busy = computed(() => choosing.value || submitting.value)
const videoFilter = { name: t('video'), extensions: ['mp4', 'webm', 'mkv', 'flv', 'ts'] }
const htmlFilter = { name: t('htmlFile'), extensions: ['html', 'htm'] }
const imageFilter = { name: t('coverFiles'), extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }
let disposed = false

function clearPreview() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = ''
  preview.value = ''
}

onUnmounted(() => {
  disposed = true
  clearPreview()
})

if (props.initialSample) chooseSample(props.initialSample)

async function importPackage() {
  if (busy.value) return
  choosing.value = true
  try {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: t('packageLabel'), extensions: ['wallitor'] }]
    })
    if (!path || disposed) return
    const proceed = await ElMessageBox.confirm(t('packageTrust'), t('importWallpaper'), {
      confirmButtonText: t('importWallpaper'),
      cancelButtonText: t('cancel'),
      closeIcon: X
    }).catch(() => false)
    if (!proceed) return
    await invoke('import_package', { path })
    await store.loadWallpapers()
    ElMessage.success(t('added'))
    emit('saved')
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    choosing.value = false
  }
}

function chooseSample(item?: WallpaperSample) {
  clearPreview()
  project.value = false
  sample.value = item
  name.value = item?.title ?? ''
  media.value = item?.file ?? ''
  description.value = item?.description ?? ''
}

async function choose(kind: 'video' | 'html' | 'cover' | 'project') {
  if (busy.value) return
  choosing.value = true
  const filters = {
    video: [videoFilter, htmlFilter],
    html: [htmlFilter, videoFilter],
    project: undefined,
    cover: [imageFilter]
  }[kind]
  try {
    const path =
      kind === 'project'
        ? await open({ directory: true, multiple: false, title: t('chooseProject') })
        : await open({ multiple: false, directory: false, filters })
    if (!path || disposed) return
    const ext = path.split('.').pop()?.toLowerCase()
    if (filters && (!ext || !filters.some((filter) => filter.extensions.includes(ext)))) {
      throw new Error(t('badFormat'))
    }
    if (kind !== 'cover') {
      if (sample.value) chooseSample()
      const useFileName =
        !name.value.trim() ||
        name.value === (project.value ? filename.value : mediaName(media.value))
      media.value = path
      project.value = kind === 'project'
      if (useFileName) name.value = project.value ? filename.value : mediaName(path)
    } else {
      const buffer = await invoke<ArrayBuffer>('get_file', { path })
      if (disposed) return
      const type = ext === 'jpg' ? 'jpeg' : ext
      const url = URL.createObjectURL(new Blob([buffer], { type: `image/${type}` }))
      clearPreview()
      previewUrl.value = url
      preview.value = path
    }
  } catch (error) {
    if (!disposed) ElMessage.error(errorMessage(error))
  } finally {
    choosing.value = false
  }
}

async function save() {
  if (busy.value) return
  const fields = {
    tags: cleanTags(tags.value),
    name: name.value.trim(),
    description: description.value.trim(),
    preview: preview.value
  }
  if (!fields.name || (!props.cell && !media.value)) {
    ElMessage.warning(!fields.name ? t('missingName') : t('chooseFile'))
    return
  }
  submitting.value = true
  try {
    if (props.cell) {
      const info: EditInfo = { ...fields, mute: isHtml.value || mute.value, path: props.cell.path }
      const saved = await invoke<boolean>('edit_wallpaper', { info })
      if (!saved) throw new Error(t('saveFailed'))
    } else {
      const info: AddInfo = { ...fields, media: media.value, sample: !!sample.value }
      const result = await invoke<string>('new_wallpaper', { info })
      if (result !== 'Success') throw new Error(t('addFailed', { reason: errorMessage(result) }))
    }
    ElMessage.success(props.cell ? t('saved') : t('added'))
    emit('saved')
    await store.loadWallpapers()
  } catch (error) {
    ElMessage.error(errorMessage(error))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <ElDialog
    v-model="visible"
    class="wallitor-dialog"
    :close-icon="X"
    :title="title"
    align-center
    :show-close="!busy"
    :close-on-click-modal="false"
    :close-on-press-escape="!busy"
    @opened="cell && nameField?.select()"
    @closed="emit('close')"
  >
    <form id="wallpaper-form" @submit.prevent="save">
      <div v-if="!cell" class="media">
        <ElButton :disabled="busy" @click="choose('video')">{{ t('chooseVideo') }}</ElButton>
        <ElButton :disabled="busy" @click="choose('html')">{{ t('chooseHtml') }}</ElButton>
        <ElButton :disabled="busy" @click="choose('project')">{{ t('chooseProject') }}</ElButton>
        <ElButton :disabled="busy" @click="importPackage">{{ t('importWallpaper') }}</ElButton>
        <span :title="media">{{ filename || t('importHint') }}</span>
        <ElButton v-if="media" text :disabled="busy" @click="chooseSample()">{{
          t('reselect')
        }}</ElButton>
      </div>
      <section v-if="!cell && !media">
        <h3>{{ t('samples') }}</h3>
        <WallpaperSamples :disabled="busy" @select="chooseSample" />
      </section>
      <p v-if="isHtml && !cell" class="html-tip" role="note">
        <template v-if="!sample">{{ t(project ? 'projectHint' : 'htmlHint') }}</template>
        {{ t('permissionsImport') }}
      </p>
      <div v-if="cell || media" class="fields">
        <div>
          <div class="label">
            {{ t('cover') }}<span>{{ t('optional') }}</span>
          </div>
          <button type="button" class="cover" :disabled="busy" @click="choose('cover')">
            <img v-if="cover" :src="cover" alt="" />
            <ImagePlus v-else :size="24" />
            <span>{{ cover ? t('replaceCover') : t('chooseImage') }}</span>
          </button>
          <ElButton v-if="preview" text size="small" :disabled="busy" @click="clearPreview">{{
            t('undo')
          }}</ElButton>
        </div>
        <div class="details">
          <label for="wallpaper-name">{{ t('title') }}</label>
          <ElInput
            id="wallpaper-name"
            ref="nameField"
            v-model="name"
            :disabled="busy"
            :placeholder="t('nameHint')"
          />
          <label for="description"
            >{{ t('description') }}<span>{{ t('optional') }}</span></label
          >
          <ElInput
            id="description"
            v-model="description"
            type="textarea"
            :rows="3"
            resize="none"
            :disabled="busy"
          />
          <div v-if="cell && !isHtml" class="mute">
            {{ t('muteDefault') }}
            <ElSwitch v-model="mute" :aria-label="t('muteDefault')" :disabled="busy" />
          </div>
        </div>
      </div>
      <div v-if="cell || media" class="tags">
        <label>{{ t('tags') }}</label>
        <ElSelect
          v-model="tags"
          placement="top-start"
          :aria-label="t('tags')"
          :placeholder="t('tagHint')"
          :disabled="busy"
          multiple
          filterable
          allow-create
          default-first-option
          :reserve-keyword="false"
        >
          <ElOption v-for="tag in store.tags" :key="tag" :label="tag" :value="tag" />
        </ElSelect>
      </div>
    </form>
    <template #footer>
      <ElButton :disabled="busy" @click="visible = false">{{ t('cancel') }}</ElButton>
      <ElButton
        v-if="cell || media"
        type="primary"
        native-type="submit"
        form="wallpaper-form"
        :disabled="busy"
        :loading="submitting"
      >
        {{ cell ? t('save') : t('addLibrary') }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
h3 {
  margin: 0 0 10px;
  font-size: 14px;
}

.media,
.mute {
  display: flex;
  align-items: center;
  gap: 12px;
}

.media {
  flex-wrap: wrap;
  margin-bottom: 18px;
  gap: 8px;
}

.media .el-button {
  margin-left: 0;
  flex: 1 1 40%;
}

.html-tip {
  margin: -6px 0 16px;
  padding: 9px 12px;
  background: var(--bg-hover-fill);
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.6;
}

.media > span {
  flex: 1 1 70%;
  color: var(--muted);
  font-size: 13px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.media > span + .el-button {
  flex: none;
}

.mute {
  justify-content: space-between;
  margin-top: 10px;
}

.fields {
  display: grid;
  grid-template-columns: 2fr 3fr;
  gap: 20px;
}

.details {
  min-width: 0;
}
.tags {
  margin-top: 12px;
}

label,
.label {
  display: block;
  font-weight: 600;
  margin-bottom: 6px;
}

label[for='description'] {
  margin-top: 14px;
}

label span,
.label span {
  margin-left: 8px;
  font-weight: 400;
  font-size: 12px;
  color: var(--muted);
}

.cover {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: relative;
  width: 100%;
  aspect-ratio: 1.4;
  border: 1px dashed var(--bd-color);
  border-radius: 10px;
  overflow: hidden;
  background: var(--bg-hover-fill);
  color: var(--muted);
  gap: 5px;
}

.cover:hover {
  border-color: var(--accent);
}

.cover img {
  width: 100%;
  height: 100%;
  position: absolute;
  object-fit: cover;
}

.cover img + span {
  position: absolute;
  bottom: 0;
  width: 100%;
  background: #0007;
  color: white;
  padding: 4px;
}

@media (max-width: 470px) {
  .fields {
    grid-template-columns: 1fr;
  }
  .cover {
    height: 110px;
  }
}
</style>
