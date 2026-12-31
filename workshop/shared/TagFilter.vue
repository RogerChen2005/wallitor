<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown } from '@lucide/vue'
import type { WorkshopTag } from './types'

const { tags, selected, lang } = defineProps<{ tags: WorkshopTag[]; selected: string; lang: 'zh' | 'en' }>()
const emit = defineEmits<{ select: [key: string] }>()
const more = ref(false)
const zh = computed(() => lang === 'zh')
const visible = computed(() => tags.filter((tag,i) => i < 9 || more.value || tag.key === selected))
</script>

<template>
  <div class="tag-filter" role="group" :aria-label="zh ? '按标签筛选' : 'Filter by tag'">
    <button type="button" :class="{selected: !selected}" :aria-pressed="!selected" @click="emit('select','')">
      {{ zh ? '全部' : 'All' }}
    </button>
    <button v-for="tag in visible" :key="tag.key" type="button" :data-tag="tag.key"
      :class="{selected: selected === tag.key}" :aria-pressed="selected === tag.key" @click="emit('select',tag.key)">
      {{ tag.label }}<small>{{ tag.count }}</small>
    </button>
    <button v-if="tags.length > 9" type="button" class="tags-more" :aria-expanded="more" @click="more = !more">
      {{ more ? (zh ? '收起' : 'Less') : (zh ? '更多标签' : 'More tags') }} <ChevronDown :size="15"/>
    </button>
  </div>
</template>

<style scoped>
.tag-filter { display:flex; align-items:center; flex-wrap:wrap; gap:.5em }
.tag-filter button {
  cursor:pointer; display:flex; align-items:center; gap:.4em; margin:0;
  padding:.45em 1em; font:inherit; font-size:.9em; line-height:1.55;
  background:transparent; color:var(--ws-ink,var(--text));
  border:1px solid var(--ws-line,var(--line)); border-radius:100px;
  transition:background-color .18s,color .18s
}
.tag-filter small { opacity:.8; font-size:.85em }
.tag-filter .tags-more { color:var(--ws-accent,var(--blue)); border-color:transparent; font-weight:650 }
.tags-more[aria-expanded=true] svg { transform:rotate(180deg) }
.tag-filter button:hover { background:var(--ws-tint,var(--tint)); color:var(--ws-accent,var(--blue)); border-color:transparent }
.tag-filter button.selected { background:var(--ws-selected,#1264da); color:white; border-color:transparent }
@media(max-width:640px){
  .tag-filter { gap:6px }
  .tag-filter button { padding:5px 11px; font-size:.83em }
}
</style>
