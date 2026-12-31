<script setup lang="ts">
import { Download } from '@lucide/vue'
import type { WorkshopItem } from './types'
import RatingBadge from './RatingBadge.vue'
defineProps<{ item: WorkshopItem; lang: 'zh' | 'en' }>()
</script>

<template>
  <span class="workshop-card">
    <span class="art">
      <img :src="item.coverUrl" alt="" loading="lazy" referrerpolicy="no-referrer" width="960" height="540" />
      <span v-if="$slots.badge" class="corner"><slot name="badge" /></span>
    </span>
    <span class="title-row">
      <strong>{{ item.title }}</strong>
      <span class="downloads" :title="lang === 'zh' ? '累计下载' : 'Total downloads'">
        <Download :size="14" aria-hidden="true" />{{ item.downloads.toLocaleString() }}
      </span>
    </span>
    <span class="card-info">
      <span>{{ item.tags.slice(0, 2).join(' · ') || item.author }}</span>
      <RatingBadge :average="item.ratingAverage" :count="item.ratingCount" :lang="lang" />
    </span>
  </span>
</template>

<style scoped>
.workshop-card { display:block; min-width:0; text-align:left; color:var(--ws-ink,var(--ink)); line-height:1.45 }
.art { display:block; position:relative; overflow:hidden; background:var(--ws-surface,var(--soft)); border-radius:.88em }
.art img { width:100%; height:auto; display:block; aspect-ratio:16/9; object-fit:cover }
.art::after { content:""; position:absolute; inset:0; box-shadow:inset 0 0 0 1px #17243a0d; border-radius:inherit; pointer-events:none }
.corner { position:absolute; top:8px; right:8px }
.title-row, .card-info, .downloads { display:flex; align-items:center; justify-content:space-between; gap:8px }
.title-row { margin:.72em 0 .23em }
.title-row strong { font-size:1.05em; font-weight:750 }
.title-row strong,.card-info>span:first-child { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.downloads,.card-info { font-size:.83em; color:var(--ws-muted,var(--muted)); font-weight:530 }
.downloads { gap:5px }
.card-info .rating-badge { font-size:1em; gap:4px }
.rating-badge :deep(svg) { width:14px }
:is(a,button):is(:hover,:focus-visible) .title-row strong { color:var(--ws-accent,var(--blue)) }
@media(prefers-reduced-motion:no-preference) {
  .art img { transition:transform .38s ease }
  :is(a,button):hover .art img { transform:scale(1.04) }
}
</style>
