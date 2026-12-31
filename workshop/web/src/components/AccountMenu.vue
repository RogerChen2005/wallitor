<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { LogOut, MailPlus } from '@lucide/vue'
import { accountLocation, session, signOut } from '../api/account'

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
  <div class="account-menu">
    <template v-if="session">
      <span class="account-username" :title="session.username">{{ session.username }}</span>
      <RouterLink v-if="!session.hasEmail" class="account-bind" :to="accountLocation('bind', route)"
        :aria-label="zh ? '绑定邮箱' : 'Link email'" :title="zh ? '绑定邮箱' : 'Link email'">
        <MailPlus :size="17" aria-hidden="true" />
        <span>{{ zh ? '绑定邮箱' : 'Link email' }}</span>
      </RouterLink>
      <button class="account-logout" type="button" :aria-label="zh ? '退出' : 'Sign out'"
        :title="zh ? '退出' : 'Sign out'" :disabled="busy" @click="logout">
        <LogOut :size="17" aria-hidden="true" />
        <span>{{ zh ? '退出' : 'Sign out' }}</span>
      </button>
      <span v-if="failed" class="account-error" role="alert">
        {{ zh ? '退出失败，请重试。' : 'Sign out failed. Try again.' }}
      </span>
    </template>
    <RouterLink v-else-if="session === null" class="account-login" :to="accountLocation('login', route)">
      {{ zh ? '登录' : 'Sign in' }}
    </RouterLink>
  </div>
</template>

<style scoped>
.account-menu, .account-login, .account-logout, .account-bind {
  display:flex;
  align-items:center;
  gap:.45rem;
}
.account-menu {
  position:relative;
  max-width:276px;
  font-size:.9rem;
  white-space:nowrap;
}
.account-username {
  overflow:hidden;
  text-overflow:ellipsis;
  max-width:min(10vw, 8rem);
  color:var(--ink);
  font-weight:650;
}
.account-login, .account-logout, .account-bind {
  border-radius:10px;
  min-height:36px;
  padding:8px;
}
.account-login, .account-bind {
  background:var(--tint);
  color:var(--blue);
  font-weight:700;
}
.account-login {padding:6px 15px}
.account-bind {font-size:.86rem}
.account-logout {color:var(--muted)}
.account-logout:hover, .account-login:hover, .account-bind:hover {
  color:var(--blue);
  background:var(--soft);
}
.account-logout:disabled {cursor:default; opacity:.65}
.account-error {
  position:absolute;
  right:0;
  top:100%;
  padding:8px;
  background:var(--surface);
  color:light-dark(#b22828,#ffabab);
  border-radius:8px;
  box-shadow:0 2px 12px #0c193c20;
}
@media (max-width:1350px) {
  .account-bind span, .account-logout span {display:none}
  .account-username {max-width:8vw}
}
@media (max-width:640px) {.account-menu {gap:0}}
@media (max-width:480px) {.account-username {display:none}}
</style>
