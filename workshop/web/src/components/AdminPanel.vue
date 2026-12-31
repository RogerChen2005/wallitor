<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  ChartColumn, ChevronLeft, ChevronRight, Download, HardDrive, Image, Mail,
  RefreshCw, RotateCcw, Search, Star, Trash2, Users
} from '@lucide/vue'
import {
  adminStats, adminWallpapers, removeWallpaper, restoreWallpaper, type AdminStats, type AdminWork
} from '../api/client'
import { refreshSession } from '../api/account'
import SmtpPanel from './SmtpPanel.vue'

const { lang } = defineProps<{ lang: 'zh' | 'en' }>()
const zh = computed(() => lang === 'zh')
const smtp = ref(false)
const stats = ref<AdminStats>()
const statsError = ref(false)
const works = ref<AdminWork[]>([])
const search = ref('')
const loading = ref(false)
const listError = ref(false)
const next = ref<string>()
const cursors = ref<string[]>([])
const selected = ref<AdminWork>()
const saving = ref(false)
const dialog = ref<HTMLDialogElement>()
const error = ref('')
const notice = ref('')
let revision = 0
let statsRevision = 0
let timer: number | undefined

function format(value: number) { return value.toLocaleString(zh.value ? 'zh-CN' : 'en-US') }
function bytes(value: number) {
  const unit = value >= 2 ** 30 ? 3 : value >= 2 ** 20 ? 2 : value >= 1024 ? 1 : 0
  return format(Math.round(value / 1024 ** unit * 10) / 10) + ' ' + ['B', 'KiB', 'MiB', 'GiB'][unit]
}

const metrics = computed(() => {
  const s = stats.value
  if (!s) return []
  return [
    [Users, zh.value ? '注册用户' : 'Accounts', format(s.users)],
    [Image, zh.value ? '已发布' : 'Published', format(s.published)],
    [Trash2, zh.value ? '已删除' : 'Removed', format(s.removed)],
    [Star, zh.value ? '评分次数' : 'Ratings', format(s.reviews)],
    [Download, zh.value ? '累计下载' : 'Downloads', format(s.downloads)],
    [HardDrive, zh.value ? '作品存储' : 'File storage', bytes(s.storageBytes)]
  ] as const
})
const peak = computed(() => Math.max(1, ...(stats.value?.days.map(day => day.downloads) ?? [])))

function handleFailure(cause: unknown) {
  const status = (cause as { status?: number })?.status
  if (status === 401 || status === 403) void refreshSession()
}

async function loadStats() {
  const request = ++statsRevision
  statsError.value = false
  try {
    const result = await adminStats()
    if (request === statsRevision) stats.value = result
  } catch (cause) {
    if (request !== statsRevision) return
    statsError.value = true
    handleFailure(cause)
  }
}

async function loadWorks() {
  window.clearTimeout(timer)
  const request = ++revision
  listError.value = false
  loading.value = true
  try {
    const page = await adminWallpapers({ query: search.value.trim() || undefined, cursor: cursors.value.at(-1), limit: 12 })
    if (request !== revision) return
    works.value = page.items
    next.value = page.nextCursor ?? undefined
  } catch (cause) {
    if (request !== revision) return
    listError.value = true
    handleFailure(cause)
  } finally {
    if (request === revision) loading.value = false
  }
}

function reload() {
  loadStats()
  loadWorks()
}
function changePage(forward: boolean) {
  if (forward && next.value) cursors.value.push(next.value)
  else if (!forward) cursors.value.pop()
  loadWorks()
}
function confirmRemoval(work: AdminWork) {
  selected.value = work
  error.value = notice.value = ''
  dialog.value?.showModal()
}

function finishConfirmation() {
  // A second dialog may have opened while the browser queued the previous close event.
  if (dialog.value?.open) return
  selected.value = undefined
  error.value = ''
}

async function moderate(work: AdminWork) {
  if (saving.value) return
  saving.value = true
  error.value = notice.value = ''
  try {
    if (work.removed) await restoreWallpaper(work.id)
    else await removeWallpaper(work.id)
    work.removed = !work.removed
    dialog.value?.close()
    notice.value = work.removed
      ? (zh.value ? '已删除「' + work.title + '」' : 'Removed “' + work.title + '”')
      : (zh.value ? '已恢复「' + work.title + '」' : 'Restored “' + work.title + '”')
    await loadStats()
  } catch (cause) {
    error.value = zh.value ? '操作失败，请刷新后重试。' : 'Could not save this change. Refresh and retry.'
    handleFailure(cause)
  } finally {
    saving.value = false
  }
}

watch(search, () => {
  revision++
  cursors.value = []
  notice.value = error.value = ''
  loading.value = true
  window.clearTimeout(timer)
  timer = window.setTimeout(loadWorks, 250)
})
onMounted(reload)
onUnmounted(() => {
  revision++
  statsRevision++
  window.clearTimeout(timer)
})
</script>

<template>
  <div class="admin-panel">
    <div class="admin-head">
      <h1>{{ zh ? '工坊管理' : 'Workshop admin' }}</h1>
      <div class="admin-tabs">
        <button type="button" :aria-pressed="!smtp" @click="smtp = false">
          <ChartColumn :size="17" /> {{ zh ? '数据与作品' : 'Overview' }}
        </button>
        <button type="button" class="admin-smtp-tab" :aria-pressed="smtp" @click="smtp = true">
          <Mail :size="17" /> {{ zh ? '邮件配置' : 'Email settings' }}
        </button>
      </div>
    </div>
    <SmtpPanel v-if="smtp" :lang="lang" />
    <section v-else class="overview">
      <div v-if="statsError" class="admin-state" role="alert">
        {{ zh ? '未能读取统计。' : 'Could not load statistics.' }}
        <button type="button" @click="loadStats">{{ zh ? '重试' : 'Retry' }}</button>
      </div>
      <div v-else-if="stats" class="admin-stats">
        <dl>
          <div v-for="[icon, label, value] in metrics" :key="label">
            <dt><component :is="icon" :size="17" aria-hidden="true" />{{ label }}</dt>
            <dd>{{ value }}</dd>
          </div>
        </dl>
        <figure>
          <figcaption>
            <div>
              <strong>{{ zh ? '近 7 天下载量' : 'Downloads over 7 days' }}</strong>
              <small>{{ zh ? '北京时间' : 'UTC+8' }}</small>
            </div>
            <span>{{ zh ? '今天' : 'Today' }} <b>{{ format(stats.todayDownloads) }}</b></span>
          </figcaption>
          <ol>
            <li v-for="day in stats.days" :key="day.date" :title="day.date">
              <div class="plot">
                <span>{{ format(day.downloads) }}</span>
                <i :style="{ height: (day.downloads / peak * 70) + '%' }" />
              </div>
              <time :datetime="day.date">{{ day.date.slice(5).replace('-', '/') }}</time>
            </li>
          </ol>
        </figure>
      </div>
      <p v-else class="admin-state" role="status">{{ zh ? '正在读取统计…' : 'Loading statistics…' }}</p>
      <div class="admin-tools">
        <h2>{{ zh ? '作品管理' : 'Wallpapers' }}</h2>
        <form class="admin-search" role="search" @submit.prevent="loadWorks">
          <Search :size="18" />
          <input v-model="search" type="search" :disabled="saving" maxlength="80" autocomplete="off"
            :placeholder="zh ? '搜索作品或作者' : 'Find a work or author'"
            :aria-label="zh ? '搜索作品或作者' : 'Find a work or author'" />
        </form>
        <button type="button" class="reload" :disabled="saving || loading" @click="reload"
          :aria-label="zh ? '刷新' : 'Refresh'" :title="zh ? '刷新' : 'Refresh'">
          <RefreshCw :size="18" :class="{ spin: loading }" />
        </button>
      </div>
      <p v-if="error && !selected" role="alert" class="admin-error">{{ error }}</p>
      <p v-if="notice" role="status" class="admin-notice">{{ notice }}</p>
      <div v-if="listError" class="admin-state" role="alert">
        {{ zh ? '未能读取作品。' : 'Could not load wallpapers.' }}
        <button type="button" @click="loadWorks">{{ zh ? '重试' : 'Retry' }}</button>
      </div>
      <p v-else-if="loading" class="admin-state" role="status">{{ zh ? '正在读取作品…' : 'Loading wallpapers…' }}</p>
      <p v-else-if="!works.length" class="admin-state">{{ zh ? '没有找到作品。' : 'No wallpapers found.' }}</p>
      <ul v-else class="admin-list">
        <li v-for="work in works" :key="work.id" class="admin-row" :data-id="work.id">
          <img :src="work.coverUrl" loading="lazy" alt="" width="100" height="56" />
          <div class="work">
            <strong>{{ work.title }}</strong>
            <small>{{ work.author }} · v{{ work.version }}</small>
          </div>
          <span class="download-total"><Download :size="15" /> {{ format(work.downloads) }}</span>
          <span class="visibility" :class="{ removed: work.removed }">
            {{ work.removed ? (zh ? '已删除' : 'Removed') : (zh ? '已发布' : 'Published') }}
          </span>
          <button v-if="work.removed" class="admin-restore" type="button" :disabled="saving" @click="moderate(work)">
            <RotateCcw :size="16" /> {{ zh ? '恢复' : 'Restore' }}
          </button>
          <button v-else type="button" class="admin-remove" :disabled="saving" @click="confirmRemoval(work)">
            <Trash2 :size="16" /> {{ zh ? '删除' : 'Remove' }}
          </button>
        </li>
      </ul>
      <div v-if="cursors.length || next" class="admin-paging">
        <button type="button" :disabled="!cursors.length || loading || saving" @click="changePage(false)">
          <ChevronLeft :size="18" /> {{ zh ? '上一页' : 'Previous' }}
        </button>
        <span>{{ cursors.length + 1 }}</span>
        <button type="button" class="admin-next" :disabled="!next || loading || saving" @click="changePage(true)">
          {{ zh ? '下一页' : 'Next' }} <ChevronRight :size="18" />
        </button>
      </div>
    </section>
    <Teleport to="body">
      <dialog ref="dialog" aria-labelledby="remove-title" aria-describedby="remove-note"
        @cancel="saving && $event.preventDefault()" @close="finishConfirmation">
        <h2 id="remove-title">{{ zh ? '删除「' + selected?.title + '」？' : 'Remove “' + selected?.title + '”?' }}</h2>
        <p id="remove-note">
          {{ zh ? '所有版本将停止公开展示和下载。文件、评分与评论会保留，可在此页恢复。'
            : 'All versions will be hidden and unavailable for download. Files, ratings and comments are kept and can be restored here.' }}
        </p>
        <p v-if="error" role="alert" class="admin-error">{{ error }}</p>
        <div>
          <button type="button" :disabled="saving" autofocus @click="dialog?.close()">{{ zh ? '取消' : 'Cancel' }}</button>
          <button type="button" class="admin-confirm-delete" :disabled="saving" @click="selected && moderate(selected)">
            {{ zh ? '确认删除' : 'Confirm removal' }}
          </button>
        </div>
      </dialog>
    </Teleport>
  </div>
</template>

<style scoped>
.admin-panel, dialog { --danger: light-dark(#b53237, #ffaca8); font-variant-numeric: tabular-nums }
.admin-head, .admin-tabs, .admin-tools, .admin-search, figcaption, dt, button, .download-total,
.admin-paging, .admin-state, dialog div { display:flex; align-items:center; gap:8px }
.admin-head, figcaption { justify-content:space-between; gap:16px; flex-wrap:wrap }
.admin-head { margin-bottom:30px }
.admin-tabs { gap:4px; padding:4px; background:var(--soft); border-radius:13px }
button { padding:8px 13px; border-radius:10px; color:var(--text); font-weight:650; font-size:.91rem }
button:disabled { cursor:default; opacity:.5 }
button:enabled:hover { background:var(--soft); color:var(--blue) }
.admin-tabs button[aria-pressed=true] { color:var(--blue); background:var(--paper); box-shadow:0 2px 4px #0c18370d }
.admin-stats { display:grid; grid-template-columns:1.15fr 1fr; gap:20px }
dl, figure { border:1px solid var(--line); border-radius:18px; padding:clamp(18px,2vw,30px) }
dl { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:24px 16px; background:var(--surface) }
dt, small, .download-total, figcaption span, time { font-size:.85rem; color:var(--muted) }
dt svg { color:var(--blue) }
dd { font-size:clamp(1.3rem,2vw,1.8rem); letter-spacing:-.035em; font-weight:750; margin-top:6px }
figcaption small { margin-left:8px; font-weight:400 }
figcaption b { margin-left:4px; color:var(--ink); font-size:1.05rem }
ol, ul { padding:0; list-style:none }
ol { display:flex; margin-top:10px; gap:4px }
ol li { flex:1; min-width:0; text-align:center; font-size:.83rem }
.plot { height:112px; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:3px }
.plot i { display:block; width:56%; min-height:2px; border-radius:5px 5px 0 0; background:color-mix(in srgb, var(--blue) 44%, var(--tint)); transform-origin:bottom }
ol li:last-child i { background:var(--blue) }
time { display:block; padding-top:6px; font-size:.77rem }
.admin-tools { margin:34px 0 15px; flex-wrap:wrap }
h2 { font-size:1.28rem; margin-right:auto }
.admin-search { background:var(--surface); border:1px solid var(--line); border-radius:11px; padding:0 12px; width:min(340px, 56%); color:var(--muted) }
.admin-search input { flex:1; min-width:0; height:42px; color:var(--ink); background:transparent; border:none }
.admin-search input::placeholder { color:var(--muted) }
#main .admin-search input:focus { outline:none }
.admin-search:focus-within { border-color:var(--blue); box-shadow:0 0 0 3px var(--tint) }
.reload { padding:12px }
.admin-list { border-block:1px solid var(--line) }
.admin-row { display:grid; grid-template-columns:auto minmax(0,1fr) minmax(90px,max-content) minmax(100px,max-content) max-content; padding:14px 0; gap:20px; align-items:center }
.admin-row + .admin-row { border-top:1px solid var(--line) }
.admin-row img { border-radius:9px; object-fit:cover; background:var(--soft) }
.work strong, .work small { display:block }
.visibility { border-radius:7px; background:var(--tint); color:var(--blue); font-size:.8rem; padding:3px 9px; width:fit-content }
.visibility.removed { background:var(--soft); color:var(--muted) }
.admin-row button, .visibility { white-space:nowrap }
.admin-row button { justify-self:end; min-width:7.25em; justify-content:center }
.admin-row button svg { flex:none }
.admin-remove, .admin-error { color:var(--danger) }
.admin-remove:enabled:hover { color:var(--danger); background:color-mix(in srgb,var(--danger) 10%, transparent) }
.admin-restore, .admin-notice, .admin-state button { color:var(--blue) }
.admin-notice, .admin-error { padding:.6rem 0 }
.admin-paging, .admin-state { justify-content:center; margin-top:24px; color:var(--muted) }
dialog { margin:auto; color:var(--ink); background:var(--paper); border:1px solid var(--line); border-radius:18px; padding:26px; width:min(420px, 100% - 32px); overflow-wrap:anywhere }
dialog::backdrop { background:#101c3970; backdrop-filter:blur(5px) }
dialog p { margin-block:12px 22px; color:var(--muted) }
dialog div { justify-content:flex-end; flex-wrap:wrap }
.admin-confirm-delete, .admin-confirm-delete:enabled:hover { color:#fff; background:#b53237 }
@media(max-width:900px) { .admin-stats {grid-template-columns:1fr} }
@media(max-width:700px) {
  .admin-row {grid-template-columns:76px minmax(0,1fr) auto; gap:6px 12px}
  .admin-row img {width:76px; height:48px}
  .visibility {grid-column:2}
  .download-total {grid-column:1; grid-row:2}
  .admin-row button {padding:8px; min-width:0; grid-column:3; grid-row:1 / 3}
  .admin-tools h2 {width:100%}
  .admin-search {flex:1; min-width:0}
}
@media(max-width:520px) {
  dl {grid-template-columns:repeat(2,minmax(0,1fr))}
  dt {font-size:.8rem; gap:6px}
  figure {padding-inline:9px}
  time {font-size:.69rem}
  .admin-tabs button {font-size:.84rem; padding-inline:9px}
}
@media(max-width:400px) {
  .admin-row {grid-template-columns:76px minmax(0,1fr) max-content; column-gap:8px}
  .admin-row .work {grid-column:2 / -1}
  .admin-row button {grid-row:2; padding:6px 3px; gap:5px}
  .visibility {padding-inline:6px}
}
@media(prefers-reduced-motion:no-preference) {
  .plot i {animation:rise .4s cubic-bezier(.2,.85,.4,1)}
  .overview, dialog[open] {animation:appear .22s ease-out}
  button {transition:background .16s ease,color .16s ease}
  .spin {animation:rotate 1s linear infinite}
  @keyframes rise {from {transform:scaleY(0)}}
  @keyframes appear {from {opacity:0;transform:translateY(6px)}}
  @keyframes rotate {to {transform:rotate(360deg)}}
}
</style>
