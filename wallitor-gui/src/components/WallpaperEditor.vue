<script setup lang="ts">
import { t, errorMessage } from '@/i18n'
import { computed, onUnmounted, ref } from 'vue'
import { open } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import { ElButton, ElDialog, ElInput, ElMessage, ElSwitch } from 'element-plus'
import { useWallpaperStore } from '@/store'
import type { AddInfo, Cell, EditInfo } from '@/ts/types'
import { ImagePlus, X } from '@lucide/vue'
import blackHole from '@/assets/examples/gargantua.jpg'
import village from '@/assets/examples/fishing-village.jpg'
import creek from '@/assets/examples/spring-creek.jpg'
import aurora from '@/assets/examples/aurora.jpg'
import canal from '@/assets/examples/autumn-canal.jpg'

const examples = [
  {
    file: 'gargantua.html',
    title: t('gargantua'),
    cover: blackHole,
    description: t('gargantuaHint')
  },
  {
    file: 'fishing-village.html',
    title: t('harbor'),
    cover: village,
    description: t('harborHint')
  },
  {
    file: 'spring-creek.html',
    title: t('stream'),
    cover: creek,
    description: t('streamHint')
  },
  {
    file: 'aurora.html',
    title: t('aurora'),
    cover: aurora,
    description: t('auroraHint')
  },
  {
    file: 'autumn-canal.html',
    title: t('canal'),
    cover: canal,
    description: t('canalHint')
  }
]
const sample = ref<(typeof examples)[number]>()

const props = defineProps<{ cell?: Cell }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const store = useWallpaperStore()
const visible = ref(true)
const name = ref(props.cell?.config.name ?? '')
const description = ref(props.cell?.config.info.description ?? '')
const mute = ref(props.cell?.config.option.mute ?? true)
const media = ref('')
const filename = computed(() => media.value.split(/[\\/]/).pop() ?? '')
const isHtml = computed(() =>
  props.cell ? props.cell.config.info.media_type === 'html' : /\.html?$/i.test(filename.value)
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

function chooseSample(item?: (typeof examples)[number]) {
  clearPreview()
  sample.value = item
  name.value = item?.title ?? ''
  media.value = item?.file ?? ''
  description.value = item?.description ?? ''
}

async function choose(kind: 'video' | 'html' | 'cover') {
  if (busy.value) return
  choosing.value = true
  const filters = {
    video: [videoFilter, htmlFilter],
    html: [htmlFilter, videoFilter],
    cover: [imageFilter]
  }[kind]
  try {
    const path = await open({
      multiple: false,
      directory: false,
      filters
    })
    if (!path || disposed) return
    const ext = path.split('.').pop()?.toLowerCase()
    if (!ext || !filters.some((filter) => filter.extensions.includes(ext))) {
      throw new Error(t('badFormat'))
    }
    if (kind !== 'cover') {
      if (sample.value) chooseSample()
      const useFileName =
        !name.value.trim() || name.value === filename.value.replace(/\.[^.]+$/, '')
      media.value = path
      if (useFileName) name.value = filename.value.replace(/\.[^.]+$/, '')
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
    @closed="emit('close')"
  >
    <form id="wallpaper-form" @submit.prevent="save">
      <div v-if="!cell" class="media">
        <ElButton :disabled="busy" @click="choose('video')">{{ t('chooseVideo') }}</ElButton>
        <ElButton :disabled="busy" @click="choose('html')">{{ t('chooseHtml') }}</ElButton>
        <span :title="media">{{ filename || t('importHint') }}</span>
        <ElButton v-if="media" text :disabled="busy" @click="chooseSample()">{{
          t('reselect')
        }}</ElButton>
      </div>
      <section v-if="!cell && !media">
        <h3>{{ t('samples') }}</h3>
        <div class="samples">
          <button
            v-for="item in examples"
            :key="item.file"
            type="button"
            :disabled="busy"
            @click="chooseSample(item)"
          >
            <img :src="item.cover" alt="" />
            <span>{{ item.title }}</span>
          </button>
        </div>
      </section>
      <p v-if="isHtml && !cell && !sample" class="html-tip" role="note">
        {{ t('htmlHint') }}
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

.samples {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  max-height: min(440px, calc(100vh - 230px));
  overflow-y: auto;
  padding: 4px;
  margin: -4px;
}

.samples button {
  position: relative;
  border-radius: 10px;
  overflow: hidden;
  aspect-ratio: 2;
  box-shadow: var(--shadow);
  background: #17335a;
}

.samples button:hover {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.samples img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.samples span {
  position: absolute;
  inset: auto 0 0;
  padding: 24px 12px 9px;
  color: white;
  background: linear-gradient(transparent, rgb(7 16 37 / 84%));
  font-size: 15px;
  text-align: left;
  font-weight: 600;
}

.media,
.mute {
  display: flex;
  align-items: center;
  gap: 12px;
}

.media {
  margin-bottom: 18px;
}

.media .el-button + .el-button {
  margin-left: 0;
}

.html-tip {
  margin: -6px 0 16px;
  padding: 9px 12px;
  background: var(--bg-hover-fill);
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.6;
}

.media span {
  color: var(--muted);
  font-size: 13px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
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
