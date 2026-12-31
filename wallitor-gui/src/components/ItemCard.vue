<template>
  <article
    class="item-card"
    :class="[layout, { current, picked, selecting, pending }]"
    @contextmenu.prevent="menu"
    @keydown.shift.f10.prevent="menu"
    @keydown.context-menu.prevent="menu"
  >
    <button
      class="card-body"
      :title="cell.config.name"
      :aria-label="cell.config.name"
      :aria-description="
        [playingOn ? playbackLabel : mediaLabel, updateLabel].filter(Boolean).join(' · ')
      "
      :disabled="disabled"
      :aria-pressed="picked"
      :aria-keyshortcuts="selecting ? undefined : 'F2'"
      @keydown.f2.exact.prevent="!selecting && !$event.repeat && emit('rename')"
      @click="emit('open')"
      @dblclick="!selecting && !current && emit('apply')"
    >
      <WallpaperCover class="thumbnail" :cell="cell" />
      <span class="badges">
        <span v-if="updateLabel" class="workshop-badge" :title="updateLabel">
          <Download :size="14" aria-hidden="true" />{{ t('workshopAvailable') }}
        </span>
        <span
          v-if="playingOn"
          class="now-playing"
          :class="{ paused: pauseLabel }"
          :title="playbackLabel"
        >
          <i></i><span>{{ playingOn }}</span>
        </span>
        <span v-else-if="!updateLabel" class="media-badge">{{ mediaLabel }}</span>
      </span>
      <span v-if="selecting || (picked && layout === 'comfortable')" class="pickmark">
        <Check v-if="picked" />
      </span>
      <span class="item-card-title">{{ cell.config.name }}</span>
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
  </article>
</template>

<script setup lang="ts">
import { t } from '@/i18n'
import { computed } from 'vue'
import {
  Check,
  Download,
  Ellipsis,
  ListChecks,
  ListPlus,
  LoaderCircle,
  Play,
  Star
} from '@lucide/vue'
import { workshopUpdate } from '@/ts/workshop'
import WallpaperCover from './WallpaperCover.vue'
import type { Cell, LibraryLayout } from '@/ts/types'

const props = defineProps<{
  cell: Cell
  layout: LibraryLayout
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
  rename: []
  apply: []
  queue: []
  favorite: []
  menu: [x: number, y: number]
}>()
const mediaLabel = computed(() =>
  props.cell.config.info.media_type === 'html' ? 'HTML' : t('video')
)
const updateLabel = computed(() => {
  const version = workshopUpdate(props.cell)
  return version ? t('startUpdate', { version }) : ''
})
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
  --card-inset: 10px;
  position: relative;
  min-width: 0;
  aspect-ratio: 1.5;
  border-radius: 14px;
  box-shadow: var(--shadow);
  transition:
    transform 0.18s,
    box-shadow 0.18s;
}

.comfortable {
  --card-inset: 14px;
  aspect-ratio: 2.15;
  border-radius: 17px;
}

.item-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 18px rgb(12 30 58 / 18%);
}

.pickmark {
  position: absolute;
  z-index: 2;
  right: var(--card-inset);
  top: var(--card-inset);
  width: 23px;
  height: 23px;
  display: grid;
  place-items: center;
  border: 1px solid white;
  border-radius: 7px;
  background: rgb(10 20 34 / 55%);
  color: white;
}
.comfortable:not(.selecting) .pickmark {
  width: 28px;
  height: 28px;
  border: 2px solid white;
  border-radius: 50%;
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
.comfortable .item-card-title {
  left: 18px;
  bottom: 16px;
  font-size: clamp(17px, 1.35vw, 21px);
}

.badges {
  position: absolute;
  z-index: 1;
  top: var(--card-inset);
  left: var(--card-inset);
  right: 90px;
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}

.favorite,
.options,
.actions button,
.now-playing,
.media-badge {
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
  top: var(--card-inset);
  height: 28px;
  width: 28px;
  right: 10px;
}
.favorite {
  right: 44px;
}
.comfortable .favorite,
.comfortable .options {
  right: var(--card-inset);
  width: 32px;
  height: 32px;
}
.comfortable.picked .favorite {
  right: 52px;
}
.comfortable .options {
  top: auto;
  bottom: var(--card-inset);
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
.comfortable .actions {
  right: 52px;
  bottom: var(--card-inset);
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

.compact:has(.actions button + button) .item-card-title,
.comfortable:has(.actions button) .item-card-title {
  right: 90px;
}
.comfortable:has(.actions button + button) .item-card-title {
  right: 128px;
}

@media (hover: hover) {
  .compact:not(:hover, :focus-within) .queue-button:not(.queued),
  .comfortable:not(:hover, :focus-within) .media-badge,
  .comfortable:not(:hover, :focus-within, .pending):not(:has(.queued)) .actions {
    opacity: 0;
    pointer-events: none;
  }
  .compact:not(:hover, :focus-within):has(.queue-button:not(.queued)) .item-card-title,
  .comfortable:not(:hover, :focus-within, .pending):not(:has(.queued)) .item-card-title {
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
.workshop-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 9px;
  gap: 4px;
  border-radius: 20px;
  font-size: 12px;
  font-weight: 600;
  background: #1567c6;
}

.now-playing span {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}

.media-badge {
  background: rgb(25 40 82 / 76%);
  padding: 4px 9px;
  font-size: 11px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.5px;
}

.now-playing i {
  flex: none;
  background: #72f5b4;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.list {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-right: 12px;
  aspect-ratio: auto;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--bd-color);
}
.list:hover {
  transform: none;
  background: var(--panel);
  box-shadow: var(--shadow);
}
.list .card-body {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr) auto;
  grid-template-rows: 32px 31px;
  align-items: center;
  column-gap: 14px;
  padding: 9px;
  background: transparent;
  color: var(--text-color);
}
.list .card-body::after {
  content: none;
}
.list .thumbnail {
  grid-row: 1 / span 2;
  border-radius: 9px;
}
.list .card-body,
.list .item-card-title,
.list .badges,
.list .pickmark,
.list .favorite,
.list .options,
.list .actions {
  position: static;
}
.list .item-card-title {
  grid-area: 1 / 2;
  text-shadow: none;
}
.list .badges {
  grid-area: 2 / 2;
}
.list .pickmark {
  grid-area: 1 / 3 / span 2;
}
.list .favorite,
.list .options,
.list .actions button,
.list .badges > span {
  background: transparent;
  color: var(--muted);
  backdrop-filter: none;
  box-shadow: none;
  padding: 0;
}
.list .favorite,
.list .options {
  width: 32px;
  height: 32px;
}
.list button:not(.card-body):enabled:hover,
.list .actions .queued,
.list.current .quick-apply {
  background: var(--bg-hover-fill);
  color: var(--accent);
}
.list .favorite.marked {
  color: light-dark(#a96500, #ffda65);
}
.list .badges > .workshop-badge {
  color: var(--accent);
}
.list .now-playing:not(.paused) i {
  background: #1db577;
}
</style>
