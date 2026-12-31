<script setup lang="ts">
import {computed, onUnmounted, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import TagFilter from '../../../shared/TagFilter.vue'
import {X} from '@lucide/vue'
import {listTags,listWallpapers,type Wallpaper,type Tag} from '../api/client'
import CatalogState from './CatalogState.vue'
import GalleryGrid from './GalleryGrid.vue'

const {lang} = defineProps<{lang:'zh'|'en'}>()
const zh = lang === 'zh'
const route = useRoute()
const router = useRouter()
const query = computed(() => typeof route.query.q === 'string' ? route.query.q.trim() : '')
const tag = computed(() => typeof route.query.tag === 'string' ? route.query.tag : '')
const filter = (tag?:string, q = query.value) => ({name:'all',query:{lang:route.query.lang, tag, q:q || undefined}})
const tags = ref<Tag[]>([])
const items = ref<Wallpaper[]>([])
const loading = ref(false)
const next = ref<string>()
const error = ref<'invalid'|'offline'>()
let pending: AbortController | undefined
async function load(cursor?:string) {
  pending?.abort()
  pending = new AbortController()
  const {signal} = pending
  loading.value = true
  error.value = undefined
  if(!cursor){items.value=[]; next.value=undefined}
  try {
    const [page,filters] = await Promise.all([
      listWallpapers({query:query.value||undefined,lang,tag:tag.value||undefined,cursor,limit:24},signal),
      tags.value.length ? tags.value : listTags(lang,signal)
    ])
    if (signal.aborted) return
    tags.value = filters
    items.value = cursor ? items.value.concat(page.items) : page.items
    next.value = page.nextCursor ?? undefined
  } catch(e) {
    if (!signal.aborted) error.value = (e as {status?:number}).status===400?'invalid':'offline'
  } finally {
    if (!signal.aborted) loading.value=false
  }
}
watch([tag,query],()=>load(),{immediate:true})
onUnmounted(()=>pending?.abort())
</script>
<template>
  <div class="all-heading">
    <h1>{{ zh?'全部壁纸':'All wallpapers' }}</h1>
    <RouterLink v-if="query" :to="filter(tag||undefined,'')" class="keyword" :aria-label="zh?'清除关键词':'Clear keywords'">
      {{ query }} <X :size="16"/>
    </RouterLink>
  </div>
  <TagFilter :tags="tags" :selected="tag" :lang="lang" @select="key => router.push(filter(key || undefined))"/>
  <GalleryGrid v-if="items.length" :items="items" :lang="lang"/>
  <CatalogState :lang="lang" :loading="loading" :empty="!items.length" :filtered="!!(query||tag)" :error="error"
    @retry="load(next)" @clear="router.push(filter(undefined,''))">
    <button v-if="next" type="button" @click="load(next)">{{ zh?'加载更多':'Load more' }}</button>
  </CatalogState>
</template>
