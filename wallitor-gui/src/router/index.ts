import { createRouter, createWebHistory } from 'vue-router'
import { noFolder } from '@/ts/library'
import HomeView from '../views/HomeView.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView
    },
    {
      path: '/favorites',
      name: 'favorites',
      component: HomeView,
      props: { favorites: true }
    },
    {
      path: '/folders',
      name: 'folders',
      component: () => import('../views/FoldersView.vue')
    },
    {
      path: '/folders/view',
      name: 'folder',
      component: HomeView,
      props: (route) => ({
        folder: (typeof route.query.name === 'string' && route.query.name) || noFolder
      })
    },
    {
      path: '/workshop',
      name: 'workshop',
      component: () => import('../views/WorkshopView.vue')
    },
    {
      path: '/displays',
      name: 'displays',
      component: () => import('../views/DisplaysView.vue')
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('../views/SettingsView.vue')
    }
  ]
})

export default router
