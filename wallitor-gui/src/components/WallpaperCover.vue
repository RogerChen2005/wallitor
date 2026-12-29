<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import type { Cell } from '@/ts/types'
import landscape from '@/assets/landscape.svg'

const props = defineProps<{ cell: Cell }>()
import { loadCover } from '@/ts/covers'
const image = ref<HTMLImageElement>()
const visible = ref(false)
let observer: IntersectionObserver | undefined
onMounted(() => {
  observer = new IntersectionObserver(
    ([entry]) => {
      visible.value = !!entry?.isIntersecting
    },
    { rootMargin: '140px' }
  )
  if (image.value) observer.observe(image.value)
})
onBeforeUnmount(() => observer?.disconnect())
watch(
  () => [visible.value, props.cell],
  () => {
    if (visible.value) void loadCover(props.cell)
  }
)
const failed = ref(false)
watch(
  () => props.cell.img,
  () => {
    failed.value = false
  }
)

// Keep unillustrated entries distinguishable across sorts and restarts.
const palettes = [
  '',
  'hue-rotate(-42deg)',
  'hue-rotate(46deg)',
  'sepia(.72)',
  'hue-rotate(-65deg)',
  'hue-rotate(83deg)'
]
const fallbackStyle = computed(() => {
  const index = Math.abs(props.cell.config.info.created) % palettes.length
  return { filter: palettes[index], transform: index % 2 ? 'scaleX(-1)' : undefined }
})
</script>

<template>
  <img
    ref="image"
    :src="cell.img && !failed ? cell.img : landscape"
    :style="!cell.img || failed ? fallbackStyle : undefined"
    loading="lazy"
    alt=""
    @error="failed = true"
  />
</template>

<style scoped>
img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
