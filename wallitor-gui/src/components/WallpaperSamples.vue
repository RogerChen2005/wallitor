<script setup lang="ts">
import { computed } from 'vue'
import { Plus } from '@lucide/vue'
import { t } from '@/i18n'
import type { WallpaperSample } from '@/ts/types'
import tide from '@/assets/examples/tide-clock.jpg'
import bloom from '@/assets/examples/bloom.jpg'
import blackHole from '@/assets/examples/gargantua.jpg'
import village from '@/assets/examples/fishing-village.jpg'
import creek from '@/assets/examples/spring-creek.jpg'
import aurora from '@/assets/examples/aurora.jpg'
import canal from '@/assets/examples/autumn-canal.jpg'

const examples = computed(() => [
  {
    file: 'tide-clock.html',
    title: t('tideClock'),
    cover: tide,
    description: t('tideClockHint')
  },
  {
    file: 'bloom.html',
    title: t('bloom'),
    cover: bloom,
    description: t('bloomHint')
  },
  {
    file: 'gargantua.html',
    title: t('gargantua'),
    cover: blackHole,
    description: t('gargantuaHint')
  },
  {
    file: 'fishing-village.html',
    title: t('harbor'),
    cover: village,
    description: t('harborHint')
  },
  {
    file: 'spring-creek.html',
    title: t('stream'),
    cover: creek,
    description: t('streamHint')
  },
  {
    file: 'aurora.html',
    title: t('aurora'),
    cover: aurora,
    description: t('auroraHint')
  },
  {
    file: 'autumn-canal.html',
    title: t('canal'),
    cover: canal,
    description: t('canalHint')
  }
])

defineProps<{ disabled?: boolean }>()
defineEmits<{ select: [item: WallpaperSample] }>()
</script>

<template>
  <div class="samples">
    <button
      v-for="item in examples"
      :key="item.file"
      type="button"
      :disabled="disabled"
      :title="item.description"
      @click="$emit('select', item)"
    >
      <img :src="item.cover" alt="" />
      <span>{{ item.title }} <Plus :size="17" /></span>
    </button>
  </div>
</template>

<style scoped>
.samples {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
}

button {
  grid-column: span 2;
  position: relative;
  overflow: hidden;
  aspect-ratio: 1.55;
  border-radius: 12px;
  background: #17335a;
  box-shadow: var(--shadow);
}

/* Fill complete rows with two wide previews or three regular ones. */
.samples:has(> button:first-child:nth-last-child(3n + 2)) > button:nth-child(-n + 2),
.samples:has(> button:first-child:nth-last-child(3n + 4)) > button:nth-child(-n + 4) {
  grid-column: span 3;
  aspect-ratio: 2.1;
}

img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 180ms;
}

button:enabled:hover img,
button:focus-visible img {
  transform: scale(1.045);
}

span {
  position: absolute;
  inset: auto 0 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 28px 12px 10px;
  gap: 4px;
  color: white;
  background: linear-gradient(transparent, rgb(7 16 37 / 86%));
  font-size: 14px;
  text-align: left;
  font-weight: 600;
}
</style>
