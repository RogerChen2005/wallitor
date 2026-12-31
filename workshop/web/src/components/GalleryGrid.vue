<script setup lang="ts">
import { useRoute } from 'vue-router'
import type {Wallpaper} from '../api/client'
import WorkshopCard from '../../../shared/WorkshopCard.vue'
defineProps<{lang:'zh'|'en', items: Wallpaper[]}>()
const route = useRoute()
</script>
<template>
  <ul class="catalog-grid">
    <li v-for="(item,index) in items" :key="item.id" :style="{'--delay':(index%8)*35+'ms'}">
      <RouterLink :to="{path:route.path,query:{...route.query,id:item.id}}">
        <WorkshopCard :item="item" :lang="lang"/>
      </RouterLink>
    </li>
  </ul>
</template>
