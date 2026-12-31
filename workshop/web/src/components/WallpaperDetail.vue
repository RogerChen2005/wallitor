<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowLeft, Check, ExternalLink, Link2, ShieldCheck } from '@lucide/vue'
import { channels } from '../../../../skills/wallitor/schema.json'
import { permissionsEn, permissionsZh } from '../../../../wallitor-gui/src/i18n/permissions'
import { getWallpaper, listVersions, type Wallpaper, type Release } from '../api/client'
import ReviewPanel from './ReviewPanel.vue'
import PublishDialog from './PublishDialog.vue'
import CatalogState from './CatalogState.vue'

const { lang, id } = defineProps<{lang: 'zh' | 'en', id: string}>()
const route = useRoute()
const zh = lang === 'zh'
const translations: Record<string, string> = zh ? permissionsZh : permissionsEn
const permissions = Object.fromEntries(channels.map(c => [c.key, translations[c.label ?? '']]))
const back = {path:route.path, query:{...route.query,id:undefined}}
const detail = ref<Wallpaper>()
const copied = ref(false)
const opened = ref(false)
function appLink(version?: string) {
  const work = 'wallitor://workshop/' + encodeURIComponent(id)
  return version ? work + '?version=' + encodeURIComponent(version) : work
}
const copyFailed = ref(false)
const shareUrl = location.origin + import.meta.env.BASE_URL + '?id=' + encodeURIComponent(id ?? '')
let copyTimer: number | undefined
async function copyLink() {
  try {
    // A stable work ID keeps the link valid after a new release. Omit private search text.
    await navigator.clipboard.writeText(shareUrl)
    copied.value = true
    copyFailed.value = false
    window.clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => { copied.value = false }, 2200)
  } catch {
    copyFailed.value = true
  }
}
const versions = ref<Release[]>()
const historyFailed = ref(false)
async function showHistory(event: Event) {
  if (!(event.target as HTMLDetailsElement).open || !id || versions.value) return
  historyFailed.value = false
  try { versions.value = await listVersions(id) } catch { historyFailed.value = true }
}

const request = new AbortController()
const error = ref<'missing'|'offline'>()
async function load() {
  error.value = undefined
  try {
    const work = await getWallpaper(id, lang, request.signal)
    if (request.signal.aborted) return
    detail.value = work
    document.title = work.title + ' · Wallitor'
  } catch (e) {
    error.value = [400,404].includes((e as {status:number}).status) ? 'missing' : 'offline'
  }
}
load()
onUnmounted(() => {
  request.abort()
  window.clearTimeout(copyTimer)
})
</script>

<template>
  <RouterLink class="back" :to="back">
    <ArrowLeft :size="18" />
    {{ route.name === 'mine' ? (zh?'我的作品':'My works') : route.query.q || route.query.tag ? (zh ? '返回搜索结果' : 'Back to results') : (zh ? '返回工坊' : 'Back to workshop') }}
  </RouterLink>
  <CatalogState v-if="!detail" :lang="lang" :error="error" :loading="!error" @retry="load" />
  <article v-if="detail" class="work-detail">
    <div>
      <img :src="detail.coverUrl" alt="" width="960" height="540" />
      <div class="download-row">
        <a v-if="detail.downloadUrl" class="download-current" :href="appLink()" @click="opened=true">
          <ExternalLink :size="18" />{{ zh ? '在 Wallitor 中打开' : 'Open in Wallitor' }}
        </a>
        <button class="share-work" @click="copyLink" aria-live="polite">
          <Check v-if="copied" :size="17" /><Link2 v-else :size="17" />
          {{ copied ? (zh ? '链接已复制' : 'Link copied') : (zh ? '复制工坊链接' : 'Copy workshop link') }}
        </button>
        <PublishDialog :lang="lang" :wallpaper="detail" />
      </div>
      <p v-if="detail.downloadUrl" class="open-help" role="status">
        {{ opened
          ? (zh ? '没有打开？请安装支持工坊的 Windows 版本，或复制工坊链接到客户端的「添加壁纸」。'
            : 'Didn’t open? Install a Workshop-enabled Windows build or paste the link in Add wallpaper.')
          : (zh ? '在客户端确认权限后下载，无需登录。' : 'Review permissions and download in the app. No sign-in needed.') }}
      </p>
      <input v-if="copyFailed" class="share-url" :value="shareUrl" readonly
        :aria-label="zh ? '工坊链接' : 'Workshop link'" @focus="($event.target as HTMLInputElement).select()" />
      <p v-if="detail.author !== 'Wallitor'" class="community-note">
        {{ zh ? '社区投稿，未经人工审核。请仅在 Wallitor 中导入可信作品，并核对权限。' : 'Unreviewed community upload. Import only trusted works in Wallitor and check permissions.' }}
      </p>
      <details v-if="detail.downloadUrl" class="version-history" @toggle="showHistory">
        <summary>{{ zh ? '版本历史' : 'Version history' }}</summary>
        <p v-if="historyFailed">{{ zh ? '加载失败，请重新展开。' : 'Could not load. Reopen to retry.' }}</p>
        <p v-else-if="!versions">{{ zh ? '正在加载…' : 'Loading…' }}</p>
        <div v-for="release in versions" :key="release.version">
          <a :href="appLink(release.version)" @click="opened=true">
            <ExternalLink :size="15"/> v{{ release.version }} · {{ zh ? '在 Wallitor 中打开' : 'Open in Wallitor' }}
          </a>
          <span>{{ release.notes }}</span>
        </div>
      </details>
    </div>
    <div>
      <h1>{{ detail.title }}</h1>
      <p class="byline">{{ detail.author }}</p>
      <p>{{ detail.description }}</p>
      <div v-if="detail.tags.length" class="tags">
        <RouterLink v-for="(tag,i) in detail.tags" :key="tag"
          :to="{name:'all',query:{tag:detail.tagKeys[i],lang:route.query.lang}}">#{{ tag }}</RouterLink>
      </div>
      <dl>
        <dt>{{ zh ? '累计下载' : 'Downloads' }}</dt>
        <dd>{{ detail.downloads.toLocaleString() }}</dd>
        <dt>{{ zh ? '壁纸类型' : 'Type' }}</dt>
        <dd>{{ detail.mediaType === 'html' ? 'HTML' : zh ? '视频' : 'Video' }}</dd>
        <dt>{{ zh ? '作品版本' : 'Version' }}</dt>
        <dd>{{ detail.version }}</dd>
        <dt>{{ zh ? '最低客户端版本' : 'Requires' }}</dt>
        <dd>Wallitor {{ detail.minAppVersion }}</dd>
      </dl>
      <section>
        <h2>
          <ShieldCheck :size="18" aria-hidden="true" />{{
            zh ? '声明的数据权限' : 'Declared data access'
          }}
        </h2>
        <ul v-if="detail.permissions.length">
          <li v-for="key in detail.permissions" :key="key" :title="key">
            {{ permissions[key] ?? key }}
          </li>
        </ul>
        <p v-if="detail.permissions.length">
          {{
            zh
              ? '导入时默认开启。应用前可在「个性化 → 数据权限」中关闭。'
              : 'Enabled on import. Turn off access in Personalize → Data permissions before applying.'
          }}
        </p>
        <p v-else>{{ zh ? '未声明可选数据权限。' : 'No optional data requested.' }}</p>
      </section>
    </div>
  </article>
  <ReviewPanel v-if="detail" :id="detail.id" :lang="lang" />
</template>
