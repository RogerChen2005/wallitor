<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElButton, ElDropdown, ElDropdownItem, ElDropdownMenu, ElMessage } from 'element-plus'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Ellipsis,
  ExternalLink,
  SearchX,
  Server,
  WifiOff
} from '@lucide/vue'
import { invoke } from '@tauri-apps/api/core'
import WorkshopSpotlight from '../../../workshop/shared/WorkshopSpotlight.vue'
import TagFilter from '../../../workshop/shared/TagFilter.vue'
import WorkshopCard from '../../../workshop/shared/WorkshopCard.vue'
import LibraryToolbar from '@/components/LibraryToolbar.vue'
import WorkshopDetail from '@/components/WorkshopDetail.vue'
import WorkshopSourceDialog from '@/components/WorkshopSourceDialog.vue'
import { errorMessage, locale, t } from '@/i18n'
import { useWallpaperStore } from '@/store'
import { officialWorkshop, workshopSource } from '@/ts/workshop'
import { linkedCopies, useWorkshopCatalog, useWorkshopHome } from '@/ts/workshopCatalog'

const store = useWallpaperStore()
const route = useRoute()
const router = useRouter()
const lang = computed(() => (locale.value === 'en' ? 'en' : 'zh'))
const id = computed(() => (typeof route.query.id === 'string' ? route.query.id : ''))
const version = computed(() =>
  typeof route.query.version === 'string' ? route.query.version : undefined
)
const source = ref('')
const sourceLabel = computed(() =>
  source.value === officialWorkshop ? t('workshopOfficial') : source.value
)
const sourceError = ref('')
const editing = ref(false)
const installing = ref(false)
const detailRevision = ref(0)
const copies = computed(() => linkedCopies(store.wpList, source.value))
const all = ref(false)
const catalog = ref<HTMLElement>()
const detail = (id: string) => ({ name: 'workshop', query: { id } })
const homePage = useWorkshopHome(
  source,
  computed(() => !id.value && !all.value)
)
const home = homePage.home
const list = useWorkshopCatalog(
  source,
  computed(() => !!id.value || !all.value)
)
const { query, tag, tags, filtered, next, clear, more } = list
const items = computed(() => (all.value ? list.items.value : (home.value?.latest ?? [])))
const loading = computed(() => (all.value ? list.loading.value : homePage.loading.value))
const failure = computed(() => (all.value ? list.failure.value : homePage.failure.value))

function switchTab(browse: boolean) {
  if (all.value === browse) return
  all.value = browse
  if (!browse) clear()
}

function search(value: string) {
  if (value.trim()) switchTab(true)
  query.value = value
}
watch([all, source, tag, query], () => catalog.value?.scrollTo(0, 0))

let read = 0
async function readSource() {
  const request = ++read
  sourceError.value = ''
  try {
    const result = await workshopSource()
    if (request === read) source.value = result
  } catch (error) {
    if (request === read) sourceError.value = errorMessage(error)
  }
}

function saved(baseUrl: string) {
  read++
  editing.value = false
  sourceError.value = ''
  if (source.value === baseUrl) return
  clear()
  source.value = baseUrl
}

function refreshView() {
  if (!source.value) void readSource()
  else if (id.value) detailRevision.value++
  else if (all.value) list.refresh()
  else homePage.refresh()
}

async function workshopAction(action: string) {
  if (installing.value) return
  if (action === 'source') {
    editing.value = true
  } else if (action === 'publish' && source.value) {
    try {
      await invoke('open_workshop_publish', {
        expectedBaseUrl: source.value,
        english: lang.value === 'en'
      })
    } catch (error) {
      ElMessage.error(errorMessage(error))
    }
  }
}

readSource()
onUnmounted(() => {
  read++
})
</script>

<template>
  <main class="page workshop">
    <LibraryToolbar
      :model-value="query"
      @update:model-value="search"
      :heading="t('workshop')"
      :total="sourceLabel"
      :search-label="id ? '' : t('workshopSearch')"
      :search-limit="80"
      :refresh-hint="t('workshopRefreshList')"
      :busy="installing || (loading && !id)"
      :refreshing="loading && !id"
      @refresh="refreshView"
    >
      <ElButton
        v-if="id"
        class="back"
        text
        :icon="ArrowLeft"
        @click="router.push({ name: 'workshop' })"
        >{{ t('workshopBrowse') }}</ElButton
      >
      <template #actions>
        <ElDropdown
          trigger="click"
          placement="bottom-end"
          :disabled="installing"
          @command="workshopAction"
        >
          <ElButton
            :icon="Ellipsis"
            :disabled="installing"
            :title="t('viewMore')"
            :aria-label="t('viewMore')"
          />
          <template #dropdown>
            <ElDropdownMenu>
              <ElDropdownItem command="publish" :icon="ExternalLink" :disabled="!source">
                {{ t('workshopPublish') }}
              </ElDropdownItem>
              <ElDropdownItem command="source" :icon="Server">{{
                t('workshopSource')
              }}</ElDropdownItem>
            </ElDropdownMenu>
          </template>
        </ElDropdown>
      </template>
    </LibraryToolbar>
    <div v-if="!source" class="state" role="status">
      <p>{{ sourceError || t('workshopLoad') }}</p>
      <ElButton v-if="sourceError" @click="readSource">{{ t('retry') }}</ElButton>
    </div>
    <nav v-if="source && !id" class="sections" :aria-label="t('workshop')">
      <button :aria-pressed="!all" @click="switchTab(false)">{{ t('workshopHome') }}</button>
      <button :aria-pressed="all" @click="switchTab(true)">{{ t('workshopAll') }}</button>
    </nav>
    <section ref="catalog" v-show="source && !id" class="catalog" :aria-label="t('wallpapers')">
      <template v-if="!all && home">
        <WorkshopSpotlight :data="home" :lang="lang" :detail="detail" compact />
        <div v-if="items.length" class="latest">
          <h2>{{ t('workshopLatest') }}</h2>
          <button @click="switchTab(true)">{{ t('workshopViewAll') }} <ArrowRight /></button>
        </div>
      </template>
      <TagFilter
        v-if="all && tags.length"
        :key="source"
        :lang="lang"
        :tags="tags"
        :selected="tag"
        @select="tag = $event"
      />
      <div v-if="items.length" class="grid" :class="{ recent: !all }">
        <button
          v-for="work in items"
          class="work"
          :key="work.id"
          :title="work.title"
          @click="router.push(detail(work.id))"
        >
          <WorkshopCard :item="work" :lang="lang">
            <template
              #badge
              v-if="
                copies.get(work.id)?.some((cell) => cell.config.workshop?.version === work.version)
              "
            >
              <span class="installed"><Check :size="13" />{{ t('workshopInLibrary') }}</span>
            </template>
          </WorkshopCard>
        </button>
      </div>
      <div v-if="loading || failure || (all && next) || !items.length" class="state" role="status">
        <p v-if="loading">{{ t('workshopLoad') }}</p>
        <template v-else-if="failure">
          <WifiOff :size="36" />
          <p>{{ failure }}</p>
          <ElButton @click="all ? more() : homePage.refresh()">{{ t('retry') }}</ElButton>
          <ElButton v-if="!all" text @click="switchTab(true)">{{ t('workshopAll') }}</ElButton>
        </template>
        <ElButton v-else-if="all && next" @click="more">{{ t('workshopMore') }}</ElButton>
        <template v-else>
          <SearchX :size="38" />
          <p>{{ t(filtered ? 'workshopNoMatches' : 'workshopEmpty') }}</p>
          <ElButton v-if="filtered" @click="clear">{{ t('clearFilters') }}</ElButton>
        </template>
      </div>
    </section>
    <WorkshopDetail
      v-if="source && id"
      :key="JSON.stringify([source, id, version, locale, detailRevision])"
      :id="id"
      :version="version"
      :source="source"
      :copies="copies.get(id) ?? []"
      @installing="installing = $event"
    />
    <WorkshopSourceDialog
      v-if="editing"
      :current="source"
      @close="editing = false"
      @saved="saved"
    />
  </main>
</template>

<style scoped>
.workshop {
  display: flex;
  flex-direction: column;
  --ws-accent: var(--accent);
  --ws-ink: var(--text-color);
  --ws-muted: var(--muted);
  --ws-line: var(--bd-color);
  --ws-tint: var(--accent-fill);
  --ws-surface: var(--surface);
  --ws-selected: var(--el-color-primary);
}
.back {
  color: var(--accent);
  padding-inline: 6px;
}
.sections {
  display: flex;
  align-self: flex-start;
  background: color-mix(in srgb, var(--muted) 8%, transparent);
  padding: 3px;
  border-radius: 11px;
  margin-bottom: 12px;
}
.sections button {
  padding: 5px 18px;
  border-radius: 8px;
  color: var(--muted);
  font-weight: 600;
}
.sections button:hover {
  color: var(--accent);
}
.sections button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--panel);
  box-shadow: var(--control-shadow);
}
.latest,
.latest button {
  display: flex;
  align-items: center;
  gap: 6px;
}
.latest {
  justify-content: space-between;
  margin: clamp(20px, 2vw, 32px) 0 12px;
}
.latest button {
  color: var(--accent);
  font-size: 13px;
  padding: 4px;
}
.latest button:hover {
  text-decoration: underline;
}
.grid.recent {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
@media (min-width: 1060px) {
  .grid.recent {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.workshop :deep(.toolbar .search) {
  width: clamp(246px, 26vw, 326px);
  flex-shrink: 0;
}
.catalog {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 5px 8px 5px 5px;
  margin-left: -5px;
  display: flex;
  flex-direction: column;
}
.catalog :deep(.tag-filter) {
  margin-bottom: 20px;
}
.catalog :deep(.tag-filter button) {
  padding: 0.35em 0.76em;
}
.grid {
  display: grid;
  gap: 24px 18px;
  grid-template-columns: repeat(auto-fill, minmax(clamp(246px, 21vw, 350px), 1fr));
}
.work {
  display: block;
  min-width: 0;
  border-radius: 12px;
  font-size: 15px;
}
.installed {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #fff;
  padding: 3px 8px;
  border-radius: 20px;
  background: rgb(13 31 61 / 75%);
  font-size: 12px;
}
.state {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  flex: 1;
  gap: 14px;
  color: var(--muted);
  padding: 25px 0;
}
@media (prefers-reduced-motion: no-preference) {
  .work {
    transition: transform 0.18s ease;
  }
  .work:hover {
    transform: translateY(-2px);
  }
}
</style>
