<script setup lang="ts">
import { useId } from 'vue'
import { wallpaperCount } from '@/i18n'
import type { Cell } from '@/ts/types'
import WallpaperCover from './WallpaperCover.vue'

defineProps<{ name: string; count: number; covers: Cell[] }>()
const id = useId()
</script>

<template>
  <button type="button" class="folder-card" :title="name">
    <span class="folder" aria-hidden="true">
      <svg viewBox="0 0 200 150">
        <defs>
          <linearGradient :id="id + '-back'" x2="0" y2="1">
            <stop stop-color="#9fd8ff" />
            <stop offset=".6" stop-color="#438fe6" />
          </linearGradient>
        </defs>
        <path
          d="M10 30Q10 18 22 18H66C78 18 80 32 92 32H178Q190 32 190 44V128Q190 140 178 140H22Q10 140 10 128Z"
          :fill="'url(#' + id + '-back)'"
          stroke="#357ed3"
          stroke-opacity=".42"
        />
      </svg>
      <span class="photos">
        <span v-for="cell in covers.slice(0, 3)" :key="cell.path" class="photo">
          <WallpaperCover :cell="cell" />
        </span>
      </span>
      <svg class="flap" viewBox="0 0 200 150">
        <defs>
          <linearGradient :id="id + '-front'" x1=".25" x2=".48" y2="1">
            <stop stop-color="#c7ebff" />
            <stop offset=".35" stop-color="#a6daff" />
            <stop offset="1" stop-color="#74baff" />
          </linearGradient>
        </defs>
        <path
          d="M6 101Q5 89 17 89H107C124 89 126 75 141 75H183Q196 75 195 88L190 130Q189 142 177 142H23Q11 142 10 131Z"
          :fill="'url(#' + id + '-front)'"
          stroke="#6fb3f7"
        />
        <path
          d="M7 101Q6 90 17 90H107C124 90 126 76 141 76H183Q195 76 194 88"
          stroke="#edfbff"
          stroke-width="2"
          fill="none"
        />
      </svg>
    </span>
    <strong>{{ name }}</strong>
    <span class="count">{{ wallpaperCount(count) }}</span>
  </button>
</template>

<style scoped>
.folder-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-items: center;
  align-content: start;
  min-width: 0;
  width: 100%;
  padding: 6px 7px 10px;
  border-radius: 13px;
  transition: background-color 160ms;
}
.folder-card:is(:hover, :focus-visible) {
  background: var(--bg-hover-fill);
}
.folder-card.selected {
  background: var(--accent-fill);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 32%, transparent);
}
.folder {
  position: relative;
  width: min(96%, 148px);
  aspect-ratio: 4 / 3;
  pointer-events: none;
  filter: drop-shadow(0 3px 3px rgb(15 74 145 / 14%));
}
.folder svg,
.photos {
  position: absolute;
  inset: 0;
  width: 100%;
}
.photos {
  isolation: isolate;
}
.photo {
  position: absolute;
  overflow: hidden;
  box-sizing: border-box;
  border: 2px solid #fff;
  border-radius: 6px;
  background: white;
  box-shadow: 0 1px 4px rgb(12 44 85 / 26%);
  width: 47%;
  aspect-ratio: 1.45;
  top: 20%;
  left: 9%;
  transform: rotate(-9deg);
}
.photo:last-child {
  left: 44%;
  top: 15%;
  transform: rotate(9deg);
}
.photo:first-child {
  z-index: 1;
  width: 58%;
  left: 21%;
  top: 26%;
  transform: none;
}
.photo:first-child:nth-last-child(2) {
  left: 12%;
  top: 23%;
  transform: rotate(-5deg);
}
.photo:only-child {
  width: 68%;
  left: 16%;
  top: 18%;
}
.flap {
  filter: drop-shadow(0 -2px 3px rgb(27 88 168 / 20%));
  transform-origin: bottom center;
}
strong {
  max-width: 100%;
  margin-top: 4px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 15px;
  font-weight: 600;
}
.count {
  color: var(--muted);
  font-size: 13px;
}
@media (prefers-reduced-motion: no-preference) {
  .photos,
  .flap {
    transition: transform 190ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .folder-card:is(:hover, :focus-visible) .photos {
    transform: translateY(-6%);
  }
  .folder-card:is(:hover, :focus-visible) .flap {
    transform: scaleY(0.94);
  }
}
</style>
