<script setup lang="ts">
import { computed, ref, watchEffect, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Languages, Sun, Moon, ArrowUpRight, Shield } from '@lucide/vue'
import logo from '../../../wallitor-gui/src/assets/logo.svg'
import { session, refreshSession } from './api/account'
import AccountMenu from './components/AccountMenu.vue'
import PublishDialog from './components/PublishDialog.vue'
import HeaderSearch from './components/HeaderSearch.vue'

const { lang } = defineProps<{lang:'zh'|'en'}>()
const zh = lang === 'zh'
const route = useRoute()
onMounted(refreshSession)
const router = useRouter()
const language = zh ? {} : { lang }
const other = computed(() => router.resolve({
  path: route.path, query: { ...route.query, lang: zh ? 'en' : undefined }
}).href)
const docs = (import.meta.env.DEV ? 'https://wallitor.cast1e.top' : '') + (zh ? '/docs/' : '/en/docs/')
const dark = ref(matchMedia('(prefers-color-scheme:dark)').matches)
try {
  const saved = localStorage.getItem('starlight-theme')
  if (saved === 'light' || saved === 'dark') dark.value = saved === 'dark'
} catch {}
watchEffect(() => { document.documentElement.dataset.theme = dark.value ? 'dark' : 'light' })
function switchTheme() {
  dark.value = !dark.value
  try { localStorage.setItem('starlight-theme', dark.value ? 'dark' : 'light') } catch {}
}
</script>
<template>
  <header v-if="!route.meta.account" class="workshop-header">
    <div class="site-head">
      <RouterLink class="brand" :to="{name:'home', query:language}" aria-label="Wallitor">
        <img :src="logo" alt="" width="33" height="33" />Wallitor
      </RouterLink>
      <nav class="page-nav" :aria-label="zh ? '创意工坊' : 'Workshop'">
        <RouterLink class="nav-home" :to="{name:'home',query:language}">{{ zh ? '首页' : 'Home' }}</RouterLink>
        <RouterLink class="nav-all" :to="{name:'all',query:language}">{{ zh ? '全部壁纸' : 'Browse all' }}</RouterLink>
        <RouterLink v-if="session" class="nav-mine" :to="{name:'mine',query:language}">{{ zh ? '我的作品' : 'My works' }}</RouterLink>
        <a class="docs" :href="docs">{{ zh ? '文档' : 'Docs' }}<ArrowUpRight :size="14"/></a>
        <RouterLink v-if="session?.isAdmin" class="nav-admin" :to="{name:'admin',query:language}">
          <Shield :size="16"/>{{ zh ? '管理' : 'Admin' }}
        </RouterLink>
      </nav>
      <HeaderSearch :lang="lang" />
      <div class="options">
        <a class="locale" :href="other" :aria-label="zh ? 'English' : '中文'">
          <Languages :size="19" /><span>{{ zh ? 'EN' : '中' }}</span>
        </a>
        <button class="theme" :aria-label="zh ? '切换明暗主题' : 'Toggle theme'" @click="switchTheme">
          <Sun v-if="dark" :size="19" /><Moon v-else :size="19" />
        </button>
        <PublishDialog :lang="lang" />
        <AccountMenu :lang="lang" />
      </div>
    </div>
  </header>
  <main id="main" :class="{'account-main':route.meta.account}">
    <RouterView v-slot="{Component, route: current}">
      <Transition name="page" mode="out-in" appear>
        <component :is="Component" :key="current.path + (current.query.id || '')" :lang="lang" />
      </Transition>
    </RouterView>
  </main>
</template>
