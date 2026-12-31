<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Search, X } from '@lucide/vue'

const {lang} = defineProps<{lang:'zh'|'en'}>()
const zh = lang === 'zh'
const route = useRoute()
const router = useRouter()
const input = ref<HTMLInputElement>()
const text = ref('')
let timer: number | undefined
watch(() => route.fullPath, () => {
  window.clearTimeout(timer)
  text.value = typeof route.query.q === 'string' ? route.query.q : ''
}, {immediate:true})
function search() {
  window.clearTimeout(timer)
  const query = {q:text.value.trim() || undefined, lang:route.query.lang, tag:route.query.tag}
  router.push({name:'all', query, replace:route.name === 'all' && !route.query.id})
}
function queue() {
  window.clearTimeout(timer)
  timer = window.setTimeout(search, 280)
}
function focus(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
    event.preventDefault()
    input.value?.focus()
    input.value?.select()
  }
}
onMounted(() => document.addEventListener('keydown',focus))
onUnmounted(() => { window.clearTimeout(timer); document.removeEventListener('keydown',focus) })
</script>
<template>
  <form class="header-search" role="search" @submit.prevent="search">
    <Search :size="17"/>
    <input ref="input" v-model="text" type="search" maxlength="80" autocomplete="off"
      @input="!($event as InputEvent).isComposing && queue()" @compositionend="queue"
      :aria-label="zh?'搜索壁纸':'Search wallpapers'" :placeholder="zh?'搜索壁纸、标签或作者':'Search wallpapers'"/>
    <button v-if="text" type="button" :aria-label="zh?'清空搜索':'Clear search'" @click="text=''; search(); input?.focus()"><X :size="16"/></button>
    <kbd v-else>Ctrl K</kbd>
  </form>
</template>
