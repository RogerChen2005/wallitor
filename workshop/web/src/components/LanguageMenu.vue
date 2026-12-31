<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { Check, Languages } from '@lucide/vue'
import HeaderMenu from './HeaderMenu.vue'

const { lang } = defineProps<{ lang: 'zh' | 'en' }>()
const route = useRoute()
const router = useRouter()
const languages = [
  { code: 'zh', name: '简体中文' },
  { code: 'en', name: 'English' }
]

// The app reads its locale on startup. Keep the current view, filters and return path.
function href(code: string) {
  return router.resolve({
    path: route.path, query: { ...route.query, lang: code === 'en' ? code : undefined }, hash: route.hash
  }).href
}
</script>

<template>
  <HeaderMenu class="locale" :label="lang === 'zh' ? '选择语言' : 'Select language'">
    <template #trigger><Languages :size="19" aria-hidden="true" /></template>
    <template #default="{ close }">
      <template v-for="item in languages" :key="item.code">
        <button v-if="lang === item.code" type="button" :lang="item.code" aria-current="true" @click="close">
          {{ item.name }} <Check :size="16" aria-hidden="true" />
        </button>
        <a v-else :lang="item.code" :href="href(item.code)">{{ item.name }}</a>
      </template>
    </template>
  </HeaderMenu>
</template>

<style scoped>
button {justify-content:space-between}
</style>
