import { ref } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { getSession, loginAccount, logoutAccount, registerAccount, type User } from './client'

// Undefined while checking the cookie, null for a visitor. Never persist credentials in JS.
export const session = ref<User | null>()
export const resumePublication = ref<'new' | 'update'>()
let revision = 0

export type AccountRoute = 'login' | 'register' | 'reset' | 'bind'

// Carry only known workshop destinations and filters. Never navigate to a supplied URL.
export function accountLocation(name: AccountRoute, route: RouteLocationNormalizedLoaded,
                                publish?: 'new' | 'update') {
  const from = route.meta.account ? route.query.from : route.name
  const { id, tag, q, lang } = route.query
  return {
    name, query: {
      id, tag, q, lang, from: from === 'all' || from === 'mine' || from === 'admin' ? from : undefined,
      publish: publish ?? (route.meta.account ? route.query.publish : undefined)
    }
  }
}

export function accountReturn(route: RouteLocationNormalizedLoaded) {
  const { from, id, tag, q, lang } = route.query
  const name = from === 'admin' && session.value?.isAdmin ? 'admin' : from === 'all' || from === 'mine' ? from : 'home'
  return { name, query: { id, tag, q, lang } }
}

export async function refreshSession() {
  const request = ++revision
  const user = await getSession().catch(() => null)
  if (revision === request) session.value = user
}

export async function authenticate(username: string, password: string, registration?: { email: string; code: string }) {
  const user = registration
    ? await registerAccount(username, password, registration.email, registration.code)
    : await loginAccount(username, password)
  ++revision
  session.value = user
}

export async function signOut() {
  try {
    await logoutAccount()
  } catch (error) {
    if ((error as { code?: string })?.code !== 'unauthorized') throw error
  }
  ++revision
  session.value = null
}
