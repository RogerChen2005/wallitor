import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import '@/style/global.css'
import App from './App.vue'
import router from './router'
import globalComponents from '@/components/install'

createApp(App).use(createPinia()).use(router).use(globalComponents).mount('#app')
