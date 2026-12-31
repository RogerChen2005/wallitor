<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { LogOut, MailPlus, Shield } from '@lucide/vue'
import { accountLocation, session, signOut } from '../api/account'
import HeaderMenu from './HeaderMenu.vue'

const { lang } = defineProps<{ lang: 'zh' | 'en' }>()
const zh = lang === 'zh'
const route = useRoute()
const busy = ref(false)
const failed = ref(false)

async function logout() {
  busy.value = true
  failed.value = false
  try { await signOut() }
  catch { failed.value = true }
  finally { busy.value = false }
}
</script>

<template>
  <HeaderMenu v-if="session" class="account-menu" :label="(zh ? '账号 · ' : 'Account · ') + session.username">
    <template #trigger>
      <span class="avatar" aria-hidden="true">{{ session.username.slice(0,1).toUpperCase() }}</span>
    </template>
    <template #default="{ close }">
      <span class="account-username" :title="session.username">{{ session.username }}</span>
      <RouterLink v-if="session.isAdmin" class="nav-admin"
        :to="{ name:'admin', query:zh ? {} : {lang} }" @click="close">
        <Shield :size="17" aria-hidden="true" />
        {{ zh ? '管理后台' : 'Administration' }}
      </RouterLink>
      <RouterLink v-if="!session.hasEmail" class="account-bind" :to="accountLocation('bind', route)" @click="close">
        <MailPlus :size="17" aria-hidden="true" />
        {{ zh ? '绑定邮箱' : 'Link email' }}
      </RouterLink>
      <button class="account-logout" type="button" :disabled="busy" @click="logout">
        <LogOut :size="17" aria-hidden="true" />
        {{ zh ? '退出登录' : 'Sign out' }}
      </button>
      <span v-if="failed" class="account-error" role="alert">
        {{ zh ? '退出失败，请重试。' : 'Sign out failed. Try again.' }}
      </span>
    </template>
  </HeaderMenu>
  <RouterLink v-else-if="session === null" class="account-login" :to="accountLocation('login', route)">
    {{ zh ? '登录' : 'Sign in' }}
  </RouterLink>
</template>

<style scoped>
.avatar {
  display:grid;
  place-items:center;
  width:30px;
  height:30px;
  border-radius:50%;
  color:var(--blue);
  background:var(--tint);
  font-size:.92rem;
  font-weight:800;
}
.account-username {
  display:block;
  width:clamp(176px,20vw,238px);
  padding:8px 11px 11px;
  margin-bottom:5px;
  border-bottom:1px solid var(--line);
  overflow:hidden;
  white-space:nowrap;
  text-overflow:ellipsis;
  color:var(--ink);
  font-weight:750;
}
.account-login {
  border-radius:10px;
  padding:6px 12px;
  font-size:.9rem;
  font-weight:700;
  color:var(--text);
  border:1px solid var(--line);
}
.account-login:hover {color:var(--blue);background:var(--soft)}
.account-logout:disabled {cursor:default; opacity:.65}
.account-error {
  display:block;
  padding:8px 11px;
  color:light-dark(#b22828,#ffabab);
  font-size:.82rem;
}
</style>
