<template>
  <button>
    <SvgIcon :name="icon" color="currentColor" />
    <slot />
  </button>
</template>

<script setup lang="ts">
import SvgIcon from './SvgIcon.vue'
defineProps<{ icon: string }>()
</script>

<style scoped>
button {
  display: flex;
  align-items: center;
  gap: 10px;
  border-radius: 7px;
  padding: 7px 12px;
}
button:hover {
  background: var(--bg-hover-fill);
}
</style>
