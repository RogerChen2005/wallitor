import * as api from './generated'
import type { Language, ListWallpapersData, Wallpaper, ReviewInput, UploadForm } from './generated'

export type { Wallpaper, ReviewSummary, User, Release, Tag, AdminWork, AdminStats, SmtpConfig, WorkshopHome } from './generated'

class WorkshopError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code)
  }
}

// Only locally bundled, reviewed covers are available in this first catalog.
function checked(item: Wallpaper): Wallpaper {
  if (item.coverUrl !== '/covers/community.svg' && !/^\/covers\/[a-z0-9][a-z0-9-]{0,79}\.jpg$/.test(item.coverUrl)) {
    throw new WorkshopError(502, 'invalid_cover')
  }
  return item
}

export async function listWallpapers(
  query: NonNullable<ListWallpapersData['query']>,
  signal?: AbortSignal
) {
  const { data, error, response } = await api.listWallpapers({ query, signal })
  if (!data) throw new WorkshopError(response?.status ?? 0, error?.code ?? 'unavailable')
  return { items: data.items.map(checked), nextCursor: data.nextCursor }
}

export async function myWallpapers(lang: Language, cursor: string | undefined, signal: AbortSignal) {
  const page = unwrap(await api.myWallpapers({ query: { lang, cursor, limit: 24 }, signal }))
  return { items: page.items.map(checked), nextCursor: page.nextCursor }
}

export async function getWallpaper(id: string, lang: Language, signal?: AbortSignal) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
    throw new WorkshopError(400, 'invalid_id')
  }
  const { data, error, response } = await api.getWallpaper({ path: { id }, query: { lang }, signal })
  if (!data) throw new WorkshopError(response?.status ?? 0, error?.code ?? 'unavailable')
  return checked(data)
}

// The generated client handles JSON, multipart encoding and the shared wire contract.
function unwrap<T>(result: {data?: T, error?: {code: string}, response?: Response}): T {
  if (result.data == null) {
    throw new WorkshopError(result.response?.status ?? 0, result.error?.code ?? 'unavailable')
  }
  return result.data
}

export async function getSession() {
  return unwrap(await api.getSession()).user
}
export async function registerAccount(username: string, password: string, email: string, code: string) {
  return unwrap(await api.registerAccount({ body: { username, password, email, code } }))
}
export async function loginAccount(username: string, password: string) {
  return unwrap(await api.loginAccount({ body: { username, password } }))
}
export async function logoutAccount() {
  const { error, response } = await api.logoutAccount()
  if (!response?.ok) throw new WorkshopError(response?.status ?? 0, error?.code ?? 'unavailable')
}
export async function listReviews(id: string, signal?: AbortSignal) {
  return unwrap(await api.listReviews({ path: { id }, signal }))
}
export async function putReview(id: string, body: ReviewInput, signal?: AbortSignal) {
  return unwrap(await api.putReview({ path: { id }, body, signal }))
}
export async function publishWallpaper(body: UploadForm) {
  return checked(unwrap(await api.publishWallpaper({ body })))
}
export async function publishVersion(id: string, body: UploadForm) {
  return checked(unwrap(await api.publishVersion({ path: { id }, body })))
}
export async function listVersions(id: string) {
  return unwrap(await api.listVersions({ path: { id } }))
}

export async function workshopHome(lang: Language, signal?: AbortSignal) {
  const result = unwrap(await api.workshopHome({ query: { lang }, signal }))
  for (const group of [result.featured, result.top, result.popular, result.latest]) group.forEach(checked)
  return result
}
export async function listTags(lang: Language, signal?: AbortSignal) {
  return unwrap(await api.listTags({ query: { lang }, signal }))
}
export async function adminStats() {
  return unwrap(await api.adminStats())
}
export async function adminWallpapers(query: {query?: string, cursor?: string, limit?: number}) {
  return unwrap(await api.adminWallpapers({ query }))
}
function ok({response, error}: {response?: Response, error?: {code: string}}) {
  if (!response?.ok) throw new WorkshopError(response?.status ?? 0, error?.code ?? 'unavailable')
}
export async function removeWallpaper(id: string) {
  ok(await api.removeWallpaper({ path: { id } }))
}
export async function restoreWallpaper(id: string) {
  ok(await api.restoreWallpaper({ path: { id } }))
}
export async function getSmtp() {
  return unwrap(await api.getSmtp())
}
export async function saveSmtp(body: api.SaveSmtpData['body']) {
  return unwrap(await api.saveSmtp({ body }))
}
export async function testSmtp(email: string) {
  ok(await api.testSmtp({ body: { email } }))
}
export async function requestRegistrationCode(email: string) {
  ok(await api.requestRegistrationCode({ body: { email } }))
}
export async function requestResetCode(email: string) {
  ok(await api.requestResetCode({ body: { email } }))
}
export async function resetPassword(email: string, password: string, code: string) {
  ok(await api.resetPassword({ body: { email, password, code } }))
}
export async function requestBindingCode(email: string) {
  ok(await api.requestBindingCode({ body: { email } }))
}
export async function bindEmail(email: string, password: string, code: string) {
  ok(await api.bindEmail({ body: { email, password, code } }))
}
