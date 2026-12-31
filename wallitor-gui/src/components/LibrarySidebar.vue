<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Compass, Folder, Images, Monitor, Settings, Star } from '@lucide/vue'
import { t } from '@/i18n'

const route = useRoute()
const router = useRouter()
const current = computed(() => (route.name === 'folder' ? 'folders' : route.name))
const pages = [
  { name: 'home', label: 'library', icon: Images },
  { name: 'favorites', label: 'favorites', icon: Star },
  { name: 'folders', label: 'folderNav', icon: Folder },
  { name: 'workshop', label: 'workshop', icon: Compass },
  { name: 'displays', label: 'screenMap', icon: Monitor },
  { name: 'settings', label: 'settings', icon: Settings }
] as const
</script>

<template>
  <nav class="rail" :aria-label="t('sidebarLabel')">
    <button
      v-for="page in pages"
      :key="page.name"
      :class="{ 'settings-link': page.name === 'settings' }"
      :aria-current="current === page.name ? 'page' : undefined"
      :aria-label="t(page.label)"
      :title="t(page.label)"
      @click="router.push({ name: page.name })"
    >
      <component :is="page.icon" :size="20" :stroke-width="1.8" aria-hidden="true" />
    </button>
  </nav>
</template>

<style scoped>
.rail {
  display: flex;
  flex-direction: column;
  width: var(--rail-width);
  margin-inline: var(--rail-inset);
  gap: 20px;
  padding: 16px 0 24px;
}
.rail button {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 9px;
  color: var(--muted);
}
/* Enlarge the hit area without shifting the icon column. */
.rail button::after {
  content: '';
  position: absolute;
  inset: -5px;
}
.rail button:hover {
  color: var(--accent);
  background: var(--bg-hover-fill);
}
.rail button[aria-current] {
  color: var(--accent);
  background: var(--accent-fill);
}
.rail button[aria-current]::before {
  content: '';
  position: absolute;
  width: 3px;
  height: 16px;
  background: currentColor;
  border-radius: 4px;
  left: -6px;
}
.settings-link {
  margin-top: auto;
}
</style>
