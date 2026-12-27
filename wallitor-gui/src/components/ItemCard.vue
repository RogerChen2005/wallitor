<template>
  <article class="item-card" :class="{ current }" @contextmenu.prevent="menu">
    <button class="card-body" :title="cell.config.name" @click="emit('open')">
      <WallpaperCover :cell="cell" />
      <span v-if="current" class="now-playing"><i></i>正在播放</span>
      <span class="item-card-title">{{ cell.config.name }}</span>
    </button>
    <button
      class="options"
      :aria-label="`${cell.config.name} 的更多操作`"
      title="更多操作"
      @click="menu"
    >
      <svg viewBox="0 0 20 20" width="20" fill="currentColor" aria-hidden="true">
        <circle cx="4" cy="10" r="1.6" />
        <circle cx="10" cy="10" r="1.6" />
        <circle cx="16" cy="10" r="1.6" />
      </svg>
    </button>
  </article>
</template>

<script setup lang="ts">
import WallpaperCover from './WallpaperCover.vue'
import type { Cell } from '@/ts/types'

defineProps<{ cell: Cell; current: boolean }>()
const emit = defineEmits<{ open: []; menu: [x: number, y: number] }>()

function menu(event: MouseEvent) {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  emit('menu', event.clientX || bounds.left, event.clientY || bounds.bottom)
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

.item-card.current {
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
  background: linear-gradient(transparent 48%, rgb(0 12 35 / 73%));
  box-shadow: inset 0 0 0 1px rgb(35 60 92 / 12%);
}

.item-card-title {
  position: absolute;
  z-index: 1;
  bottom: 12px;
  left: 14px;
  right: 14px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  text-shadow: 0 1px 4px #0006;
  text-align: left;
  font-weight: 600;
  font-size: 16px;
}

.options,
.now-playing {
  display: flex;
  align-items: center;
  justify-content: center;
  position: absolute;
  top: 10px;
  background: rgb(14 25 48 / 52%);
  color: white;
  backdrop-filter: blur(8px);
  border-radius: 20px;
}

.options {
  height: 28px;
  width: 28px;
  right: 10px;
}

.options:hover {
  background: rgb(14 25 48 / 82%);
}

.now-playing {
  padding: 4px 10px;
  gap: 6px;
  left: 10px;
  font-size: 12px;
}

.now-playing i {
  background: #72f5b4;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
</style>
