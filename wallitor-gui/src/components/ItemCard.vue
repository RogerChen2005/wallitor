<template>
  <article
    class="item-card"
    :class="{ current, picked, selecting }"
    @contextmenu.prevent="menu"
    @keydown.shift.f10.prevent="menu"
    @keydown.context-menu.prevent="menu"
  >
    <button
      class="card-body"
      :title="cell.config.name"
      :aria-label="cell.config.name"
      :disabled="disabled"
      :aria-pressed="picked"
      @click="emit('open')"
      @dblclick="!selecting && !current && emit('apply')"
    >
      <WallpaperCover :cell="cell" />
      <span class="badges">
        <span
          v-if="playingOn"
          class="now-playing"
          :class="{ paused: pauseLabel }"
          :title="playbackLabel"
        >
          <i></i><span>{{ playingOn }}</span>
        </span>
        <span v-else-if="cell.config.info.media_type === 'html'" class="html-badge">HTML</span>
        <span v-else class="html-badge">{{ t('video') }}</span>
      </span>
      <span v-if="selecting" class="pickmark"><Check v-if="picked" /></span
      ><span class="item-card-title">{{ cell.config.name }}</span>
    </button>
    <button
      v-if="!selecting"
      class="favorite"
      :class="{ marked: cell.config.favorite }"
      :aria-pressed="!!cell.config.favorite"
      :title="cell.config.favorite ? t('unfavorite') : t('favorite')"
      :aria-label="t('favoriteName', { name: cell.config.name })"
      :disabled="disabled"
      @click="emit('favorite')"
    >
      <Star :size="16" :fill="cell.config.favorite ? 'currentColor' : 'none'" />
    </button>
    <button
      v-if="!selecting"
      class="options"
      :aria-label="t('actionsFor', { name: cell.config.name })"
      :title="t('more')"
      :disabled="disabled"
      @click="menu"
    >
      <Ellipsis :size="20" />
    </button>
    <div v-if="!selecting" class="actions">
      <button
        v-if="canQueue"
        class="queue-button"
        :class="{ queued }"
        :disabled="disabled"
        :title="queueLabel"
        :aria-label="queueLabel"
        @click="emit('queue')"
      >
        <ListChecks v-if="queued" :size="18" />
        <ListPlus v-else :size="18" />
      </button>
      <button
        v-if="target"
        class="quick-apply"
        :title="current ? playbackLabel : applyLabel"
        :aria-label="current ? playbackLabel : applyLabel"
        :disabled="disabled || current"
        @click="emit('apply')"
      >
        <LoaderCircle v-if="pending" class="loading" />
        <Check v-else-if="current" :size="18" />
        <Play v-else :size="15" fill="currentColor" />
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import { t } from '@/i18n'
import { computed } from 'vue'
import { Check, Ellipsis, ListChecks, ListPlus, LoaderCircle, Play, Star } from '@lucide/vue'
import WallpaperCover from './WallpaperCover.vue'
import type { Cell } from '@/ts/types'

const props = defineProps<{
  cell: Cell
  picked?: boolean
  selecting?: boolean
  current: boolean
  playingOn: string
  target: string
  disabled: boolean
  pending: boolean
  canQueue: boolean
  queued: boolean
  pauseLabel?: string
}>()
const emit = defineEmits<{
  open: []
  apply: []
  queue: []
  favorite: []
  menu: [x: number, y: number]
}>()
const playbackLabel = computed(() =>
  props.pauseLabel
    ? props.pauseLabel + ' · ' + props.playingOn
    : t('playingOn', { target: props.playingOn })
)
const applyLabel = computed(() =>
  t('quickApply', { name: props.cell.config.name, target: props.target })
)
const queueLabel = computed(() =>
  t(props.queued ? 'removeFromTarget' : 'addToTarget', {
    name: props.cell.config.name,
    target: props.target
  })
)

function menu(event: MouseEvent | KeyboardEvent) {
  if (props.selecting) return
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  emit(
    'menu',
    ('clientX' in event && event.clientX) || bounds.left,
    ('clientY' in event && event.clientY) || bounds.bottom
  )
}
</script>

<style scoped>
.item-card {
  position: relative;
  aspect-ratio: 1.5;
  border-radius: 14px;
  box-shadow: var(--shadow);
  transition:
    transform 0.18s,
    box-shadow 0.18s;
}

.item-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 18px rgb(12 30 58 / 18%);
}

.pickmark {
  position: absolute;
  z-index: 2;
  right: 12px;
  top: 12px;
  width: 23px;
  height: 23px;
  display: grid;
  place-items: center;
  border: 1px solid white;
  border-radius: 7px;
  background: rgb(10 20 34 / 55%);
}
.picked .pickmark {
  background: #1567c6;
}
.item-card.picked {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.card-body,
.card-body::after {
  position: absolute;
  inset: 0;
  height: 100%;
  width: 100%;
  border-radius: inherit;
  object-fit: cover;
}

.card-body {
  background: #35547d;
  color: white;
  overflow: hidden;
}

.card-body::after {
  content: '';
  background: linear-gradient(transparent 45%, rgb(0 12 35 / 83%));
  box-shadow: inset 0 0 0 1px rgb(35 60 92 / 12%);
}

.item-card-title {
  position: absolute;
  z-index: 1;
  bottom: 14px;
  left: 14px;
  right: 54px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  text-shadow: 0 1px 4px #0006;
  text-align: left;
  font-weight: 600;
  font-size: 16px;
}

.badges {
  position: absolute;
  top: 10px;
  left: 10px;
  right: 80px;
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.favorite,
.options,
.actions button,
.now-playing,
.html-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(14 25 48 / 52%);
  color: white;
  backdrop-filter: blur(8px);
  border-radius: 20px;
}

.favorite,
.options {
  position: absolute;
  top: 10px;
  height: 28px;
  width: 28px;
  right: 10px;
}
.favorite {
  right: 44px;
}
.favorite.marked,
.favorite:hover {
  color: #ffda65;
}
.now-playing.paused i {
  background: #ffc073;
}

.actions {
  display: flex;
  gap: 6px;
  position: absolute;
  right: 10px;
  bottom: 10px;
}

.actions button {
  width: 32px;
  height: 32px;
  color: white;
  background: rgb(14 25 48 / 70%);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 22%);
}

.actions .quick-apply {
  background: rgb(255 255 255 / 92%);
  color: #192337;
  padding-left: 2px;
}

.actions .queue-button.queued {
  color: #9df2ce;
}

.current .quick-apply {
  background: #196bc9;
  color: #fff;
  padding: 0;
}

.actions button:enabled:hover,
.actions button:focus-visible {
  background: #196bc9;
  color: white;
}

.item-card:has(.actions button + button) .item-card-title {
  right: 90px;
}

@media (hover: hover) {
  .item-card:not(:hover, :focus-within) .queue-button:not(.queued) {
    opacity: 0;
    pointer-events: none;
  }
  .item-card:not(:hover, :focus-within):has(.queue-button:not(.queued)) .item-card-title {
    right: 54px;
  }
}

.loading {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.options:enabled:hover {
  background: rgb(14 25 48 / 82%);
}

.now-playing {
  min-width: 0;
  padding: 4px 10px;
  gap: 6px;
  font-size: 12px;
}

.now-playing span {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}

.html-badge {
  background: rgb(25 40 82 / 76%);
  padding: 4px 9px;
  font:
    600 11px/18px 'Segoe UI',
    sans-serif;
  letter-spacing: 0.5px;
}

.now-playing i {
  flex: none;
  background: #72f5b4;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
</style>
