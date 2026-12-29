<script setup lang="ts">
import { onMounted } from 'vue'
import { ArrowUpRight, Download, X } from '@lucide/vue'
import { t } from '@/i18n'
import { availableUpdate, checkForUpdates, openReleases } from '@/ts/updates'

const props = defineProps<{ automatic: boolean }>()
onMounted(() => {
  if (props.automatic) void checkForUpdates(false)
})
</script>

<template>
  <aside v-if="availableUpdate" role="status">
    <Download :size="16" />
    <span>{{ t('updateAvailable', { version: availableUpdate }) }}</span>
    <button class="release" @click="openReleases">
      {{ t('viewRelease') }}<ArrowUpRight :size="15" />
    </button>
    <button
      class="icon-button"
      :title="t('dismissUpdate')"
      :aria-label="t('dismissUpdate')"
      @click="availableUpdate = null"
    >
      <X />
    </button>
  </aside>
</template>

<style scoped>
aside,
.release {
  display: flex;
  align-items: center;
}
aside {
  margin: 0 clamp(16px, 3.5vw, 52px) 4px;
  padding: 2px 4px 2px 12px;
  gap: 8px;
  border-radius: 9px;
  background: var(--bg-hover-fill);
  font-size: 13px;
}
aside > .lucide,
.release {
  color: var(--accent);
}
.release {
  margin-left: auto;
  gap: 3px;
  font-weight: 600;
  padding: 6px 4px;
}
.release:hover {
  text-decoration: underline;
}
</style>
