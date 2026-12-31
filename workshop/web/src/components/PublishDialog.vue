<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Check, Upload, X } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { accountLocation, refreshSession, resumePublication, session } from '../api/account'
import { listTags, publishVersion, publishWallpaper, type Tag, type Wallpaper } from '../api/client'

const { lang, wallpaper } = defineProps<{ lang: 'zh' | 'en'; wallpaper?: Wallpaper }>()
const zh = computed(() => lang === 'zh')
const allowed = computed(() => !wallpaper || session.value?.username === wallpaper.author)
const heading = computed(() => wallpaper
  ? (zh.value ? '发布新版本' : 'Publish a new version')
  : (zh.value ? '发布壁纸' : 'Publish wallpaper'))
const dialog = ref<HTMLDialogElement>()
const active = ref(false)
const busy = ref(false)
const title = ref('')
const description = ref('')
const maxTags = 5
const tags = ref<Tag[]>([])
const selectedTags = ref<string[]>([])
const tagState = ref<'loading' | 'ready' | 'failed'>('loading')
const tagRetry = ref(0)
const tagsValid = computed(() => tagState.value === 'ready'
  && selectedTags.value.length > 0 && selectedTags.value.length <= maxTags)
const version = ref('')
const notes = ref('')
const picker = ref<HTMLInputElement>()
const reading = ref(false)
const entries = ref<string[]>([])
const entry = ref('')
const fileError = ref('')
const error = ref('')
const route = useRoute()
const router = useRouter()

function nextVersion() {
  const current = wallpaper?.version
  if (!current) return '1.0.0'
  return current.replace(/\d+$/, patch => String(BigInt(patch) + 1n))
}

async function open() {
  if (!session.value) {
    await router.push(accountLocation('login', route, wallpaper ? 'update' : 'new'))
    return
  }
  if (!allowed.value) return
  title.value = description.value = notes.value = error.value = ''
  entry.value = fileError.value = ''
  entries.value = []
  reading.value = false
  selectedTags.value = [...(wallpaper?.tagKeys ?? [])]
  version.value = nextVersion()
  active.value = true
  await nextTick()
  dialog.value?.showModal()
}

watch([active, () => lang, tagRetry], async ([opened, language], _, onCleanup) => {
  if (!opened) return
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  tagState.value = 'loading'
  try {
    const available = await listTags(language, controller.signal)
    if (controller.signal.aborted) return
    tags.value = available
    selectedTags.value = selectedTags.value.filter(key => available.some(tag => tag.key === key))
    tagState.value = available.length ? 'ready' : 'failed'
  } catch {
    if (!controller.signal.aborted) tagState.value = 'failed'
  }
})

watch(resumePublication, requested => {
  if (!requested || (requested === 'update') !== !!wallpaper) return
  resumePublication.value = undefined
  if (session.value) open()
}, { immediate: true })

// The desktop client opens this URL in the user's own browser. Consume the
// intent once, after cookie lookup, without sending files or credentials.
watch([() => route.query.publish, session], async ([intent, user]) => {
  if (wallpaper || route.name !== 'home' || intent !== 'new' || user === undefined) return
  if (!user) {
    await router.replace(accountLocation('login', route, 'new'))
    return
  }
  const query = { ...route.query }
  delete query.publish
  if (!await router.replace({ name: 'home', query })) await open()
}, { immediate: true })

async function inspectFile() {
  entry.value = fileError.value = error.value = ''
  entries.value = []
  reading.value = false
  const file = picker.value?.files?.[0]
  if (!file) return
  const zip = /\.zip$/i.test(file.name)
  if ((!zip && !/\.html$/i.test(file.name)) || !file.size || file.size > (zip ? 20 : 1) * 1024 * 1024) {
    fileError.value = zh.value
      ? '请选择非空的 .html 文件（最多 1 MiB）或 .zip 文件（最多 20 MiB）。'
      : 'Choose a nonempty .html file up to 1 MiB or a .zip file up to 20 MiB.'
    return
  }
  // Ignore results if the user selects another file or closes the dialog.
  const current = () => picker.value?.files?.[0] === file
  reading.value = true
  try {
    if (!zip) {
      new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (current()) entry.value = file.name
      return
    }
    // Load the ZIP library only for projects. Never extract or run uploaded code.
    const { ZipReader, BlobReader } = await import('@zip.js/zip.js')
    const reader = new ZipReader(new BlobReader(file))
    const pages: string[] = []
    let files = 0
    let size = 0
    try {
      for await (const item of reader.getEntriesGenerator()) {
        if (!current()) return
        if (item.directory) continue
        size += item.uncompressedSize
        if (++files > 256 || size > 50 * 1024 * 1024 || item.uncompressedSize > 20 * 1024 * 1024) {
          fileError.value = zh.value
            ? '请只打包构建产物。最多 256 个文件，解压后单个不超过 20 MiB，合计不超过 50 MiB。'
            : 'Zip only your build output. Use up to 256 files, 20 MiB each and 50 MiB total uncompressed.'
          return
        }
        if (/\.html?$/i.test(item.filename) && !item.filename.split('/').some(part => part.startsWith('.') || part.toLowerCase() === 'node_modules')) {
          pages.push(item.filename)
        }
      }
    } finally {
      await reader.close()
    }
    if (!current()) return
    if (!pages.length) {
      fileError.value = zh.value ? 'ZIP 中没有 .html 或 .htm 入口文件。' : 'No .html or .htm entry was found in the ZIP.'
      return
    }
    entries.value = pages
    entry.value = pages.find(path => /^index\.html$/i.test(path))
      ?? pages.find(path => /\/index\.html$/i.test(path))
      ?? (pages.length === 1 ? pages[0] : '')
  } catch {
    if (current()) {
      fileError.value = zip
        ? (zh.value ? '无法读取 ZIP，请检查压缩包。' : 'Could not read this ZIP archive.')
        : (zh.value ? '无法按 UTF-8 读取这个文件。' : 'Could not read this file as UTF-8.')
    }
  } finally {
    if (current()) reading.value = false
  }
}

async function submit() {
  const file = picker.value?.files?.[0]
  if (busy.value || !allowed.value || !tagsValid.value || reading.value || fileError.value || !entry.value || !file) return
  if (!wallpaper && (!title.value.trim() || Array.from(title.value.trim()).length > 64)) {
    error.value = zh.value ? '请输入 1 到 64 个字符的标题。' : 'Enter a title of 1–64 characters.'
    return
  }
  if ([description.value, notes.value].some(text => Array.from(text.trim()).length > 400)) {
    error.value = zh.value ? '简介和发布说明各限 400 字。' : 'Use up to 400 characters per text field.'
    return
  }
  if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version.value)) {
    error.value = zh.value ? '请输入正式版本号，例如 1.0.0。' : 'Enter a release version such as 1.0.0.'
    return
  }
  busy.value = true
  try {
    const release = {
      version: version.value, notes: notes.value.trim(), tags: selectedTags.value.join(','),
      file, entry: entry.value,
    }
    const result = wallpaper
      ? await publishVersion(wallpaper.id, release)
      : await publishWallpaper({ title: title.value.trim(), description: description.value.trim(), ...release })
    const query = new URLSearchParams({ id: result.id })
    if (!zh.value) query.set('lang', 'en')
    location.assign(import.meta.env.BASE_URL + '?' + query)
  } catch (cause) {
    const code = (cause as { code?: string })?.code
    if (code === 'unauthorized') {
      await refreshSession()
      dialog.value?.close()
      if (!session.value) open()
    } else if (code === 'version_conflict') {
      error.value = zh.value ? '请使用高于当前版本的版本号。' : 'Choose a version newer than the current release.'
    } else if (code === 'quota_exceeded') {
      error.value = zh.value ? '已超出每个账号 100 MiB 的存储上限。' : 'This exceeds your 100 MiB storage quota.'
    } else if (code === 'upload_busy') {
      error.value = zh.value ? '服务器正在处理其他投稿，请稍后重试。' : 'Server busy. Retry in a moment.'
    } else if (code === 'invalid_publication') {
      error.value = zh.value ? '请检查壁纸信息、文件和入口路径。' : 'Check the wallpaper details, file and entry path.'
    } else if (code === 'forbidden') {
      error.value = zh.value ? '只有作者可以发布新版本。' : 'Only the author can publish updates.'
    } else {
      error.value = zh.value ? '未能发布，请稍后重试。' : 'Could not publish. Try again later.'
    }
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button
    v-if="allowed"
    type="button"
    :class="wallpaper ? 'publish-update' : 'publish-new'"
    :title="heading"
    :aria-label="heading"
    :disabled="session === undefined"
    @click="open"
  >
    <Upload :size="17" aria-hidden="true" />
    <span>{{ wallpaper ? heading : (zh ? '发布' : 'Publish') }}</span>
  </button>
  <Teleport to="body">
    <dialog
      v-if="active"
      ref="dialog"
      class="publish-dialog"
      aria-labelledby="publish-title"
      @cancel="busy && $event.preventDefault()"
      @close="active = false"
    >
      <button
        class="publish-close"
        type="button"
        :aria-label="zh ? '关闭' : 'Close'"
        :disabled="busy"
        @click="dialog?.close()"
      >
        <X :size="20" aria-hidden="true" />
      </button>
      <h2 id="publish-title">{{ heading }}</h2>
      <p v-if="wallpaper">{{ wallpaper.title }} · {{ wallpaper.version }}</p>
      <p v-else>{{ zh ? '发布后所有访客都可以下载你的作品。' : 'Anyone can download your published wallpaper.' }}</p>
      <form @submit.prevent="submit" @input="error = ''">
        <fieldset :disabled="busy">
          <div class="publish-fields">
            <label v-if="!wallpaper">
              {{ zh ? '标题' : 'Title' }}
              <input v-model="title" name="title" :placeholder="zh ? '最多 64 字' : 'Up to 64 characters'" required autofocus />
            </label>
            <label>
              {{ zh ? '版本号' : 'Version' }}
              <input v-model="version" name="version" placeholder="1.0.0" :autofocus="!!wallpaper" required />
            </label>
            <label v-if="!wallpaper">
              {{ zh ? '简介（选填）' : 'Description (optional)' }}
              <textarea v-model="description" name="description" rows="2" :placeholder="zh ? '最多 400 字' : 'Up to 400 characters'"></textarea>
            </label>
            <label>
              {{ zh ? '发布说明（选填）' : 'Release notes (optional)' }}
              <textarea v-model="notes" name="notes" rows="2" :placeholder="zh ? '最多 400 字' : 'Up to 400 characters'"></textarea>
            </label>
          </div>
          <fieldset class="publish-tags">
            <legend>
              {{ zh ? '壁纸标签' : 'Tags' }}
              <span>{{ zh ? `请选择 1 至 ${maxTags} 个` : `Choose 1–${maxTags}` }}</span>
              <span role="status">{{ zh ? '已选' : 'Selected' }} {{ selectedTags.length }}/{{ maxTags }}</span>
            </legend>
            <p v-if="tagState === 'loading'" role="status">{{ zh ? '正在加载标签…' : 'Loading tags…' }}</p>
            <p v-else-if="tagState === 'failed'" role="alert" class="publish-error">
              {{ zh ? '无法加载标签。' : 'Could not load tags.' }}
              <button type="button" @click="tagRetry++">{{ zh ? '重试' : 'Retry' }}</button>
            </p>
            <div v-else class="tag-options">
              <label v-for="tag in tags" :key="tag.key">
                <input
                  v-model="selectedTags"
                  type="checkbox"
                  name="tags"
                  :value="tag.key"
                  :disabled="selectedTags.length >= maxTags && !selectedTags.includes(tag.key)"
                />
                <span><Check :size="13" :stroke-width="3" aria-hidden="true" />{{ tag.label }}</span>
              </label>
            </div>
          </fieldset>
          <label>
            {{ zh ? '壁纸文件' : 'Wallpaper file' }}
            <input ref="picker" type="file" name="file" accept=".html,.zip" required aria-describedby="file-hint" @change="inspectFile" />
          </label>
          <small id="file-hint">
            {{ zh
              ? '单个 UTF-8 HTML 文件（最多 1 MiB）或 ZIP（最多 20 MiB）。请打包已构建的目录，包含入口页及其静态资源，保留相对路径。工坊不会执行构建。'
              : 'One UTF-8 HTML file (up to 1 MiB) or ZIP (up to 20 MiB). Zip your built directory with the entry page and assets, preserving relative paths. Workshop does not run builds.' }}
          </small>
          <p v-if="reading" role="status">{{ zh ? '正在读取文件…' : 'Reading file…' }}</p>
          <label v-if="entries.length">
            {{ zh ? '入口文件' : 'Entry page' }}
            <select v-model="entry" name="entry" required>
              <option disabled value="">{{ zh ? '选择入口文件' : 'Choose an entry page' }}</option>
              <option v-for="(path, index) in entries" :key="index" :value="path">{{ path }}</option>
            </select>
            <small v-if="entry">
              {{ zh ? '仅打包入口目录及子目录内支持的资源。请使用相对路径，移除密钥和私有文件。' : 'Only supported assets under the selected directory are included. Use relative paths and remove secrets and private files.' }}
            </small>
          </label>
          <p v-if="fileError || error" class="publish-error" role="alert">{{ fileError || error }}</p>
          <button type="submit" class="publish-submit" :disabled="!tagsValid || reading || !!fileError || !entry">
            {{ busy ? (zh ? '发布中…' : 'Publishing…') : heading }}
          </button>
        </fieldset>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.publish-new, .publish-update, .publish-close {
  display: inline-flex;
  gap: 7px;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  padding: 6px 13px;
  border-radius: 10px;
  font-size: 0.9rem;
  white-space: nowrap;
  font-weight: 700;
  color: var(--blue);
  background: var(--tint);
}
.publish-dialog {
  width: min(624px, 100% - 32px);
  max-height: calc(100dvh - 36px);
  margin: auto;
  padding: clamp(20px, 3vh, 28px) clamp(20px, 4vw, 30px);
  border-radius: 20px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 24px 80px #08162a30;
  overflow-wrap: anywhere;
}
.publish-dialog[open] {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
}
form {
  min-width: 0;
  overflow-y: auto;
  margin: 0 -10px -4px -4px;
  padding: 0 10px 4px 4px;
  overscroll-behavior: contain;
}
.publish-fields {
  display: grid;
  column-gap: 14px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.publish-dialog::backdrop {
  background: #0c193c65;
  backdrop-filter: blur(6px);
}
.publish-close {
  position: absolute;
  top: 14px;
  right: 14px;
  color: var(--muted);
  background: transparent;
  padding: 8px;
}
.publish-close:hover, .publish-new:hover, .publish-update:hover {
  background: var(--soft);
  color: var(--blue);
}
h2 {
  padding-right: 28px;
  font-size: 1.4rem;
  line-height: 1.25;
}
p, small {
  display: block;
  margin-top: 6px;
  color: var(--muted);
  font-size: 0.875rem;
}
fieldset {
  min-width: 0;
  padding: 0;
  border: 0;
}
label, .publish-tags {
  display: block;
  margin-top: 14px;
  font-size: 0.92rem;
  font-weight: 650;
}
input, textarea, select {
  display: block;
  width: 100%;
  margin-top: 4px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 400;
  resize: vertical;
}
select {
  background: var(--surface);
}
input:focus, textarea:focus, select:focus {
  outline: 2px solid var(--blue);
  outline-offset: 1px;
}
input[type=file] {
  padding: 6px;
}
.publish-tags legend {
  width: 100%;
  padding: 0;
}
.publish-tags legend span {
  font-size: 0.82rem;
  font-weight: 500;
  margin-left: 6px;
  color: var(--muted);
}
.publish-tags legend [role=status] {
  float: right;
  color: var(--blue);
}
.publish-tags button {
  color: var(--blue);
  text-decoration: underline;
}
.tag-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 7px;
}
.tag-options label {
  margin: 0;
  position: relative;
  font-size: 0.84rem;
  font-weight: 600;
}
.tag-options input {
  position: absolute;
  inset: 0;
  height: 100%;
  margin: 0;
  padding: 0;
  cursor: pointer;
  opacity: 0;
}
.tag-options span {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 3px 13px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--text);
  background: var(--paper);
  cursor: pointer;
}
.tag-options svg {
  display: none;
}
.tag-options input:checked + span, .tag-options label:hover input:enabled + span {
  border-color: var(--blue);
  color: var(--blue);
  background: var(--tint);
}
.tag-options input:checked + span {
  padding-inline: 5px;
  gap: 3px;
}
.tag-options input:checked + span svg {
  display: block;
}
.tag-options input:focus-visible + span {
  outline: 2px solid var(--blue);
  outline-offset: 1px;
}
.tag-options input:disabled {
  cursor: default;
}
.tag-options input:disabled + span {
  opacity: 0.55;
}
@media (prefers-reduced-motion: no-preference) {
  .tag-options span {
    transition: color 140ms, border-color 140ms, background-color 140ms, opacity 140ms;
  }
}
input::file-selector-button {
  cursor: pointer;
  padding: 6px 12px;
  margin-right: 10px;
  border-radius: 7px;
  border: 0;
  color: var(--blue);
  background: var(--tint);
  font: inherit;
  font-weight: 600;
}
.publish-error {
  color: light-dark(#b22828, #ffabab);
}
.publish-submit {
  width: 100%;
  margin-top: 20px;
  border-radius: 10px;
  padding: 10px;
  background: #1865cd;
  color: white;
  font-weight: 700;
}
.publish-submit:enabled:hover {
  background: #1253a9;
}
button:disabled {
  cursor: default;
  opacity: 0.65;
}
@media (max-width: 540px) {
  .publish-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 640px) {
  .publish-new {
    padding: 8px;
  }
  .publish-new span {
    display: none;
  }
}
</style>
