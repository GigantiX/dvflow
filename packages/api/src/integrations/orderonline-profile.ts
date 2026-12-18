import type { OrderOnlineBankAccount } from '@dvflow/shared'
import type { Db } from '../db/types'

const PROFILE_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const PROFILE_TIMEOUT_MS = 10_000
const PROFILE_USER_AGENT = 'dvflow-orderonline-profile/1.0'

export type ExtractedOrderOnlineProfile = {
  username: string | null
  bankAccounts: OrderOnlineBankAccount[]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readCleanText(value: unknown, maxLen = 160): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed.slice(0, maxLen)
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function parseBankEntry(raw: unknown): OrderOnlineBankAccount | null {
  if (!isPlainObject(raw)) return null
  if (raw['is_active'] === false || raw['active'] === false) return null
  const bank =
    readCleanText(raw['bank'], 80) ??
    readCleanText(raw['bank_name'], 80) ??
    readCleanText(raw['label'], 80) ??
    readCleanText(raw['name'], 80)
  const accountNumber =
    readCleanText(raw['account_number'], 80) ??
    readCleanText(raw['number'], 80) ??
    readCleanText(raw['no_rekening'], 80)
  const accountName =
    readCleanText(raw['account_name'], 120) ??
    readCleanText(raw['holder_name'], 120) ??
    readCleanText(raw['owner_name'], 120) ??
    readCleanText(raw['atas_nama'], 120) ??
    ''
  if (!bank || !accountNumber) return null
  return {
    bank,
    account_number: accountNumber,
    account_name: accountName,
  }
}

/**
 * Ekstrak username/subdomain toko & daftar rekening bank dari respons `GET /v1/profile` OrderOnline.
 */
export function extractOrderOnlineProfile(body: unknown): ExtractedOrderOnlineProfile {
  if (!isPlainObject(body)) return { username: null, bankAccounts: [] }
  const data = isPlainObject(body['data']) ? (body['data'] as Record<string, unknown>) : body
  const store = isPlainObject(data['store']) ? (data['store'] as Record<string, unknown>) : null
  const payment = isPlainObject(data['payment']) ? (data['payment'] as Record<string, unknown>) : null
  const paymentMethods = isPlainObject(data['payment_methods'])
    ? (data['payment_methods'] as Record<string, unknown>)
    : null

  const rawUsername =
    readCleanText(data['username'], 100) ??
    readCleanText(data['subdomain'], 100) ??
    readCleanText(store?.['username'], 100) ??
    readCleanText(store?.['subdomain'], 100)
  const username = rawUsername && /^[a-zA-Z0-9][a-zA-Z0-9-]{0,99}$/.test(rawUsername)
    ? rawUsername.toLowerCase()
    : null

  const rawBanksCandidate =
    data['bank_accounts'] ??
    data['banks'] ??
    payment?.['bank_accounts'] ??
    payment?.['banks'] ??
    paymentMethods?.['bank_transfer'] ??
    store?.['bank_accounts']

  const bankAccounts: OrderOnlineBankAccount[] = []
  if (Array.isArray(rawBanksCandidate)) {
    for (const item of rawBanksCandidate) {
      const parsed = parseBankEntry(item)
      if (parsed) bankAccounts.push(parsed)
    }
  }

  return { username, bankAccounts }
}

/** Apakah cache profil toko sudah kosong atau lebih tua dari 24 jam. */
export function shouldSyncOrderOnlineProfile(
  lastSyncedAt: string | null | undefined,
  nowMs: number,
): boolean {
  if (!lastSyncedAt) return true
  const parsed = Date.parse(lastSyncedAt)
  if (!Number.isFinite(parsed)) return true
  return nowMs - parsed >= PROFILE_CACHE_TTL_MS
}

/** Simpan hasil profil OrderOnline ke `orderonline_connections` secara aman. */
export async function saveOrderOnlineProfileCache(
  db: Db,
  connectionId: string,
  profile: ExtractedOrderOnlineProfile,
  nowIso: string,
): Promise<void> {
  const patch: Record<string, unknown> = {
    oo_profile_synced_at: nowIso,
  }
  if (profile.username !== null) patch['oo_username'] = profile.username
  if (profile.bankAccounts.length > 0) patch['oo_bank_accounts'] = profile.bankAccounts
  await db.updateRows('orderonline_connections', { id: `eq.${connectionId}` }, patch)
}

/**
 * Ambil `GET /v1/profile` memakai Bearer JWT yang sudah ada lalu cache ke DB.
 * Best-effort: kegagalan jaringan/HTTP tidak pernah menggagalkan Tes API atau Sync.
 */
export async function fetchAndCacheOrderOnlineProfile(params: {
  db: Db
  connectionId: string
  apiBase: string
  jwt: string
  nowIso: string
  fetchImpl?: typeof fetch
}): Promise<ExtractedOrderOnlineProfile | null> {
  const fetchFn = params.fetchImpl ?? fetch
  try {
    const res = await fetchFn(`${params.apiBase.replace(/\/$/, '')}/profile`, {
      method: 'GET',
      signal: AbortSignal.timeout(PROFILE_TIMEOUT_MS),
      headers: {
        authorization: `Bearer ${params.jwt}`,
        accept: 'application/json',
        'user-agent': PROFILE_USER_AGENT,
      },
    })
    if (!res.ok) return null
    const body = (await res.json()) as unknown
    const profile = extractOrderOnlineProfile(body)
    if (profile.username !== null || profile.bankAccounts.length > 0) {
      await saveOrderOnlineProfileCache(params.db, params.connectionId, profile, params.nowIso)
    }
    return profile
  } catch {
    return null
  }
}
