<script lang="ts">
// Keep the countdown across account routes without writing email addresses to storage.
const cooldowns = new Map<string, number>()
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Languages } from '@lucide/vue'
import logo from '../../../../wallitor-gui/src/assets/logo.svg'
import {
  accountLocation, accountReturn, authenticate, refreshSession, resumePublication, session,
  type AccountRoute
} from '../api/account'
import {
  bindEmail, requestBindingCode, requestRegistrationCode, requestResetCode, resetPassword
} from '../api/client'

const { lang } = defineProps<{ lang: 'zh' | 'en' }>()
const zh = computed(() => lang === 'zh')
const route = useRoute()
const router = useRouter()
const mode = route.name as AccountRoute
const login = mode === 'login'
const register = mode === 'register'
const signingIn = login || register
const newPassword = register || mode === 'reset'
const emailInput = ref<HTMLInputElement>()
const codeInput = ref<HTMLInputElement>()
const username = ref('')
const password = ref('')
const visible = ref(false)
const email = ref('')
const code = ref('')
const resetDone = ref(false)
const pending = ref<'sending' | 'saving'>()
const busy = computed(() => !!pending.value)
const error = ref('')
const status = ref('')
const otherLanguage = computed(() => router.resolve({
  name: mode, query: { ...route.query, lang: zh.value ? 'en' : undefined }
}).href)
const copy = computed(() => ({
  login: zh.value
    ? ['登录创意工坊', '登录后即可发布壁纸、评分和留言。', '登录']
    : ['Sign in to Workshop', 'Sign in to publish, rate and review wallpapers.', 'Sign in'],
  register: zh.value
    ? ['注册工坊账号', '用户名会公开显示，邮箱仅用于验证和找回密码。', '注册']
    : ['Create an account', 'Your username is public. Your email is for verification and recovery.', 'Register'],
  reset: zh.value
    ? ['找回密码', '用绑定的邮箱验证身份并设置新密码。', '重置密码']
    : ['Recover your account', 'Verify your email and choose a new password.', 'Reset password'],
  bind: zh.value
    ? ['绑定邮箱', '验证邮箱后，可以用它找回密码。', '确认绑定']
    : ['Link your email', 'Verify an email to use for password recovery.', 'Link email']
})[mode])

const cooldownKey = computed(() => mode + '/' + email.value.toLowerCase())
const remaining = ref(0)
let timer: number | undefined
function stopClock() { window.clearInterval(timer) }
function updateClock() {
  stopClock()
  const until = cooldowns.get(cooldownKey.value) ?? 0
  const tick = () => {
    remaining.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
    if (!remaining.value) stopClock()
  }
  tick()
  if (remaining.value) timer = window.setInterval(tick, 1000)
}
watch(cooldownKey, updateClock)
watch(email, () => { code.value = status.value = '' })

function fail(cause: unknown) {
  const key = (cause as {code?: string})?.code ?? ''
  const messages: Record<string, [string, string]> = {
    username_taken: ['用户名已被使用，请换一个。', 'This username is taken. Try another.'],
    invalid_credentials: ['请检查用户名和密码。', 'Check your username and password.'],
    login_failed: ['请检查用户名和密码。', 'Check your username and password.'],
    unauthorized: ['请重新登录。', 'Please sign in again.'],
    invalid_email: ['请检查邮箱地址。', 'Check your email address.'],
    email_taken: ['该邮箱已被使用。', 'This email address is already in use.'],
    invalid_code: ['验证码错误或已过期。', 'The code is incorrect or has expired.'],
    code_cooldown: ['请稍后再获取验证码。', 'Please wait before requesting a new code.'],
    mail_unavailable: ['邮件服务尚未启用，请联系管理员配置 SMTP。', 'Email is unavailable. Ask an administrator to configure SMTP.'],
    smtp_delivery: ['邮件发送失败，请稍后重试。', 'Email delivery failed. Try again later.']
  }
  if (mode === 'bind' && key === 'login_failed') {
    error.value = zh.value ? '当前密码不正确。' : 'Incorrect current password.'
    return
  }
  error.value = messages[key]?.[zh.value ? 0 : 1]
    ?? (zh.value ? '暂时无法连接账号服务，请稍后重试。' : 'Account service unavailable. Try again later.')
}

async function sendCode() {
  if (busy.value || remaining.value || !emailInput.value?.reportValidity()) return
  pending.value = 'sending'
  error.value = status.value = ''
  try {
    const send = register ? requestRegistrationCode
      : mode === 'reset' ? requestResetCode : requestBindingCode
    await send(email.value)
    cooldowns.set(cooldownKey.value, Date.now() + 60_000)
    if (route.name !== mode) return
    updateClock()
    code.value = ''
    status.value = mode === 'reset'
      ? (zh.value ? '如该邮箱已绑定账号，验证码将发送到邮箱。' : 'If this email is linked to an account, a code will arrive shortly.')
      : (zh.value ? '验证码已发送，请检查收件箱。' : 'Check your inbox for the code.')
    nextTick(() => codeInput.value?.focus())
  } catch (cause) {
    fail(cause)
  } finally {
    pending.value = undefined
  }
}

async function submit() {
  if (busy.value) return
  const size = Array.from(password.value).length
  if (signingIn && !/^[A-Za-z0-9_]{3,24}$/.test(username.value)) {
    error.value = zh.value ? '用户名需为 3 到 24 位英文字母、数字或下划线。' : 'Use 3–24 letters (A–Z), numbers or underscores.'
    return
  }
  if (size < 10 || size > 128) {
    error.value = zh.value ? '密码长度需为 10 到 128 个字符。' : 'Use 10–128 characters for your password.'
    return
  }
  pending.value = 'saving'
  error.value = status.value = ''
  try {
    if (mode === 'reset') {
      await resetPassword(email.value, password.value, code.value)
      password.value = code.value = ''
      resetDone.value = true
      status.value = zh.value ? '密码已重置，请用新密码登录。' : 'Password reset. Sign in with your new password.'
      return
    }
    if (mode === 'bind') {
      await bindEmail(email.value, password.value, code.value)
      await refreshSession()
    } else {
      await authenticate(username.value, password.value, register ? {email: email.value, code: code.value} : undefined)
    }
    if (route.name !== mode) return
    const request = route.query.publish
    if (signingIn && (request === 'new' || request === 'update')) resumePublication.value = request
    await router.replace(accountReturn(route))
  } catch (cause) {
    fail(cause)
  } finally {
    pending.value = undefined
  }
}

watch(session, user => {
  if (route.name !== mode || user === undefined || busy.value) return
  if (mode === 'bind' && !user) router.replace(accountLocation('login', route))
  else if (user && (mode !== 'bind' || user.hasEmail)) router.replace(accountReturn(route))
}, { immediate: true })

onMounted(() => {
  document.title = copy.value[0] + ' · Wallitor'
})
onUnmounted(() => {
  stopClock()
  for (const [key, expiry] of cooldowns) if (expiry <= Date.now()) cooldowns.delete(key)
})
</script>

<template>
  <div class="account-page">
    <img class="account-visual" src="../assets/account.webp" alt="" />
    <section class="account-side" aria-labelledby="account-title">
      <div class="account-nav">
        <RouterLink class="account-back" :to="accountReturn(route)">
          <ArrowLeft :size="17" aria-hidden="true" />{{ zh ? '返回工坊' : 'Back to Workshop' }}
        </RouterLink>
        <a class="account-language" :href="otherLanguage">
          <Languages :size="17" aria-hidden="true" />{{ zh ? 'English' : '简体中文' }}
        </a>
      </div>
      <div class="account-content">
        <RouterLink :to="accountReturn(route)" class="account-brand">
          <img :src="logo" width="36" height="36" alt="" />Wallitor
        </RouterLink>
        <h1 id="account-title">{{ copy[0] }}</h1>
        <div v-if="resetDone" class="account-reset-success">
          <p class="account-status" role="status"><CheckCircle2 :size="20" aria-hidden="true" /> {{ status }}</p>
          <RouterLink class="account-submit" :to="accountLocation('login', route)" replace>
            {{ zh ? '返回登录' : 'Back to sign in' }}
          </RouterLink>
        </div>
        <template v-else>
          <p class="account-intro">{{ copy[1] }}</p>
          <form class="account-form" method="post" @submit.prevent="submit" @input="error = ''">
            <fieldset :disabled="busy || session === undefined">
              <template v-if="signingIn">
                <label for="account-user">{{ zh ? '用户名' : 'Username' }}</label>
                <input id="account-user" v-model.trim="username" name="username" autocomplete="username"
                  spellcheck="false" autocapitalize="none" required autofocus
                  :aria-describedby="register ? 'username-rules' : undefined" />
                <small v-if="register" id="username-rules">
                  {{ zh ? '3 到 24 位英文字母、数字或下划线，不区分大小写。' : '3–24 letters (A–Z), numbers or underscores. Case insensitive.' }}
                </small>
              </template>
              <template v-if="!login">
                <label for="account-email">{{ zh ? '邮箱' : 'Email' }}</label>
                <input ref="emailInput" id="account-email" v-model.trim="email" name="email" type="email"
                  maxlength="254" autocomplete="email" autocapitalize="none" required />
                <label for="account-code">{{ zh ? '邮箱验证码' : 'Email code' }}</label>
                <div class="code-row">
                  <input ref="codeInput" id="account-code" v-model.trim="code" name="code" type="text" inputmode="numeric"
                    autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8" required aria-describedby="code-rules" />
                  <button type="button" class="account-send-code" :disabled="remaining > 0" @click="sendCode">
                    {{ remaining ? remaining + ' s' : pending === 'sending'
                      ? (zh ? '发送中…' : 'Sending…') : (zh ? '获取验证码' : 'Send code') }}
                  </button>
                </div>
                <small id="code-rules">{{ zh ? '8 位数字，10 分钟内有效。' : '8 digits. Valid for 10 minutes.' }}</small>
              </template>
              <div class="password-heading">
                <label for="account-password">
                  {{ mode === 'reset' ? (zh ? '新密码' : 'New password') : mode === 'bind' ? (zh ? '当前密码' : 'Current password') : (zh ? '密码' : 'Password') }}
                </label>
                <RouterLink v-if="login" class="account-forgot" :to="accountLocation('reset', route)">
                  {{ zh ? '忘记密码？' : 'Forgot password?' }}
                </RouterLink>
              </div>
              <div class="password-field">
                <input id="account-password" v-model="password" name="password" :type="visible ? 'text' : 'password'"
                  :autocomplete="newPassword ? 'new-password' : 'current-password'" required
                  :aria-describedby="newPassword ? 'password-rules' : undefined" />
                <button type="button" :aria-label="visible ? (zh ? '隐藏密码' : 'Hide password') : (zh ? '显示密码' : 'Show password')"
                  :aria-pressed="visible" @click="visible = !visible">
                  <EyeOff v-if="visible" :size="18" aria-hidden="true" /><Eye v-else :size="18" aria-hidden="true" />
                </button>
              </div>
              <small v-if="newPassword" id="password-rules">{{ zh ? '10 到 128 个字符。' : '10–128 characters.' }}</small>
              <p v-if="error" class="account-error" role="alert">{{ error }}</p>
              <p v-else-if="status" class="account-status" role="status">{{ status }}</p>
              <button class="account-submit" type="submit">
                {{ pending === 'saving' ? (zh ? '请稍候…' : 'Please wait…') : copy[2] }}
              </button>
            </fieldset>
          </form>
          <div v-if="mode !== 'bind'" class="account-footer">
            <template v-if="signingIn">
              {{ register ? (zh ? '已有账号？' : 'Already registered?') : (zh ? '还没有账号？' : 'New here?') }}
            </template>
            <RouterLink class="account-switch" :to="accountLocation(login ? 'register' : 'login', route)" replace>
              {{ login ? (zh ? '注册' : 'Register') : (zh ? '返回登录' : 'Back to sign in') }}
            </RouterLink>
          </div>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.account-page {
  display:grid;
  grid-template-columns:minmax(0,1fr) minmax(420px,1fr);
  min-height:100dvh;
  background:var(--paper);
}
.account-visual {
  display:block;
  position:sticky;
  top:0;
  width:100%;
  height:100dvh;
  object-fit:cover;
  background:var(--surface);
}
.account-side {
  display:flex;
  flex-direction:column;
  padding:clamp(20px,3vw,48px) clamp(24px,4.2vw,68px);
}
.account-nav, .password-heading, .code-row, .account-status,
.account-nav a, .account-brand, .password-field button, .account-submit {
  display:flex;
  align-items:center;
  gap:8px;
}
.account-nav, .password-heading {justify-content:space-between}
.account-nav a {
  font-size:.9rem;
  line-height:2;
  font-weight:600;
  color:var(--muted);
}
.account-nav a:hover, .password-field button:hover {color:var(--blue)}
.account-content {
  width:min(100%,390px);
  margin:auto;
  padding-block:40px max(40px,6vh);
}
.account-brand {
  width:fit-content;
  letter-spacing:-.04em;
  gap:11px;
  font-size:1.38rem;
  font-weight:820;
}
#main .account-page h1 {
  font-size:clamp(1.65rem,2.35vw,2.12rem);
  line-height:1.3;
  margin-top:28px;
}
.account-intro, .account-footer {
  font-size:.93rem;
  color:var(--muted);
  margin-top:9px;
}
fieldset {border:0; padding:0; min-width:0; margin-top:10px}
label, .password-heading {
  display:block;
  font-size:.93rem;
  font-weight:650;
  margin:21px 0 7px;
}
.password-heading {display:flex}
.password-heading label {margin:0}
input {
  display:block;
  width:100%;
  font:inherit;
  min-height:46px;
  padding:9px 13px;
  background:var(--paper);
  color:inherit;
  border:1px solid var(--line);
  border-radius:11px;
}
input:hover {border-color:var(--muted)}
#main .account-form input:focus {
  border-color:var(--blue);
  box-shadow:0 0 0 3px var(--tint);
  outline:none;
}
input::-ms-reveal {display:none}
.password-field {position:relative}
.password-field input {padding-right:45px}
.password-field button {
  position:absolute;
  right:3px;
  top:50%;
  transform:translateY(-50%);
  color:var(--muted);
  padding:11px;
  border-radius:9px;
}
small {
  display:block;
  margin-top:6px;
  font-size:.81rem;
  line-height:1.45;
  color:var(--muted);
}
.code-row input {min-width:0; flex:1; font-variant-numeric:tabular-nums; letter-spacing:.08em}
.account-send-code {
  background:var(--tint);
  color:var(--blue);
  padding:9px 15px;
  min-height:46px;
  border-radius:11px;
  font-size:.9rem;
  font-weight:700;
}
.account-send-code:hover {background:var(--soft)}
.account-submit {
  justify-content:center;
  width:100%;
  min-height:48px;
  margin-top:28px;
  padding:10px;
  background:#1665ce;
  color:white;
  border-radius:12px;
  font-weight:720;
  box-shadow:0 3px 8px #1045b526;
}
.account-submit:hover {background:#1058b6}
.account-submit:active {transform:scale(.99)}
.account-footer {margin-top:23px; text-align:center}
.account-switch, .account-forgot {color:var(--blue); font-weight:700}
.account-forgot {font-size:.865rem}
.account-switch:hover, .account-forgot:hover {text-decoration:underline}
button:disabled {cursor:default; opacity:.65}
.account-status, .account-error {margin-top:14px; font-size:.9rem; color:var(--blue)}
.account-status svg {flex:none}
.account-error {color:light-dark(#b22828, #ffabab)}
@media (max-width:820px) {
  .account-page {grid-template-columns:minmax(0,1fr)}
  .account-visual {display:none}
}
@media (max-width:400px) {
  .account-side {padding-inline:18px}
  .account-nav a {font-size:.84rem}
  .account-send-code {padding-inline:10px}
}
@media (max-height:780px) {
  .account-content {padding-block:24px}
  #main .account-page h1 {margin-top:18px}
  label, .password-heading {margin-top:14px}
}
@media (prefers-reduced-motion:no-preference) {
  .account-content {animation:slide-in .25s cubic-bezier(.2,.8,.3,1)}
  input, button, a {transition:background .17s,color .17s,box-shadow .17s,border-color .17s}
  @keyframes slide-in {from {opacity:0;transform:translateY(8px)}}
}
</style>
