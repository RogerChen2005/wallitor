<script setup lang="ts">
import { WifiOff, SearchX } from '@lucide/vue'
const {lang} = defineProps<{lang:'zh'|'en', loading?:boolean, error?:'missing'|'invalid'|'offline', empty?:boolean, filtered?:boolean}>()
defineEmits(['retry','clear'])
const zh = lang === 'zh'
</script>
<template>
  <div class="catalog-state" role="status">
    <template v-if="error === 'offline'">
      <WifiOff :size="30" />
      <p>{{ zh ? '暂时无法连接创意工坊。' : 'Could not reach the workshop.' }}</p>
      <button type="button" @click="$emit('retry')">{{ zh ? '重试' : 'Retry' }}</button>
    </template>
    <p v-else-if="error === 'missing'">{{ zh ? '这张壁纸不存在或已下架。' : 'This wallpaper is unavailable.' }}</p>
    <p v-else-if="loading">{{ zh ? '加载中…' : 'Loading…' }}</p>
    <template v-else-if="empty || error === 'invalid'">
      <SearchX :size="30" />
      <p v-if="error">{{ zh ? '请检查筛选条件和关键词，最多 80 字。' : 'Check filters and use up to 80 characters.' }}</p>
      <p v-else-if="filtered">{{ zh ? '没有找到匹配的壁纸。' : 'No matching wallpapers.' }}</p>
      <p v-else>{{ zh ? '还没有发布的壁纸。' : 'No wallpapers have been published yet.' }}</p>
      <button v-if="filtered" type="button" @click="$emit('clear')">{{ zh ? '查看全部' : 'Show all' }}</button>
    </template>
    <slot v-else/>
  </div>
</template>
