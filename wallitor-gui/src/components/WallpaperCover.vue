<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Cell } from '@/ts/types'
import landscape from '@/assets/landscape.svg'

const props = defineProps<{ cell: Cell }>()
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
  <img v-if="cell.img && !failed" :src="cell.img" loading="lazy" alt="" @error="failed = true" />
  <img v-else :src="landscape" :style="fallbackStyle" alt="" />
</template>

<style scoped>
img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
