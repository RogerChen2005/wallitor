<script setup lang="ts">
import { ChevronRight, ShieldCheck, X } from '@lucide/vue'
import { ElButton, ElMessageBox, ElSwitch } from 'element-plus'
import { t } from '@/i18n'
import type { Cell } from '@/ts/types'
import { channels, useWallpaperPermissions } from '@/ts/wallpaperPermissions'

const props = defineProps<{ cell: Cell; disabled?: boolean }>()
const { review, error, reading, saving, change, reload } = useWallpaperPermissions(
  () => props.cell,
  (key) => {
    const [label, hint] = channels[key]
    return ElMessageBox.confirm(
      t(hint),
      t('permissionsConfirm', { name: props.cell.config.name, channel: t(label) }),
      {
        confirmButtonText: t('permissionsAllow'),
        cancelButtonText: t('cancel'),
        closeIcon: X
      }
    ).then(
      () => true,
      () => false
    )
  }
)
defineExpose({ saving })
</script>

<template>
  <p v-if="reading" role="status">{{ t('permissionsReading') }}</p>
  <div v-else-if="error" class="row" role="alert">
    <p class="error">{{ t(error) }}</p>
    <ElButton size="small" :disabled="disabled" @click="reload()">{{ t('retry') }}</ElButton>
  </div>
  <details v-else-if="review?.requested.length" :aria-busy="saving">
    <summary>
      <ChevronRight class="arrow" :size="16" aria-hidden="true" />
      <strong>{{ t('permissionsTitle') }}</strong>
      <span>
        {{
          t('permissionsCount', {
            granted: review.granted.length,
            requested: review.requested.length
          })
        }}
      </span>
    </summary>
    <p>{{ t('permissionsHint') }}</p>
    <section v-for="key in review.requested" :key="key">
      <div class="row">
        <span>{{ t(channels[key][0]) }}</span>
        <ElSwitch
          :aria-label="t(channels[key][0])"
          :disabled="disabled || saving"
          :model-value="review.granted.includes(key)"
          @change="change(key, Boolean($event))"
        />
      </div>
      <p>{{ t(channels[key][1]) }}</p>
    </section>
    <ElButton
      link
      type="primary"
      :disabled="disabled || saving || !review.granted.length"
      @click="change()"
      >{{ t('permissionsRevoke') }}</ElButton
    >
  </details>
  <p v-if="review?.granted.includes('audio.spectrum')" class="badge" role="status">
    <ShieldCheck :size="15" aria-hidden="true" />{{ t('permissionsAudioBadge') }}
  </p>
  <p v-if="review?.granted.includes('desktop.icons')" class="badge" role="status">
    <ShieldCheck :size="15" aria-hidden="true" />{{ t('permissionsIconsBadge') }}
  </p>
</template>

<style scoped>
details {
  margin-top: 8px;
  border-top: 1px solid var(--bd-color);
  font-size: 13px;
}
.row,
summary,
.badge {
  display: flex;
  align-items: center;
  gap: 8px;
}
summary {
  cursor: pointer;
  padding: 12px 0 4px;
  list-style: none;
}
summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
details[open] .arrow {
  transform: rotate(90deg);
}
.row {
  justify-content: space-between;
}
summary span {
  margin-left: auto;
}
section {
  margin-block: 9px;
}
p,
summary span {
  margin-block: 3px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.5;
}
.badge,
summary:hover {
  color: var(--accent);
}
.error {
  color: var(--danger);
}
</style>
