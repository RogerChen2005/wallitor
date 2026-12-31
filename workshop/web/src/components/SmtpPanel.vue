<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { MailCheck, Send } from '@lucide/vue'
import { getSmtp, saveSmtp, testSmtp, type SmtpConfig } from '../api/client'
import { useRoute, useRouter } from 'vue-router'
import { accountLocation, refreshSession, session } from '../api/account'

const { lang } = defineProps<{ lang: 'zh' | 'en' }>()
const zh = computed(() => lang === 'zh')
const route = useRoute()
const router = useRouter()
const settings = ref<SmtpConfig>()
const saved = ref<SmtpConfig>()
const password = ref('')
const testEmail = ref('')
const pending = ref<'loading' | 'saving' | 'testing'>()
const error = ref('')
const notice = ref('')
const testing = ref(false)
// The server only reuses the saved password for the same SMTP connection and user.
const connectionChanged = computed(() => {
  const current = settings.value
  const previous = saved.value
  return previous?.passwordSet && current && (
    current.host.toLowerCase() !== previous.host ||
    current.mode !== previous.mode || current.port !== previous.port ||
    current.username !== previous.username
  )
})
const changed = computed(() => {
  const draft = settings.value
  const previous = saved.value
  return !draft || !previous || password.value !== '' ||
    (Object.keys(draft) as (keyof SmtpConfig)[]).some(key => draft[key] !== previous[key])
})
const canTest = computed(() => !!saved.value?.enabled && !pending.value && !changed.value)

function apply(config: SmtpConfig) {
  saved.value = config
  settings.value = { ...config }
  password.value = ''
}

function clearMessages() {
  error.value = notice.value = ''
}

function handleFailure(cause: unknown) {
  const { code, status } = (cause as { code?: string; status?: number }) ?? {}
  if (status === 401 || status === 403) {
    void refreshSession()
    error.value = zh.value ? '请重新登录管理员账号。' : 'Please sign in again as an administrator.'
  } else if (code === 'invalid_smtp') {
    error.value = zh.value ? '请检查服务器、加密方式、端口和发件账号。' : 'Check the host, encryption, port and sender credentials.'
  } else if (code === 'invalid_email') {
    error.value = zh.value ? '请检查邮箱地址。' : 'Check the email address.'
  } else if (code === 'mail_unavailable') {
    error.value = zh.value ? '邮件服务尚未启用，请检查配置。' : 'Email is disabled. Check your configuration.'
  } else if (code === 'smtp_delivery') {
    error.value = zh.value ? '测试邮件发送失败，请检查服务器和授权码。' : 'Delivery failed. Check the server and app password.'
  } else if (status === 429) {
    error.value = zh.value ? '发送过于频繁，请稍后再试。' : 'Too many attempts. Try again later.'
  } else {
    error.value = zh.value ? '无法连接邮件服务，请重试。' : 'Email service unavailable. Please retry.'
  }
}

async function load() {
  pending.value = 'loading'
  clearMessages()
  try { apply(await getSmtp()) }
  catch (cause) { handleFailure(cause) }
  finally { pending.value = undefined }
}
onMounted(load)

function choosePort() {
  const s = settings.value
  if (s) s.port = s.mode === 'tls' ? 465 : 587
}

async function save() {
  if (!settings.value || pending.value) return
  const { enabled, host, mode, port, username, fromEmail, fromName } = settings.value
  clearMessages()
  testing.value = false
  pending.value = 'saving'
  try {
    apply(await saveSmtp({
      enabled, host, mode, port, username, fromEmail, fromName,
      ...(password.value ? {password: password.value} : {})
    }))
    notice.value = zh.value ? '邮件配置已保存。' : 'Email settings saved.'
  } catch (cause) { handleFailure(cause) }
  finally { pending.value = undefined }
}

async function test() {
  if (!canTest.value || !testEmail.value) return
  clearMessages()
  testing.value = true
  pending.value = 'testing'
  try {
    await testSmtp(testEmail.value)
    notice.value = zh.value ? '测试邮件已发送，请检查收件箱。' : 'Test email sent. Check your inbox.'
  } catch (cause) { handleFailure(cause) }
  finally { pending.value = undefined }
}
</script>

<template>
  <section class="smtp-panel">
    <div v-if="!settings" class="load-state" role="status">
      <template v-if="pending">{{ zh ? '正在读取配置…' : 'Loading settings…' }}</template>
      <template v-else>
        {{ error }} <button type="button" @click="load">{{ zh ? '重试' : 'Retry' }}</button>
      </template>
    </div>
    <template v-else>
      <form class="smtp-form" autocomplete="off" @submit.prevent="save" @input="clearMessages">
        <div class="smtp-head">
          <h2>{{ zh ? 'SMTP 发件服务' : 'SMTP server' }}</h2>
          <label class="switch">
            <input v-model="settings.enabled" type="checkbox" name="enabled" :disabled="!!pending" />
            {{ zh ? '启用邮件' : 'Enable email' }}
          </label>
        </div>
        <p>{{ zh ? '注册、绑定邮箱和找回密码均需发送验证码。关闭服务后，已有账号仍可登录。'
          : 'Registration, email linking and password resets require email codes. Existing accounts can still sign in if email is disabled.' }}</p>
        <fieldset :disabled="!!pending">
          <label class="wide">
            {{ zh ? 'SMTP 服务器' : 'SMTP host' }}
            <input v-model.trim="settings.host" name="host" placeholder="smtp.example.com" maxlength="253"
              autocapitalize="off" spellcheck="false" :required="settings.enabled" />
          </label>
          <label>
            {{ zh ? '连接加密' : 'Encryption' }}
            <select v-model="settings.mode" name="mode" @change="choosePort">
              <option value="tls">TLS</option>
              <option value="starttls">STARTTLS</option>
            </select>
          </label>
          <label>
            {{ zh ? '服务端口' : 'Port' }}
            <select v-model.number="settings.port" name="port">
              <option :value="465">465</option>
              <option :value="587">587</option>
              <option :value="2525">2525</option>
            </select>
          </label>
          <label>
            {{ zh ? 'SMTP 用户名' : 'SMTP username' }}
            <input v-model.trim="settings.username" name="username" autocomplete="off" autocapitalize="off" maxlength="254"
              spellcheck="false" :required="settings.enabled" />
          </label>
          <label>
            {{ zh ? 'SMTP 密码或授权码' : 'SMTP password or app password' }}
            <input v-model="password" name="password" type="password" autocomplete="new-password" maxlength="2048"
              :aria-describedby="connectionChanged ? 'smtp-password-hint' : undefined"
              :required="settings.enabled && (!settings.passwordSet || connectionChanged)"
              :placeholder="settings.passwordSet && !connectionChanged ? (zh ? '留空保留现有密码' : 'Leave blank to keep current password') : ''" />
          </label>
          <p v-if="connectionChanged" id="smtp-password-hint" role="status" class="wide">
            {{ settings.enabled
              ? (zh ? '连接信息已更改，请重新输入 SMTP 密码或授权码。' : 'Connection details changed. Re-enter the SMTP password or app password.')
              : (zh ? '连接信息已更改，留空保存将清除原密码。' : 'Connection details changed. Saving with a blank password will clear the stored password.') }}
          </p>
          <label>
            {{ zh ? '发件人名称' : 'Sender name' }}
            <input v-model.trim="settings.fromName" name="fromName" placeholder="Wallitor" maxlength="128" />
          </label>
          <label>
            {{ zh ? '发件邮箱' : 'Sender email' }}
            <input v-model.trim="settings.fromEmail" name="fromEmail" type="email" autocomplete="off" maxlength="254"
              placeholder="noreply@example.com" :required="settings.enabled" />
          </label>
        </fieldset>
        <div class="smtp-actions">
          <button type="submit" class="smtp-save" :disabled="!!pending || !changed">
            {{ pending === 'saving' ? (zh ? '保存中…' : 'Saving…') : (zh ? '保存配置' : 'Save settings') }}
          </button>
          <button v-if="changed && saved" type="button" :disabled="!!pending" @click="apply(saved);clearMessages()">
            {{ zh ? '撤销修改' : 'Discard edits' }}
          </button>
        </div>
        <template v-if="!testing">
          <p v-if="error" class="smtp-error" role="alert">{{ error }}</p>
          <p v-if="notice" class="smtp-status" role="status">{{ notice }}</p>
        </template>
      </form>
      <div class="smtp-side">
        <form class="smtp-test-form" @submit.prevent="test" @input="clearMessages">
          <h2><MailCheck :size="21" aria-hidden="true" /> {{ zh ? '测试发信' : 'Test delivery' }}</h2>
          <p>{{ zh ? '启用并保存配置后，向指定邮箱发送一封测试邮件。'
            : 'Enable and save your settings before sending a test email to the address below.' }}</p>
          <label>
            {{ zh ? '收件邮箱' : 'Recipient email' }}
            <input v-model.trim="testEmail" name="testEmail" type="email" autocomplete="off"
              :disabled="!!pending" required />
          </label>
          <button type="submit" class="smtp-test-send" :disabled="!canTest || !testEmail">
            <Send :size="16" aria-hidden="true" />
            {{ pending === 'testing' ? (zh ? '发送中…' : 'Sending…') : (zh ? '发送测试邮件' : 'Send test email') }}
          </button>
          <template v-if="testing">
            <p v-if="error" class="smtp-error" role="alert">{{ error }}</p>
            <p v-if="notice" class="smtp-status" role="status">{{ notice }}</p>
          </template>
        </form>
        <section v-if="session && !session.hasEmail && saved?.enabled" class="bind-note">
          <h3>{{ zh ? '管理员账号尚未绑定邮箱' : 'Your account has no recovery email' }}</h3>
          <button type="button" @click="router.push(accountLocation('bind', route))">{{ zh ? '绑定邮箱' : 'Link email' }}</button>
        </section>
      </div>
    </template>
  </section>
</template>

<style scoped>
.smtp-panel { display:grid; grid-template-columns:minmax(0,1.65fr) minmax(290px,1fr); gap:22px; align-items:start }
form, .bind-note { padding:clamp(18px,2.5vw,32px); border:1px solid var(--line); border-radius:18px }
.smtp-test-form, .bind-note {background:var(--surface)}
.smtp-head, h2, .switch, .smtp-actions, button { display:flex; align-items:center; flex-wrap:wrap; gap:10px }
.smtp-head {justify-content:space-between}
h2 {font-size:1.22rem}
h3 {font-size:1rem}
p, .load-state {color:var(--muted); font-size:.9rem; margin-top:10px}
fieldset {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;border:0;padding:0;min-width:0;margin-top:26px}
label {display:block;font-size:.9rem;font-weight:650;color:var(--text)}
.wide {grid-column:1/-1}
#smtp-password-hint {margin-top:-8px; color:var(--ink)}
input:not([type=checkbox]), select {
  display:block; width:100%; min-width:0; padding:10px 12px; margin-top:6px; font:inherit;
  font-weight:450; color:var(--ink); border-radius:10px; border:1px solid var(--line); background:var(--paper)
}
input[type=checkbox] {width:17px;height:17px;accent-color:var(--blue)}
.switch {cursor:pointer}
button {padding:10px 14px;border-radius:10px;font-weight:700;color:var(--blue);font-size:.92rem}
button:disabled {opacity:.55;cursor:default}
button:enabled:hover {background:var(--soft)}
.smtp-save {background:#1565d4;color:white}
.smtp-save:enabled:hover {background:#1257b8}
.smtp-actions {margin-top:24px}
.smtp-test-form label, .smtp-test-send,.bind-note {margin-top:20px}
.smtp-test-send {background:var(--tint)}
.bind-note button {margin-top:8px;padding-inline:0}
.smtp-error {color:light-dark(#b53237,#ffaca8)}
.smtp-status {color:var(--blue)}
@media (max-width:850px){.smtp-panel {grid-template-columns:minmax(0,1fr)}}
@media (max-width:540px){fieldset {grid-template-columns:minmax(0,1fr)}}
@media(prefers-reduced-motion:no-preference){
  .smtp-panel {animation:appear .22s ease-out}
  @keyframes appear {from {opacity:0;transform:translateY(6px)}}
}
</style>
