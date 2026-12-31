<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Images } from '@lucide/vue'
import { myWallpapers, type Wallpaper } from '../api/client'
import { accountLocation, refreshSession, session } from '../api/account'
import GalleryGrid from './GalleryGrid.vue'
import CatalogState from './CatalogState.vue'

const { lang } = defineProps<{lang: 'zh' | 'en'}>()
const zh = lang === 'zh'
const route = useRoute()
const items = ref<Wallpaper[]>([])
const next = ref<string>()
const error = ref<'offline'>()
const loading = ref(false)
const request = new AbortController()
async function load() {
  if (!session.value || loading.value) return
  loading.value = true
  error.value = undefined
  try {
    const page = await myWallpapers(lang, next.value, request.signal)
    if (request.signal.aborted) return
    items.value.push(...page.items)
    next.value = page.nextCursor ?? undefined
  } catch (cause) {
    if (request.signal.aborted) return
    if ((cause as {status?:number}).status === 401) await refreshSession()
    error.value = 'offline'
  } finally {
    loading.value = false
  }
}
// The parent keys this page by session identity. Never reuse a previous account's list.
load()
onUnmounted(() => request.abort())
</script>
<template>
  <section class="my-works">
    <h1>{{ zh ? '我的作品' : 'My works' }}</h1>
    <div v-if="!session" class="catalog-state">
      <p v-if="session === undefined">{{ zh ? '正在加载…' : 'Loading…' }}</p>
      <RouterLink v-else class="back" :to="accountLocation('login',route)">
        {{ zh ? '登录后查看你的作品' : 'Sign in to see your works' }}
      </RouterLink>
    </div>
    <template v-else>
      <p v-if="items.length" class="hint">{{ zh ? '打开已发布的作品，即可上传新版本。' : 'Open a published wallpaper to upload a new version.' }}</p>
      <GalleryGrid v-if="items.length" :items="items" :lang="lang"/>
      <CatalogState :lang="lang" :error="error" :loading="loading" @retry="load">
        <template v-if="!items.length">
          <Images :size="36"/>
          <p>{{ zh ? '还没有公开作品。点击右上角的「发布」，上传你的第一张壁纸。' : 'No public works yet. Use Publish to upload your first wallpaper.' }}</p>
        </template>
        <button v-else-if="next" @click="load">{{ zh ? '加载更多' : 'Load more' }}</button>
      </CatalogState>
    </template>
  </section>
</template>
<style scoped>
.hint { margin: 10px 0 28px; color:var(--muted) }
</style>
