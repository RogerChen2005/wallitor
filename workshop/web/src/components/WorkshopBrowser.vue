<script setup lang="ts">
import { computed, defineAsyncComponent, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { accountLocation, session } from '../api/account'
import MyWorks from './MyWorks.vue'
import Gallery from './Gallery.vue'
import WorkshopHome from './WorkshopHome.vue'
const WallpaperDetail = defineAsyncComponent(() => import('./WallpaperDetail.vue'))
const AdminPanel = defineAsyncComponent(() => import('./AdminPanel.vue'))
const {lang} = defineProps<{lang:'zh'|'en'}>()
const zh = lang === 'zh'
const route = useRoute()
const id = computed(() => typeof route.query.id === 'string' ? route.query.id : '')
watchEffect(() => {
  const page = route.name === 'mine' ? (zh ? '我的作品' : 'My works') :
    route.name === 'admin' ? (zh ? '管理后台' : 'Administration') :
    route.name === 'all' ? (zh ? '全部壁纸' : 'All wallpapers') : (zh ? '创意工坊' : 'Workshop')
  if (!id.value) document.title = page + ' · Wallitor'
})
</script>
<template>
  <div class="workshop-page">
    <template v-if="route.name==='admin'">
      <AdminPanel v-if="session?.isAdmin" :lang="lang"/>
      <div v-else class="catalog-state" role="status">
        <p v-if="session === undefined">{{ zh?'正在验证身份…':'Checking access…' }}</p>
        <p v-else-if="session">{{ zh?'仅管理员可访问此页面。':'Administrator access required.' }}</p>
        <RouterLink v-else class="back" :to="accountLocation('login',route)">{{ zh?'登录管理员账号':'Sign in as administrator' }}</RouterLink>
      </div>
    </template>
    <MyWorks v-else-if="route.name==='mine' && (!session || !id)" :key="session?.username" :lang="lang"/>
    <WallpaperDetail v-else-if="id" :key="id" :id="id" :lang="lang"/>
    <Gallery v-else-if="route.name==='all'" :lang="lang"/>
    <WorkshopHome v-else :lang="lang"/>
  </div>
</template>
