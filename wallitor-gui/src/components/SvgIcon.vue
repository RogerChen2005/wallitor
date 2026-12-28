<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{ name: string; size?: string; color?: string }>(), {
  size: '16px',
  color: 'currentColor'
})
const icons = import.meta.glob<string>('../assets/svgs/*.svg', {
  eager: true,
  query: '?url',
  import: 'default'
})
const image = computed(() => `url("${icons[`../assets/svgs/${props.name}.svg`]}")`)
</script>

<template>
  <span
    aria-hidden="true"
    class="svg-icon"
    :style="{ width: size, height: size, backgroundColor: color, maskImage: image }"
  />
</template>

<style scoped>
.svg-icon {
  display: inline-block;
  flex: none;
  mask: center / contain no-repeat;
  vertical-align: middle;
}
</style>
