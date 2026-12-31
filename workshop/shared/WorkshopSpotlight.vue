<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { ArrowRight, ChevronLeft, ChevronRight, Download, Flame, Sparkles } from '@lucide/vue'
import type { WorkshopHome } from './types'

const { data, lang, detail, compact } = defineProps<{
  data: WorkshopHome
  lang: 'zh' | 'en'
  detail: (id: string) => RouteLocationRaw
  compact?: boolean
}>()
const zh = computed(() => lang === 'zh')
const index = ref(0)
const pick = computed(() => data.featured[index.value])
watch(() => data.featured, () => { index.value = 0 })
const rankings = computed(() => {
  const { top, popular } = data
  return top.concat(popular.filter(work => !top.some(item => item.id === work.id))).slice(0, 4)
})
function cycle(direction: number) {
  const total = data.featured.length
  index.value = (index.value + direction + total) % total
}
</script>

<template>
  <div v-if="pick" class="discovery" :class="{ compact }">
    <section class="hero" :aria-label="zh?'今日推荐':'Daily picks'">
      <Transition name="slide">
        <RouterLink class="feature" :key="pick.id" :to="detail(pick.id)">
          <img referrerpolicy="no-referrer" :src="pick.coverUrl" alt="" fetchpriority="high"/>
          <div class="hero-copy">
            <component :is="compact ? 'h2' : 'h1'">{{ pick.title }}</component>
            <p>{{ pick.author }}<span v-if="pick.tags.length"> · {{ pick.tags.slice(0,3).join(' / ') }}</span></p>
            <span class="hero-view">{{ zh?'查看壁纸':'View wallpaper' }} <ArrowRight :size="17"/></span>
          </div>
        </RouterLink>
      </Transition>
      <span class="pick-badge"><Sparkles :size="16"/>{{ zh?'今日推荐':'Daily picks' }}</span>
      <div v-if="data.featured.length>1" class="hero-controls">
        <button v-for="(work,i) in data.featured" :key="work.id" class="dot" :aria-label="work.title" :aria-pressed="index===i" @click="index=i"></button>
        <button class="hero-prev" :aria-label="zh?'上一张':'Previous'" @click="cycle(-1)"><ChevronLeft :size="19"/></button>
        <button class="hero-next" :aria-label="zh?'下一张':'Next'" @click="cycle(1)"><ChevronRight :size="19"/></button>
      </div>
    </section>
    <section class="rankings">
      <div class="section-heading">
        <h2><Flame :size="22" fill="currentColor"/>{{ zh?'今日 TOP':'Top today' }}</h2>
        <time :datetime="data.day" :title="zh?'北京时间':'UTC+8'">{{ data.day.slice(5).replace('-',' / ') }}</time>
      </div>
      <div class="rank-list">
        <template v-for="(item,i) in rankings" :key="item.id">
          <p v-if="i===data.top.length" class="popular-caption">{{ i?(zh?'累计人气':'Popular all time'):(zh?'今日暂无下载，按累计人气展示':'No downloads today · All-time picks') }}</p>
          <RouterLink :to="detail(item.id)">
            <strong>{{ String(i+1).padStart(2,'0') }}</strong>
            <img referrerpolicy="no-referrer" alt="" :src="item.coverUrl"/>
            <div>
              <h3>{{ item.title }}</h3>
              <span><Download :size="13"/>{{ i<data.top.length ? item.todayDownloads : item.downloads }}
                {{ i<data.top.length ? (zh?'今日下载':'today') : (zh?'累计下载':'all time') }}</span>
            </div>
          </RouterLink>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.discovery {
  display:grid;
  grid-template-columns:minmax(0,2.06fr) minmax(300px,1fr);
  gap:clamp(24px,3.1vw,44px);
}
.hero {
  position:relative;
  overflow:hidden;
  isolation:isolate;
  border-radius:23px;
  min-height:380px;
  aspect-ratio:1.92;
  width:100%;
  background:#1e304d;
  color:#fff;
}
.feature,.feature img,.feature::after {position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.feature {isolation:isolate}
.feature::after {
  content:'';
  background:linear-gradient(0deg,rgba(6,13,34,.7),transparent 65%),linear-gradient(58deg,rgba(8,20,49,.55),transparent 52%);
}
.hero-copy {position:absolute;z-index:1;bottom:8%;left:5%;right:5%}
#main .hero h1 {font-size:clamp(2rem,3.4vw,3rem);text-shadow:0 2px 15px #0003}
.hero-copy p,.hero-copy :is(h1,h2),.rank-list h3 {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hero-copy p {font-size:.93rem;margin:10px 0 24px;font-weight:540}
.hero-view,.pick-badge,.hero-controls,.section-heading,.section-heading h2,
.rank-list span {
  display:flex;align-items:center;gap:8px
}
.hero-view,.pick-badge {width:fit-content;border-radius:999px;font-weight:680}
.hero-view {background:white;color:#172543;padding:10px 19px;font-size:.91rem}
.hero-view svg {transition:transform .2s ease}
.feature:hover .hero-view svg {transform:translateX(3px)}
.pick-badge {position:absolute;top:6%;left:4%;font-size:.86rem;padding:7px 14px;backdrop-filter:blur(16px);background:#0e1c3b66;pointer-events:none;border:1px solid #ffffff33}
.hero-controls {position:absolute;bottom:8%;right:4%;gap:5px}
.hero-controls button {display:grid;place-items:center;height:38px;width:38px;border-radius:50%;background:#17233b61;backdrop-filter:blur(10px)}
.hero-controls button:hover {background:#182334aa}
.hero-controls .dot {height:32px;width:12px;background:none;backdrop-filter:none}
.dot::before {content:"";background:#ffffff82;border-radius:8px;width:7px;height:7px;transition:width .24s}
.hero-controls .dot[aria-pressed=true],.dot[aria-pressed=true]::before {width:24px}
.dot[aria-pressed=true]::before,.dot:hover::before {background:white}
.hero-prev {margin-left:10px}
#main .feature:focus-visible {outline-color:white;outline-offset:-5px;border-radius:inherit}
.section-heading {justify-content:space-between}
.section-heading h2 {font-weight:800;line-height:1.35;letter-spacing:-.02em;font-size:clamp(1.3rem,1.8vw,1.55rem)}
.rankings {display:flex;flex-direction:column;gap:12px;min-width:0}
.rankings h2 svg {color:#ff693e}
.rankings time,.popular-caption {color:var(--ws-muted,var(--muted));font-size:.82rem}
.rankings time {font-weight:660;font-variant-numeric:tabular-nums}
.popular-caption {line-height:1.3}
.rank-list {display:flex;flex:1;flex-direction:column;gap:8px;justify-content:space-between}
.rank-list a {display:grid;grid-template-columns:24px minmax(88px,32%) minmax(0,1fr);align-items:center;gap:clamp(10px,1vw,16px);border-radius:10px}
.rank-list a > div {min-width:0}
.rank-list a:hover h3 {color:var(--ws-accent,var(--blue))}
.rank-list a:hover img {transform:scale(1.04)}
.rank-list img {width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:10px;transition:transform .25s ease}
.rank-list strong {font-style:italic;font-size:1.16rem;color:var(--ws-muted,var(--muted));letter-spacing:-.04em;text-align:center}
.rank-list a:first-of-type strong {color:var(--ws-accent,var(--blue))}
.rank-list h3 {font-size:1rem;font-weight:730}
.rank-list span {font-size:.82rem;color:var(--ws-muted,var(--muted));font-weight:530}
.rank-list span {margin-top:5px;gap:6px}
@media(max-width:960px){
  .discovery:not(.compact) {grid-template-columns:1fr}
  .discovery:not(.compact) .hero {min-height:0}
  .discovery:not(.compact) .rank-list {display:grid;grid-template-columns:1fr 1fr;gap:16px}
  .discovery:not(.compact) .popular-caption {grid-column:1/-1}
  .discovery:not(.compact) .rank-list a {grid-template-columns:21px minmax(80px,30%) minmax(0,1fr)}
}
@media(max-width:640px){
  .discovery:not(.compact) .hero {min-height:290px;aspect-ratio:1.38;border-radius:16px}
  .discovery:not(.compact) .hero-copy p {font-size:.82rem;margin-bottom:18px}
  .discovery:not(.compact) .hero-view {font-size:.81rem;padding:9px 13px}
  .discovery:not(.compact) .hero-controls button {width:33px;height:33px}
  .discovery:not(.compact) .hero-controls {gap:3px}
  .discovery:not(.compact) .hero-prev {margin-left:4px}
  .discovery:not(.compact) .rank-list {gap:13px}
  .discovery:not(.compact) .rank-list a {grid-template-columns:minmax(0,1fr);gap:6px;position:relative}
  .discovery:not(.compact) .rank-list strong {position:absolute;left:6px;top:6px;z-index:1;background:#122340ab;padding:0 7px;border-radius:5px;font-size:.84rem}
  .discovery:not(.compact) .rank-list a strong {color:white!important}
  .discovery:not(.compact) .rank-list img {aspect-ratio:16/9}
  .discovery:not(.compact) .rank-list h3 {font-size:.94rem}
  .discovery:not(.compact) .rank-list span {margin-top:1px}
}
@media(max-width:400px){.hero-controls .dot {display:none}}
@media(prefers-reduced-motion:no-preference){
  .slide-enter-active,.slide-leave-active {transition:opacity .42s ease,transform .65s cubic-bezier(.18,.8,.22,1)}
  .slide-enter-from {opacity:0;transform:scale(1.045)}
  .slide-leave-to {opacity:0}
  .slide-leave-active {pointer-events:none}
}

/* The desktop app keeps the two columns even in its 800 × 600 window. */
.compact {
  grid-template-columns:minmax(0,2fr) minmax(238px,1fr);
  gap:clamp(16px,2.1vw,32px);
}
.compact a {color:inherit;text-decoration:none}
.compact a:focus-visible {outline:2px solid var(--ws-accent);outline-offset:2px}
.compact .feature:focus-visible {outline-color:white;outline-offset:-4px}
.compact .hero {min-height:clamp(264px,29.25vw,390px);aspect-ratio:auto;border-radius:16px}
.compact .hero-copy h2 {font-size:clamp(24px,2.5vw,36px);line-height:1.2;font-weight:700}
.compact .hero-copy p {font-size:14px;margin:6px 0 16px}
.compact .hero-view {font-size:13px;padding:7px 14px}
.compact .pick-badge {font-size:13px;padding:5px 11px}
.compact .hero-controls {gap:3px}
.compact .hero-controls button:not(.dot) {height:32px;width:32px}
.compact .hero-prev {margin-left:7px}
.compact .rankings {gap:9px}
.compact .section-heading h2 {font-size:18px;font-weight:650}
.compact .rankings time,.compact .popular-caption,.compact .rank-list span {font-size:12px}
.compact .rank-list {gap:7px}
.compact .rank-list a {
  grid-template-columns:20px clamp(72px,9.2vw,132px) minmax(0,1fr);
  gap:clamp(8px,1vw,14px);
}
.compact .rank-list strong {font-size:16px}
.compact .rank-list img {height:clamp(44px,5.4vw,76px);border-radius:8px}
.compact .rank-list h3 {margin:0;font-size:clamp(14px,1.15vw,16px);font-weight:650}
.compact .rank-list span {margin-top:2px}
</style>
