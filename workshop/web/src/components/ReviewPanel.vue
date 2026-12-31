<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { Check, MessageSquare, Star } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { accountLocation, refreshSession, session } from '../api/account'
import { listReviews, putReview, type ReviewSummary } from '../api/client'
import RatingBadge from '../../../shared/RatingBadge.vue'

const { id, lang } = defineProps<{ id: string; lang: 'zh' | 'en' }>()
const route = useRoute()
const router = useRouter()
const zh = computed(() => lang === 'zh')
const summary = ref<ReviewSummary>()
const stars = ref(0)
const hover = ref(0)
const comment = ref('')
const status = ref<'loading' | 'ready' | 'saving' | 'saved' | 'error'>('loading')
// Match Rust's chars().count() for supplementary characters such as emoji.
const length = computed(() => Array.from(comment.value).length)
const changed = computed(() =>
  stars.value !== summary.value?.myReview?.stars ||
  comment.value.trim() !== (summary.value?.myReview?.comment ?? '')
)
const canSubmit = computed(() =>
  !!session.value && stars.value > 0 && changed.value && length.value <= 500 && status.value !== 'saving'
)

let pending: AbortController | undefined
async function refresh(save = false) {
  if (save && !canSubmit.value) return
  pending?.abort()
  pending = new AbortController()
  const { signal } = pending
  status.value = save ? 'saving' : 'loading'
  if (!save) {
    summary.value = undefined
    stars.value = hover.value = 0
    comment.value = ''
  }
  try {
    const result = save
      ? await putReview(id, { stars: stars.value, comment: comment.value.trim() || null }, signal)
      : await listReviews(id, signal)
    if (signal.aborted) return
    summary.value = result
    stars.value = result.myReview?.stars ?? 0
    comment.value = result.myReview?.comment ?? ''
    status.value = save ? 'saved' : 'ready'
  } catch (cause) {
    if (signal.aborted) return
    status.value = 'error'
    const failure = cause as { status?: number; code?: string }
    if (session.value && (failure?.status === 401 || failure?.code === 'unauthorized')) {
      await refreshSession()
    }
  }
}

watch([() => id, session], () => {
  if (session.value !== undefined) refresh()
}, { immediate: true })
onUnmounted(() => pending?.abort())
</script>

<template>
  <section class="review-panel" aria-labelledby="reviews-title">
    <div class="review-heading">
      <h2 id="reviews-title">{{ zh ? '评分与评论' : 'Ratings & reviews' }}</h2>
      <RatingBadge
        v-if="summary"
        :average="summary.ratingAverage"
        :count="summary.ratingCount"
        :lang="lang"
      />
    </div>
    <p v-if="status === 'loading'" role="status">{{ zh ? '正在加载评分…' : 'Loading ratings…' }}</p>
    <p v-else-if="!summary" class="review-error" role="alert">
      {{ zh ? '暂时无法加载评分。' : 'Ratings are unavailable.' }}
      <button type="button" @click="refresh()">{{ zh ? '重试' : 'Retry' }}</button>
    </p>
    <div v-else class="review-body">
      <div v-if="!session" class="review-guest">
        <button class="review-login" type="button" @click="router.push(accountLocation('login', route))">
          {{ zh ? '登录后评分' : 'Sign in to rate' }}
        </button>
      </div>
      <form v-else @submit.prevent="refresh(true)" @input="status = 'ready'">
        <fieldset :disabled="status === 'saving'">
          <legend>{{ zh ? '你的评分' : 'Your rating' }}</legend>
          <div class="review-stars" @pointerleave="hover = 0">
            <label v-for="n in 5" :key="n" @pointerenter="hover = n">
              <input
                v-model="stars"
                type="radio"
                name="stars"
                :value="n"
                :aria-label="zh ? n + ' 星' : n + (n === 1 ? ' star' : ' stars')"
                required
                @keydown="hover = 0"
              />
              <Star :size="28" :class="{ filled: n <= (hover || stars) }" aria-hidden="true" />
            </label>
          </div>
          <textarea
            v-model="comment"
            rows="3"
            :aria-label="zh ? '评论（选填）' : 'Comment (optional)'"
            :placeholder="zh ? '写下你的使用感受（选填）' : 'Share your experience (optional)'"
            :aria-invalid="length > 500"
            aria-describedby="comment-limit"
          ></textarea>
          <div class="review-actions">
            <span id="comment-limit" :class="{ 'review-error': length > 500 }">
              <template v-if="length > 500">
                {{ zh ? '请删减 ' + (length - 500) + ' 字' : 'Over limit by ' + (length - 500) }}
              </template>
              <template v-else>{{ length }} / 500</template>
            </span>
            <button type="submit" :disabled="!canSubmit">
              <template v-if="status === 'saving'">{{ zh ? '保存中…' : 'Saving…' }}</template>
              <template v-else-if="summary.myReview">{{ zh ? '更新评分' : 'Update rating' }}</template>
              <template v-else>{{ zh ? '提交评分' : 'Submit rating' }}</template>
            </button>
          </div>
        </fieldset>
        <p class="review-note">
          {{ zh
            ? '评论和用户名将公开显示，你可以随时修改评分。'
            : 'Comments and usernames are public. You can edit your rating at any time.' }}
        </p>
        <p v-if="status === 'error'" class="review-error" role="alert">
          {{ zh ? '未能保存，请重新提交。' : 'Could not save your rating. Please try again.' }}
        </p>
        <p v-if="status === 'saved'" class="review-status" role="status">
          <Check :size="16" aria-hidden="true" />{{ zh ? '评分已保存' : 'Rating saved' }}
        </p>
      </form>
      <div class="review-comments">
        <h3>{{ zh ? '最新评论' : 'Recent comments' }}</h3>
        <ul v-if="summary.comments.length">
          <li v-for="(entry, index) in summary.comments" :key="index">
            <span class="comment-score">
              <bdi class="comment-author">{{ entry.username }}</bdi>
              <Star :size="16" aria-hidden="true" />
              {{ zh ? entry.stars + ' 星' : entry.stars + (entry.stars === 1 ? ' star' : ' stars') }}
            </span>
            <p>{{ entry.comment }}</p>
          </li>
        </ul>
        <p v-else class="no-comments">
          <MessageSquare :size="18" aria-hidden="true" />{{ zh ? '还没有评论' : 'No comments yet' }}
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.review-panel {
  --gold: light-dark(#d48008, #ffc552);
  margin-top: clamp(32px, 4vw, 56px);
  border-top: 1px solid var(--line);
  padding-top: 28px;
  color: var(--muted);
}
.review-heading, .review-actions, .review-stars, .comment-score, .review-status, .no-comments {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}
.review-heading {
  flex-wrap: wrap;
  gap: 6px 20px;
  margin-bottom: 24px;
}
h2, h3, legend {
  color: var(--ink);
  font-weight: 750;
  font-size: 1rem;
}
h2 {
  font-size: 1.4rem;
  letter-spacing: -0.025em;
}
.review-heading :deep(.rating-badge) {
  font-size: 1rem;
}
.review-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
  gap: clamp(28px, 5vw, 68px);
}
fieldset, legend, ul {
  min-width: 0;
  border: 0;
  padding: 0;
}
.review-stars {
  width: fit-content;
  margin: 5px 0 12px -7px;
  gap: 0;
}
.review-stars label {
  position: relative;
  display: grid;
  place-items: center;
  width: 42px;
  height: 44px;
  border-radius: 8px;
}
.review-stars input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.review-stars svg {
  pointer-events: none;
}
.review-stars label:has(:focus-visible) {
  outline: 2px solid var(--blue);
}
.filled, .comment-score svg {
  color: var(--gold);
  fill: currentColor;
}
textarea {
  display: block;
  width: 100%;
  resize: vertical;
  padding: 12px 14px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  color: var(--ink);
  font: inherit;
}
textarea::placeholder {
  color: var(--muted);
}
.review-actions {
  margin-block: 12px;
  justify-content: space-between;
  font-size: 0.875rem;
}
button {
  padding: 9px 18px;
  color: var(--blue);
  background: var(--tint);
  border-radius: 10px;
  font-weight: 700;
}
button:disabled {
  cursor: default;
  color: var(--muted);
  background: var(--soft);
}
button:enabled:hover {
  text-decoration: underline;
}
.review-note, .review-error, .review-status {
  font-size: 0.85rem;
  margin-top: 8px;
}
.review-status {
  color: var(--blue);
}
.review-error {
  color: light-dark(#b22828, #ffabab);
}
.review-comments li {
  list-style: none;
  padding-block: 16px;
  border-bottom: 1px solid var(--line);
}
.review-comments li p {
  margin-top: 5px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text);
}
.comment-score {
  flex-wrap: wrap;
  font-size: 0.875rem;
  font-weight: 700;
  color: var(--ink);
}
.comment-author {
  overflow-wrap: anywhere;
  margin-right: 5px;
}
.no-comments {
  font-size: 0.92rem;
  margin-top: 20px;
}
@media (max-width: 740px) {
  .review-body {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
