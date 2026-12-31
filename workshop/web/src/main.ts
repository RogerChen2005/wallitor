import { createApp } from 'vue'
import { createRouter, createWebHistory, START_LOCATION } from 'vue-router'
import WorkshopBrowser from './components/WorkshopBrowser.vue'
import '@fontsource-variable/manrope'
import './styles/base.css'
import './styles/workshop.css'
import './styles/discovery.css'
import App from './App.vue'
import logo from '../../../wallitor-gui/src/assets/logo.svg'

const lang = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'zh'
const icon = document.createElement('link')
icon.rel = 'icon'
icon.href = logo
document.head.append(icon)
document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
document.title = (lang === 'en' ? 'Workshop' : '创意工坊') + ' · Wallitor'
const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: WorkshopBrowser,
      beforeEnter: to => !to.query.id && (to.query.q || to.query.tag) ? { name: 'all', query: to.query } : true },
    { path: '/all/', name: 'all', component: WorkshopBrowser },
    { path: '/mine/', name: 'mine', component: WorkshopBrowser },
    { path: '/admin/', name: 'admin', component: WorkshopBrowser },
    ...['login','register','reset','bind'].map(name => ({
      path:'/' + name + '/', name, meta:{account:true},
      component: () => import('./components/AccountPage.vue')
    })),
    { path: '/:unknown(.*)', redirect: '/' }
  ],
  scrollBehavior(to, from, saved) {
    if (from === START_LOCATION || (to.path === from.path && to.query.id === from.query.id)) return
    return saved || { top: 0 }
  }
})
createApp(App, { lang }).use(router).mount('#app')
