<script setup lang="ts">
import { computed, onUnmounted, shallowRef, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ElButton } from 'element-plus'
import { Check, Download, ShieldCheck, WifiOff } from '@lucide/vue'
import { useRouter } from 'vue-router'
import RatingBadge from '../../../workshop/shared/RatingBadge.vue'
import type { WorkshopItem } from '../../../workshop/shared/types'
import { errorMessage, locale, t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { channels } from '@/ts/apiChannels'
import type { Cell } from '@/ts/types'
import { installFromWorkshop } from '@/ts/workshop'

const { id, version, source, copies } = defineProps<{
  id: string
  version?: string
  source: string
  copies: Cell[]
}>()
const emit = defineEmits<{ installing: [active: boolean] }>()
const router = useRouter()
const store = useWallpaperStore()
const busy = ref(false)
const failure = ref('')
const work = shallowRef<WorkshopItem>()
const installed = computed(() =>
  copies.some((c) => c.config.workshop?.version === work.value?.version)
)
// A version-specific link must not downgrade a wallpaper. If several copies are
// installed, let the user update a specific copy from its library inspector.
const update = computed(() =>
  !version && copies.length === 1 && !installed.value ? copies[0] : undefined
)
const label = computed(() => {
  if (update.value) return t('startUpdate', { version: work.value!.version })
  return t(copies.length ? 'workshopSaveCopy' : 'workshopDownload')
})
const access = computed(() =>
  work.value?.permissions.map((key) =>
    Object.hasOwn(channels, key) ? t(channels[key as keyof typeof channels][0]) : key
  )
)
let disposed = false

async function load() {
  failure.value = ''
  try {
    const item = await invoke<WorkshopItem>('workshop_detail', {
      id,
      version,
      language: locale.value
    })
    if (item.id !== id || (version && item.version !== version))
      throw new Error(t('workshopMismatch'))
    work.value = item
  } catch (error) {
    failure.value = errorMessage(error)
  }
}

async function download() {
  if (!work.value || busy.value || installed.value) return
  busy.value = true
  emit('installing', true)
  try {
    await installFromWorkshop(store, update.value ?? id, () => !disposed, {
      baseUrl: source,
      expectedVersion: work.value.version,
      version
    })
  } finally {
    busy.value = false
    if (!disposed) emit('installing', false)
  }
}
load()
onUnmounted(() => {
  disposed = true
  emit('installing', false)
})
</script>

<template>
  <article v-if="work" class="detail">
    <div class="preview">
      <img :src="work.coverUrl" width="960" height="540" alt="" referrerpolicy="no-referrer" />
      <div class="metrics">
        <RatingBadge
          :average="work.ratingAverage"
          :count="work.ratingCount"
          :lang="locale === 'en' ? 'en' : 'zh'"
        />
        <span
          ><Download :size="15" />{{
            t('workshopDownloads', { count: work.downloads.toLocaleString() })
          }}</span
        >
      </div>
      <div class="source">{{ t('workshopSource') }} · {{ source }}</div>
    </div>
    <div class="summary">
      <h2>{{ work.title }}</h2>
      <p class="byline">{{ work.author }} · v{{ work.version }}</p>
      <div v-if="work.tags.length" class="tags">
        <span v-for="tag in work.tags" :key="tag">{{ tag }}</span>
      </div>
      <p class="copy">{{ work.description }}</p>
      <div v-if="work.notes" class="notes">
        <strong>{{ t('workshopNotes') }}</strong>
        <p class="copy">{{ work.notes }}</p>
      </div>
      <div class="access">
        <strong><ShieldCheck :size="17" />{{ t('permissionsTitle') }}</strong>
        <p>
          {{ access?.length ? access.join(locale === 'en' ? ', ' : '、') : t('workshopNoAccess') }}
        </p>
      </div>
      <div v-if="installed" class="actions">
        <span><Check :size="17" />{{ t('workshopInLibrary') }}</span>
        <ElButton @click="router.push({ name: 'home' })">{{ t('back') }}</ElButton>
      </div>
      <ElButton
        v-else-if="work.downloadUrl && work.sha256"
        type="primary"
        class="download"
        :icon="Download"
        :loading="busy"
        :disabled="
          store.busy || store.loading || store.applying || store.updating || !store.settingsReady
        "
        @click="download"
        >{{ label }}</ElButton
      >
      <p v-else role="status">{{ t('workshopNoRelease') }}</p>
      <p class="requires">{{ t('workshopRequires', { version: work.minAppVersion }) }}</p>
    </div>
  </article>
  <div v-else class="state" role="status">
    <template v-if="failure"
      ><WifiOff :size="34" />
      <p>{{ failure }}</p>
      <ElButton @click="load">{{ t('retry') }}</ElButton></template
    >
    <p v-else>{{ t('workshopLoad') }}</p>
  </div>
</template>

<style scoped>
.detail {
  overflow: auto;
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(310px, 1fr);
  align-items: start;
  gap: clamp(18px, 2.1vw, 36px);
  margin-top: 6px;
  padding-right: 8px;
  overflow-wrap: anywhere;
}
.preview {
  position: sticky;
  top: 0;
}
.preview img {
  width: 100%;
  height: auto;
  display: block;
  aspect-ratio: 16/9;
  object-fit: cover;
  border-radius: 16px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.metrics,
.metrics span,
.tags,
.actions,
.actions span,
.access strong {
  display: flex;
  align-items: center;
  gap: 7px;
}
.metrics,
.actions {
  justify-content: space-between;
  flex-wrap: wrap;
}
.metrics,
.source,
.requires,
.byline,
.state {
  color: var(--muted);
}
.metrics {
  margin: 14px 0 10px;
}
.metrics > span,
.source,
.requires,
.access p {
  font-size: 13px;
}
.summary {
  background: var(--surface);
  border: 1px solid var(--bd-color);
  border-radius: 16px;
  padding: clamp(16px, 1.6vw, 26px);
  display: flex;
  flex-direction: column;
  gap: 13px;
}
h2 {
  font-size: 22px;
  line-height: 1.35;
}
.byline {
  margin-top: -8px;
}
.tags {
  flex-wrap: wrap;
}
.tags span {
  color: var(--accent);
  background: var(--accent-fill);
  font-size: 12px;
  padding: 3px 8px;
  border-radius: 6px;
}
.copy {
  line-height: 1.65;
  white-space: pre-wrap;
}
.access {
  border-top: 1px solid var(--bd-color);
  padding-top: 13px;
}
.access p,
.notes p {
  margin-top: 5px;
  color: var(--muted);
}
.actions span {
  color: var(--accent);
  font-weight: 600;
}
.download {
  height: 38px;
  font-weight: 600;
}
.requires {
  text-align: center;
  margin-top: -5px;
}
.state {
  margin: auto;
  display: grid;
  justify-items: center;
  gap: 15px;
}
</style>
