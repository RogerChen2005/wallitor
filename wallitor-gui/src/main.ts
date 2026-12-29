import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import '@/style/global.css'
import App from './App.vue'
import router from './router'

// Cancel browser menus without swallowing the event that opens our own menu.
window.addEventListener('contextmenu', (event) => event.preventDefault(), true)

createApp(App).use(createPinia()).use(router).mount('#app')
