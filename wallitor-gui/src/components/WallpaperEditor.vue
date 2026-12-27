<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { open } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import { ElButton, ElDialog, ElInput, ElMessage, ElSwitch } from 'element-plus'
import { useWallpaperStore } from '@/store'
import type { AddInfo, Cell, EditInfo } from '@/ts/types'
import SvgIcon from './SvgIcon.vue'

const props = defineProps<{ cell?: Cell }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const store = useWallpaperStore()
const visible = ref(true)
const name = ref(props.cell?.config.name ?? '')
const description = ref(props.cell?.config.info.description ?? '')
const mute = ref(props.cell?.config.option.mute ?? true)
const media = ref('')
const filename = computed(() => media.value.split(/[\\/]/).pop() ?? '')
const preview = ref('')
const previewUrl = ref('')
const cover = computed(() => previewUrl.value || props.cell?.img)
const submitting = ref(false)
const choosing = ref(false)
const busy = computed(() => choosing.value || submitting.value)
const videoTypes = ['mp4', 'webm', 'mkv', 'flv', 'ts']
const imageTypes = ['jpg', 'jpeg', 'png', 'gif', 'webp']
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

async function choose(kind: 'media' | 'cover') {
  if (busy.value) return
  choosing.value = true
  const isVideo = kind === 'media'
  const extensions = isVideo ? videoTypes : imageTypes
  try {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: isVideo ? '视频' : '封面图片', extensions }]
    })
    if (!path || disposed) return
    const ext = path.split('.').pop()?.toLowerCase()
    if (!ext || !extensions.includes(ext)) throw new Error('文件格式不受支持。')
    if (isVideo) {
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
    if (!disposed) ElMessage.error(error instanceof Error ? error.message : String(error))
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
    ElMessage.warning(!fields.name ? '请输入壁纸标题。' : '请选择视频。')
    return
  }
  submitting.value = true
  try {
    if (props.cell) {
      const info: EditInfo = { ...fields, mute: mute.value, path: props.cell.path }
      const saved = await invoke<boolean>('edit_wallpaper', { info })
      if (!saved) throw new Error('保存失败，请检查封面文件和壁纸目录后重试。')
    } else {
      const info: AddInfo = { ...fields, media: media.value }
      const result = await invoke<string>('new_wallpaper', { info })
      if (result !== 'Success') throw new Error(`未能添加壁纸，${result}`)
    }
    ElMessage.success(props.cell ? '已保存修改' : '已添加壁纸')
    emit('saved')
    await store.loadWallpapers()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <ElDialog
    v-model="visible"
    class="wallitor-dialog"
    :title="cell ? '编辑壁纸' : '添加壁纸'"
    align-center
    :show-close="!busy"
    :close-on-click-modal="false"
    :close-on-press-escape="!busy"
    @closed="emit('close')"
  >
    <form id="wallpaper-form" @submit.prevent="save">
      <div v-if="!cell" class="media">
        <ElButton :disabled="busy" @click="choose('media')">选择视频</ElButton>
        <span :title="media">{{ filename || 'MP4、WebM、MKV、FLV、TS' }}</span>
      </div>
      <div class="fields">
        <div>
          <div class="label">封面<span>可选</span></div>
          <button type="button" class="cover" :disabled="busy" @click="choose('cover')">
            <img v-if="cover" :src="cover" alt="" />
            <SvgIcon v-else name="add" size="25px" />
            <span>{{ cover ? '更换封面' : '选择图片' }}</span>
          </button>
          <ElButton v-if="preview" text size="small" :disabled="busy" @click="clearPreview"
            >撤销选择</ElButton
          >
        </div>
        <div class="details">
          <label for="wallpaper-name">标题</label>
          <ElInput
            id="wallpaper-name"
            v-model="name"
            :disabled="busy"
            placeholder="给壁纸起个名字"
          />
          <label for="description">描述<span>可选</span></label>
          <ElInput
            id="description"
            v-model="description"
            type="textarea"
            :rows="3"
            resize="none"
            :disabled="busy"
          />
          <div v-if="cell" class="mute">
            默认静音
            <ElSwitch v-model="mute" aria-label="默认静音" :disabled="busy" />
          </div>
        </div>
      </div>
    </form>
    <template #footer>
      <ElButton :disabled="busy" @click="visible = false">取消</ElButton>
      <ElButton
        type="primary"
        native-type="submit"
        form="wallpaper-form"
        :disabled="busy"
        :loading="submitting"
      >
        {{ cell ? '保存修改' : '添加到壁纸库' }}
      </ElButton>
    </template>
  </ElDialog>
</template>

<style scoped>
.media,
.mute {
  display: flex;
  align-items: center;
  gap: 12px;
}

.media {
  margin-bottom: 18px;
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
