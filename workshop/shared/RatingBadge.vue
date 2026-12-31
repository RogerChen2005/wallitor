<script setup lang="ts">
import { Star } from '@lucide/vue'

defineProps<{
  average: number | null | undefined
  count: number
  lang: 'zh' | 'en'
}>()
</script>

<template>
  <span class="rating-badge">
    <template v-if="count && average != null">
      <Star :size="16" fill="currentColor" aria-hidden="true" />
      <strong class="review-average">{{ average.toFixed(1) }}</strong>
      <span class="review-count">
        {{ lang === 'zh' ? `· ${count} 人评分` : `· ${count} ${count === 1 ? 'rating' : 'ratings'}` }}
      </span>
    </template>
    <template v-else>
      <Star :size="16" aria-hidden="true" />
      {{ lang === 'zh' ? '暂无评分' : 'No ratings yet' }}
    </template>
  </span>
</template>

<style scoped>
.rating-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.32em;
  color: var(--ws-muted,var(--muted));
  font-size: 0.875em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.rating-badge svg[fill='currentColor'] {
  color: light-dark(#d48008, #ffc552);
}
.review-average {
  color: var(--ws-ink,var(--ink));
  font-weight: 750;
}
</style>
