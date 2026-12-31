<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowRight } from '@lucide/vue'
import WorkshopSpotlight from '../../../shared/WorkshopSpotlight.vue'
import { workshopHome, type WorkshopHome } from '../api/client'
import GalleryGrid from './GalleryGrid.vue'
import CatalogState from './CatalogState.vue'

const {lang} = defineProps<{lang:'zh'|'en'}>()
const zh = lang === 'zh'
const route = useRoute()
const data = ref<WorkshopHome>()
const error = ref<'offline'>()
const request = new AbortController()
async function load(){
  error.value = undefined
  try {data.value = await workshopHome(lang, request.signal)}
  catch {if (!request.signal.aborted) error.value='offline'}
}
load()
onUnmounted(()=>request.abort())
const detail = (id:string) => ({name:'home',query:{lang:route.query.lang, id}})
</script>

<template>
  <CatalogState v-if="!data?.latest.length" :lang="lang" :error="error" :empty="!!data" :loading="!data&&!error" @retry="load"/>
  <template v-else>
    <WorkshopSpotlight :data="data" :lang="lang" :detail="detail" />
    <section class="latest">
      <div class="section-heading">
        <h2>{{ zh?'最新投稿':'Latest submissions' }}</h2>
        <RouterLink :to="{name:'all',query:{lang:route.query.lang}}">{{ zh?'查看全部':'View all' }}<ArrowRight :size="16"/></RouterLink>
      </div>
      <GalleryGrid :items="data.latest" :lang="lang"/>
    </section>
  </template>
</template>
