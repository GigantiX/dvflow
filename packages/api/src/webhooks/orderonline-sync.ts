import {
  isKnownRawStatus,
  normalizeAppStatus,
  validateCanonicalOrderWebhook,
  type ProductConfigSet,
} from '@dvflow/shared'
import type { Db } from '../db/types'
import type { Env } from '../env'
import { ApiFailure } from '../http/errors'
import { ok } from '../http/response'
import { decrypt, encrypt } from '../integrations/crypto'
import {
  extractOrderOnlineProfile,
  saveOrderOnlineProfileCache,
  shouldSyncOrderOnlineProfile,
} from '../integrations/orderonline-profile'
import { requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import { adaptOrderOnlineApiOrder, toIsoTimestamp } from './adapter'
import { buildEffectiveOrderId, ingestCanonicalOrder, loadProductConfig, logWebhookWithDb } from './handlers'

const DEFAULT_ORDERONLINE_API_BASE = 'https://api.orderonline.id/v1'
const ORDERONLINE_USER_AGENT = 'dvflow-orderonline-sync/1.0'
const MAX_CONNECTIONS_PER_RUN = 1
const DEFAULT_SYNC_HOURS_WIB = [0, 12] as const
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000
const RECHECK_INTERVAL_MS = 12 * 60 * 60 * 1000
const JWT_TTL_MS = 12 * 60 * 60 * 1000
const COOLDOWN_MS = 15 * 60 * 1000
const MAX_COOLDOWN_MS = 60 * 60 * 1000
const LOOKBACK_CAP_MS = 48 * 60 * 60 * 1000
const PENDING_LOOKBACK_CAP_MS = 72 * 60 * 60 * 1000
const CURSOR_OVERLAP_MS = 30 * 60 * 1000
const LIST_PAGE_LIMIT = 50
const MAX_LIST_PAGES = 4
const MAX_DETAIL_FETCHES = 6
const MAX_BACKFILL_DAYS = 30
const MAX_BACKFILL_PAGES = 200
const MAX_BACKFILL_DETAIL_FETCHES = 6
const MAX_BACKFILL_SCAN_PAGES_PER_RUN = 4
const PENDING_RECHECK_MIN_AGE_MS = 15 * 60 * 1000
const PENDING_QUERY_LIMIT = 300
const PENDING_RECHECK_LIMIT = 4
const HTTP_TIMEOUT_MS = 15_000

export function parseSyncHoursWib(raw: string | undefined): number[] {
  if (!raw || raw.trim() === '') return [...DEFAULT_SYNC_HOURS_WIB]
  const parsed = Array.from(
    new Set(
      raw
        .split(',')
        .map((part) => Number(part.trim()))
        .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23),
    ),
  ).sort((a, b) => a - b)
  return parsed.length > 0 ? parsed : [...DEFAULT_SYNC_HOURS_WIB]
}

export function getLatestScheduleSlotStartMs(nowMs: number, hoursWib: readonly number[]): number {
  const wib = new Date(nowMs + WIB_OFFSET_MS)
  const year = wib.getUTCFullYear()
  const month = wib.getUTCMonth()
  const day = wib.getUTCDate()
  const hour = wib.getUTCHours()

  for (let i = hoursWib.length - 1; i >= 0; i -= 1) {
    const slotHour = hoursWib[i] as number
    if (slotHour <= hour) {
      return Date.UTC(year, month, day, slotHour, 0, 0, 0) - WIB_OFFSET_MS
    }
  }

  const lastSlotPrevDay = hoursWib[hoursWib.length - 1] as number
  return Date.UTC(year, month, day - 1, lastSlotPrevDay, 0, 0, 0) - WIB_OFFSET_MS
}

type ConnectionRow = {
  id: string
  name: string
  slug: string
  active: boolean
  api_token_encrypted: string | null
  last_received_at: string | null
  created_at: string
  oo_profile_synced_at?: string | null
}

type SyncStateRow = {
  connection_id: string
  api_jwt_encrypted: string | null
  api_jwt_expires_at: string | null
  last_checked_at: string | null
  last_synced_order_at: string | null
  needs_catchup: boolean
  cooldown_until: string | null
  last_missing_count: number
  last_error: string | null
  backfill_active?: boolean
  backfill_floor_at?: string | null
  backfill_page?: number
  backfill_skip_order_ids?: unknown
  backfill_scanned?: number
  backfill_synced?: number
  backfill_completed_at?: string | null
}

type ExistingOrderRow = {
  order_id: string
  app_status: string
}

type PendingOrderRow = {
  order_id: string
  raw_order_id: string | null
  created_at: string
}

type ListCandidate = {
  rawOrderId: string
  effectiveOrderId: string
  rawStatus: string
  createdAtIso: string | null
  createdAtMs: number | null
}

export type BackfillProgress = {
  page: number
  next_page: number | null
  has_more: boolean
  attempted_order_ids: string[]
  skipped: number
  reached_cutoff: boolean
}

export type BackfillOptions = {
  lookbackDays: number
  page: number
  skipOrderIds?: string[]
  floorMs?: number
  background?: boolean
}

export type ConnectionSyncSummary = {
  connection_id: string
  slug: string
  scanned: number
  deltas: number
  synced: number
  noop: number
  pending_checked: number
  needs_catchup: boolean
  cooldown: boolean
  retry_after_seconds: number | null
  error: string | null
  backfill?: BackfillProgress
}

type ApiFetchResult<T> =
  | { ok: true; status: number; data: T; rateLimitWaitSeconds: number | null }
  | {
      ok: false
      status: number
      rateLimited: boolean
      unauthorized: boolean
      retryAfterSeconds: number | null
      error: string
    }

function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) {
    diff |= (left[i] as number) ^ (right[i] as number)
  }
  return diff === 0
}

function getApiBase(env: Env): string {
  return (env.ORDERONLINE_API_BASE ?? DEFAULT_ORDERONLINE_API_BASE).trim().replace(/\/$/, '')
}

function parseTimestampMs(isoOrRaw: string | null | undefined): number | null {
  if (!isoOrRaw) return null
  const ms = Date.parse(isoOrRaw)
  return Number.isFinite(ms) ? ms : null
}

function computeCooldownMs(retryAfterSeconds: number | null): number {
  if (typeof retryAfterSeconds === 'number' && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.max(15_000, Math.min(MAX_COOLDOWN_MS, retryAfterSeconds * 1000))
  }
  return COOLDOWN_MS
}

function readSkipOrderIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x.trim()))
    .map((x) => x.trim())
    .slice(0, LIST_PAGE_LIMIT)
}

async function saveSyncState(
  db: Db,
  exists: boolean,
  connectionId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  if (!exists) {
    await db.insertRow('orderonline_sync_state', { connection_id: connectionId, ...patch })
    return
  }
  await db.updateRows('orderonline_sync_state', { connection_id: `eq.${connectionId}` }, patch)
}

function parseRetryAfterSeconds(headers: Headers, nowMs: number = Date.now()): number | null {
  const retryAfter = headers.get('retry-after')?.trim()
  if (retryAfter) {
    if (/^\d+$/.test(retryAfter)) {
      return Math.max(1, Math.min(3600, Number(retryAfter)))
    }
    const targetMs = Date.parse(retryAfter)
    if (Number.isFinite(targetMs)) {
      return Math.max(1, Math.min(3600, Math.ceil((targetMs - nowMs) / 1000)))
    }
  }
  const resetRaw = headers.get('x-ratelimit-reset')?.trim()
  if (resetRaw && /^\d+(\.\d+)?$/.test(resetRaw)) {
    const resetNum = Number(resetRaw)
    if (Number.isFinite(resetNum) && resetNum > 0) {
      const secs = resetNum > 1_000_000_000 ? Math.ceil(resetNum - nowMs / 1000) : Math.ceil(resetNum)
      return Math.max(1, Math.min(3600, secs))
    }
  }
  return null
}

function parseProactiveRateLimitWait(headers: Headers, nowMs: number = Date.now()): number | null {
  const remainingRaw = headers.get('x-ratelimit-remaining')?.trim()
  if (remainingRaw === undefined || remainingRaw === null || !/^\d+$/.test(remainingRaw)) return null
  if (Number(remainingRaw) > 0) return null
  const resetRaw = headers.get('x-ratelimit-reset')?.trim()
  if (!resetRaw || !/^\d+(\.\d+)?$/.test(resetRaw)) return null
  const resetNum = Number(resetRaw)
  if (!Number.isFinite(resetNum) || resetNum <= 0) return null
  const secs = resetNum > 1_000_000_000 ? Math.ceil(resetNum - nowMs / 1000) : Math.ceil(resetNum)
  return secs > 0 ? Math.min(3600, secs) : null
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<ApiFetchResult<T>> {
  let response: Response
  try {
    response = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    })
  } catch (error) {
    return {
      ok: false,
      status: 0,
      rateLimited: false,
      unauthorized: false,
      retryAfterSeconds: null,
      error: error instanceof Error ? error.message.slice(0, 120) : 'NETWORK_ERROR',
    }
  }

  if (response.status === 429) {
    return {
      ok: false,
      status: 429,
      rateLimited: true,
      unauthorized: false,
      retryAfterSeconds: parseRetryAfterSeconds(response.headers),
      error: 'HTTP_429',
    }
  }
  if (response.status === 401) {
    return { ok: false, status: 401, rateLimited: false, unauthorized: true, retryAfterSeconds: null, error: 'HTTP_401' }
  }
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      rateLimited: false,
      unauthorized: false,
      retryAfterSeconds: null,
      error: `HTTP_${response.status}`,
    }
  }

  try {
    const data = (await response.json()) as T
    return {
      ok: true,
      status: response.status,
      data,
      rateLimitWaitSeconds: parseProactiveRateLimitWait(response.headers),
    }
  } catch {
    return {
      ok: false,
      status: response.status,
      rateLimited: false,
      unauthorized: false,
      retryAfterSeconds: null,
      error: 'INVALID_JSON',
    }
  }
}

async function authenticateOrderOnline(
  apiBase: string,
  apiToken: string,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; jwt: string } | { ok: false; rateLimited: boolean; retryAfterSeconds: number | null; error: string }> {
  const res = await fetchJsonWithTimeout<{ data?: { access_token?: unknown }; access_token?: unknown }>(
    `${apiBase}/auth`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'user-agent': ORDERONLINE_USER_AGENT,
      },
      body: JSON.stringify({ token: apiToken }),
    },
    fetchImpl,
  )
  if (!res.ok) {
    return {
      ok: false,
      rateLimited: res.rateLimited,
      retryAfterSeconds: res.retryAfterSeconds,
      error: `AUTH_${res.error}`,
    }
  }
  const token =
    typeof res.data?.data?.access_token === 'string'
      ? res.data.data.access_token
      : typeof res.data?.access_token === 'string'
        ? res.data.access_token
        : null
  if (!token) {
    return { ok: false, rateLimited: false, retryAfterSeconds: null, error: 'AUTH_MISSING_TOKEN' }
  }
  return { ok: true, jwt: token }
}

function shouldFetchDelta(existing: ExistingOrderRow | undefined, rawStatus: string): boolean {
  if (!existing) return true
  if (existing.app_status === 'Refund') return false

  const normalizedRaw = rawStatus.trim().toLowerCase()
  if (existing.app_status === 'Paid') {
    // Jika DB sudah Paid dan OrderOnline masih processing/complete/completed, tidak perlu sentuh apa pun.
    if (isKnownRawStatus(normalizedRaw) && normalizeAppStatus(normalizedRaw) === 'Paid') {
      return false
    }
    return true
  }
  if (existing.app_status === 'Pending') {
    return normalizedRaw !== 'pending'
  }
  if (existing.app_status === 'Cancelled') {
    return normalizedRaw !== 'cancelled'
  }
  return true
}

function extractRawOrderId(row: PendingOrderRow, slug: string): string {
  if (row.raw_order_id && row.raw_order_id.trim() !== '') return row.raw_order_id.trim()
  const prefix = `${slug}-`
  return row.order_id.startsWith(prefix) ? row.order_id.slice(prefix.length) : row.order_id
}

async function ingestDetailPayload(
  db: Db,
  conn: ConnectionRow,
  detailBody: unknown,
  rawOrderIdHint?: string,
  preloadedConfig?: ProductConfigSet,
): Promise<'inserted' | 'updated' | 'noop_already_paid' | 'skipped'> {
  const adapted = adaptOrderOnlineApiOrder(detailBody)
  if (!adapted.ok) {
    await logWebhookWithDb(db, conn.id, {
      outcome: 'rejected',
      errorCode: 'INVALID_PAYLOAD',
      orderId: rawOrderIdHint ?? null,
      summary: { source: 'backup_sync', shape: 'api_detail', reason: adapted.reason, detail: adapted.detail },
    })
    return 'skipped'
  }

  const validated = validateCanonicalOrderWebhook(adapted.value)
  if (!validated.ok) {
    await logWebhookWithDb(db, conn.id, {
      outcome: 'rejected',
      errorCode: 'INVALID_PAYLOAD',
      orderId: adapted.value.orderId,
      summary: {
        source: 'backup_sync',
        shape: adapted.shape,
        reason: 'CANONICAL_VALIDATION_FAILED',
        detail: validated.message,
      },
    })
    return 'skipped'
  }

  const result = await ingestCanonicalOrder({
    db,
    canonical: validated.value,
    shape: adapted.shape,
    warnings: adapted.warnings,
    paymentChannels: adapted.paymentChannels,
    connection: { id: conn.id, slug: conn.slug },
    logSource: 'backup_sync',
    preloadedConfig,
  })
  return result.ok ? result.action : 'skipped'
}

async function syncSingleConnection(
  db: Db,
  env: Env,
  conn: ConnectionRow,
  existingState: SyncStateRow | undefined,
  nowDate: Date,
  fetchImpl: typeof fetch,
  targetOrderId?: string,
  backfill?: BackfillOptions,
): Promise<ConnectionSyncSummary> {
  const nowMs = nowDate.getTime()
  const nowIso = nowDate.toISOString()
  const apiBase = getApiBase(env)
  let stateExists = Boolean(existingState)

  const summary: ConnectionSyncSummary = {
    connection_id: conn.id,
    slug: conn.slug,
    scanned: 0,
    deltas: 0,
    synced: 0,
    noop: 0,
    pending_checked: 0,
    needs_catchup: false,
    cooldown: false,
    retry_after_seconds: null,
    error: null,
  }

  if (!conn.api_token_encrypted) {
    summary.error = 'MISSING_API_TOKEN'
    return summary
  }

  let decryptedApiToken: string
  try {
    decryptedApiToken = await decrypt(conn.api_token_encrypted, env.INTEGRATION_ENCRYPTION_KEY)
  } catch {
    summary.error = 'DECRYPT_TOKEN_FAILED'
    await saveSyncState(db, stateExists, conn.id, {
      last_checked_at: nowIso,
      last_error: 'DECRYPT_TOKEN_FAILED',
    })
    return summary
  }

  let jwt: string | null = null
  let refreshedJwtThisRun = false
  const cachedExpMs = parseTimestampMs(existingState?.api_jwt_expires_at)
  if (existingState?.api_jwt_encrypted && cachedExpMs !== null && cachedExpMs > nowMs + 60_000) {
    try {
      jwt = await decrypt(existingState.api_jwt_encrypted, env.INTEGRATION_ENCRYPTION_KEY)
    } catch {
      jwt = null
    }
  }

  const refreshJwt = async (): Promise<boolean> => {
    const auth = await authenticateOrderOnline(apiBase, decryptedApiToken, fetchImpl)
    if (!auth.ok) {
      summary.error = auth.error
      summary.cooldown = true
      summary.retry_after_seconds = auth.retryAfterSeconds
      const cooldownMs = computeCooldownMs(auth.retryAfterSeconds)
      await saveSyncState(db, stateExists, conn.id, {
        last_checked_at: nowIso,
        cooldown_until: new Date(nowMs + cooldownMs).toISOString(),
        last_error: auth.error,
      })
      stateExists = true
      return false
    }
    jwt = auth.jwt
    refreshedJwtThisRun = true
    const encryptedJwt = await encrypt(jwt, env.INTEGRATION_ENCRYPTION_KEY)
    const jwtExpiresAt = new Date(nowMs + JWT_TTL_MS).toISOString()
    await saveSyncState(db, stateExists, conn.id, {
      api_jwt_encrypted: encryptedJwt,
      api_jwt_expires_at: jwtExpiresAt,
      last_error: null,
    })
    stateExists = true
    return true
  }

  if (!jwt) {
    const okAuth = await refreshJwt()
    if (!okAuth) {
      if (backfill) {
        summary.backfill = {
          page: backfill.page,
          next_page: backfill.page,
          has_more: true,
          attempted_order_ids: [],
          skipped: 0,
          reached_cutoff: false,
        }
      }
      return summary
    }
  }

  const authedGet = async <T>(pathAndQuery: string): Promise<ApiFetchResult<T>> => {
    const authHeaders = {
      authorization: `Bearer ${jwt}`,
      accept: 'application/json',
      'user-agent': ORDERONLINE_USER_AGENT,
    }
    let res = await fetchJsonWithTimeout<T>(
      `${apiBase}${pathAndQuery}`,
      { method: 'GET', headers: authHeaders },
      fetchImpl,
    )
    if (!res.ok && res.unauthorized && !refreshedJwtThisRun) {
      const okAuth = await refreshJwt()
      if (!okAuth) {
        return {
          ok: false,
          status: 429,
          rateLimited: true,
          unauthorized: false,
          retryAfterSeconds: summary.retry_after_seconds,
          error: summary.error ?? 'AUTH_FAILED',
        }
      }
      res = await fetchJsonWithTimeout<T>(
        `${apiBase}${pathAndQuery}`,
        { method: 'GET', headers: { ...authHeaders, authorization: `Bearer ${jwt}` } },
        fetchImpl,
      )
    }
    return res
  }

  // Cache profil toko (/v1/profile: oo_username + oo_bank_accounts) maksimal 1x per 24 jam (best-effort).
  if (shouldSyncOrderOnlineProfile(conn.oo_profile_synced_at, nowMs)) {
    const profileRes = await authedGet<unknown>('/profile')
    if (profileRes.ok) {
      const profile = extractOrderOnlineProfile(profileRes.data)
      if (profile.username !== null || profile.bankAccounts.length > 0) {
        await saveOrderOnlineProfileCache(db, conn.id, profile, nowIso)
      }
    }
  }

  // Jika permintaan manual menyertakan rawOrderId spesifik, langsung tarik 1 order tsb.
  if (typeof targetOrderId === 'string' && targetOrderId.trim() !== '') {
    const rawId = extractRawOrderId({ order_id: targetOrderId.trim(), raw_order_id: null, created_at: nowIso }, conn.slug)
    const detailRes = await authedGet<unknown>(`/orders/${encodeURIComponent(rawId)}`)
    if (!detailRes.ok) {
      summary.error = `DETAIL_${detailRes.error}`
      if (detailRes.rateLimited) summary.cooldown = true
      return summary
    }
    summary.scanned = 1
    summary.deltas = 1
    const action = await ingestDetailPayload(db, conn, detailRes.data)
    if (action === 'inserted' || action === 'updated') summary.synced = 1
    else if (action === 'noop_already_paid') summary.noop = 1
    return summary
  }

  // Mode backfill urgent: pindai mundur hingga `floorMs` tanpa terikat cursor/48 jam.
  // Jika satu halaman penuh sudah ada di DB (0 delta), lewati hingga MAX_BACKFILL_SCAN_PAGES_PER_RUN halaman dalam 1 tick.
  // Mode reguler: batas lookback selalu 48 jam dan tidak tergantung `last_received_at`.
  const floorMs = backfill
    ? (backfill.floorMs ?? nowMs - backfill.lookbackDays * 24 * 60 * 60 * 1000)
    : nowMs - LOOKBACK_CAP_MS
  const lastSyncedMs = parseTimestampMs(existingState?.last_synced_order_at)
  const cutoffMs = backfill
    ? floorMs
    : lastSyncedMs !== null
      ? Math.max(floorMs, lastSyncedMs - CURSOR_OVERLAP_MS)
      : floorMs

  let candidates: ListCandidate[] = []
  let deltas: ListCandidate[] = []
  let newestOrderIso: string | null = null
  let newestOrderMs: number | null = null
  let hitRateLimit = false
  let rateLimitRetrySeconds: number | null = null
  let proactiveWaitSeconds: number | null = null
  let listError: string | null = null
  let crossedCutoff = false
  let lastPageItemsCount = 0
  let currentBackfillPage = backfill ? backfill.page : 1
  let currentSkipIds = backfill ? [...(backfill.skipOrderIds ?? [])] : []
  let totalScannedCount = 0

  const scanPagesRange = async (startPage: number, endPage: number): Promise<ListCandidate[]> => {
    const collected: ListCandidate[] = []
    for (let page = startPage; page <= endPage; page += 1) {
      const listRes = await authedGet<{ data?: unknown[] }>(
        `/orders?sort=desc&limit=${LIST_PAGE_LIMIT}&page=${page}`,
      )
      if (!listRes.ok) {
        if (listRes.rateLimited) {
          hitRateLimit = true
          rateLimitRetrySeconds = listRes.retryAfterSeconds
        }
        listError = `LIST_${listRes.error}`
        break
      }
      if (listRes.rateLimitWaitSeconds !== null) {
        proactiveWaitSeconds = listRes.rateLimitWaitSeconds
      }

      const items = Array.isArray(listRes.data?.data) ? listRes.data.data : []
      lastPageItemsCount = items.length
      if (items.length === 0) break

      for (const rawItem of items) {
        if (typeof rawItem !== 'object' || rawItem === null) continue
        const item = rawItem as Record<string, unknown>
        const rawOrderId =
          typeof item['order_id'] === 'string'
            ? item['order_id'].trim()
            : typeof item['order_id'] === 'number' && Number.isSafeInteger(item['order_id'])
              ? String(item['order_id'])
              : ''
        const rawStatus = typeof item['status'] === 'string' ? item['status'].trim() : ''
        if (!rawOrderId || !rawStatus) continue

        const createdAtIso = toIsoTimestamp(item['created_at'])
        const createdAtMs = parseTimestampMs(createdAtIso)
        if (createdAtMs !== null && (newestOrderMs === null || createdAtMs > newestOrderMs)) {
          newestOrderMs = createdAtMs
          newestOrderIso = createdAtIso
        }
        if (createdAtMs !== null && createdAtMs < cutoffMs) {
          crossedCutoff = true
          break
        }

        collected.push({
          rawOrderId,
          effectiveOrderId: buildEffectiveOrderId(rawOrderId, conn.slug),
          rawStatus,
          createdAtIso,
          createdAtMs,
        })
      }

      if (items.length < LIST_PAGE_LIMIT || crossedCutoff) break
    }
    return collected
  }

  const loadExistingMap = async (list: ListCandidate[]): Promise<Map<string, ExistingOrderRow>> => {
    const map = new Map<string, ExistingOrderRow>()
    const safeIds = Array.from(
      new Set(list.map((c) => c.effectiveOrderId).filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id))),
    )
    for (let i = 0; i < safeIds.length; i += 200) {
      const slice = safeIds.slice(i, i + 200)
      const rows = await db.selectRows<ExistingOrderRow>(
        'orders',
        { order_id: `in.(${slice.join(',')})` },
        'order_id,app_status',
      )
      for (const row of rows) map.set(row.order_id, row)
    }
    return map
  }

  if (backfill) {
    const maxPagesToScan = backfill.background ? MAX_BACKFILL_SCAN_PAGES_PER_RUN : 1
    for (let step = 0; step < maxPagesToScan; step += 1) {
      crossedCutoff = false
      lastPageItemsCount = 0
      const pageCandidates = await scanPagesRange(currentBackfillPage, currentBackfillPage)
      if (listError) break

      totalScannedCount += pageCandidates.length
      candidates = pageCandidates
      const existingById = await loadExistingMap(pageCandidates)
      const skipSet = new Set(currentSkipIds)
      deltas = pageCandidates.filter(
        (c) => !skipSet.has(c.rawOrderId) && shouldFetchDelta(existingById.get(c.effectiveOrderId), c.rawStatus),
      )

      const reachedEnd = crossedCutoff || lastPageItemsCount < LIST_PAGE_LIMIT || currentBackfillPage >= MAX_BACKFILL_PAGES
      if (deltas.length > 0 || reachedEnd || step === maxPagesToScan - 1) break
      currentBackfillPage += 1
      currentSkipIds = []
    }
  } else {
    candidates = await scanPagesRange(1, MAX_LIST_PAGES)
    totalScannedCount = candidates.length
    if (!listError) {
      const existingById = await loadExistingMap(candidates)
      deltas = candidates
        .filter((c) => shouldFetchDelta(existingById.get(c.effectiveOrderId), c.rawStatus))
        .sort((a, b) => (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0))
    }
  }

  summary.scanned = totalScannedCount

  if (listError) {
    summary.error = listError
    summary.cooldown = hitRateLimit
    summary.retry_after_seconds = rateLimitRetrySeconds
    if (backfill && hitRateLimit) {
      summary.backfill = {
        page: currentBackfillPage,
        next_page: currentBackfillPage,
        has_more: true,
        attempted_order_ids: [],
        skipped: 0,
        reached_cutoff: false,
      }
    }
    const cooldownMs = computeCooldownMs(rateLimitRetrySeconds)
    await saveSyncState(db, stateExists, conn.id, {
      last_checked_at: nowIso,
      last_error: listError,
      ...(backfill?.background
        ? {
            backfill_active: true,
            backfill_page: currentBackfillPage,
            backfill_skip_order_ids: currentSkipIds,
            backfill_scanned: (existingState?.backfill_scanned ?? 0) + totalScannedCount,
          }
        : {}),
      ...(hitRateLimit ? { cooldown_until: new Date(nowMs + cooldownMs).toISOString() } : {}),
    })
    return summary
  }

  const detailCap = backfill ? MAX_BACKFILL_DETAIL_FETCHES : MAX_DETAIL_FETCHES
  summary.deltas = deltas.length
  const batch = deltas.slice(0, detailCap)
  const hasMoreAfterBatch = deltas.length > batch.length

  const preloadedConfig = batch.length > 0 ? await loadProductConfig(db) : undefined
  let lastProcessedOrderIso: string | null = null
  let abortedDetail = false
  const attemptedOrderIds: string[] = []
  let skippedInBatch = 0

  for (const delta of batch) {
    const detailRes = await authedGet<unknown>(`/orders/${encodeURIComponent(delta.rawOrderId)}`)
    if (!detailRes.ok) {
      abortedDetail = true
      summary.error = `DETAIL_${detailRes.error}`
      if (detailRes.rateLimited) {
        summary.cooldown = true
        summary.retry_after_seconds = detailRes.retryAfterSeconds
      }
      break
    }
    if (detailRes.rateLimitWaitSeconds !== null) {
      proactiveWaitSeconds = detailRes.rateLimitWaitSeconds
    }

    attemptedOrderIds.push(delta.rawOrderId)
    const action = await ingestDetailPayload(db, conn, detailRes.data, delta.rawOrderId, preloadedConfig)
    if (action === 'inserted' || action === 'updated') {
      summary.synced += 1
    } else if (action === 'noop_already_paid') {
      summary.noop += 1
    } else {
      skippedInBatch += 1
    }
    if (delta.createdAtIso) {
      lastProcessedOrderIso = delta.createdAtIso
    }
  }

  // Jika bukan backfill, tidak ada backlog catch-up, dan masih ada kuota subrequest, putar hingga 4 order
  // Pending berusia 15m..72h (cakupan hingga 300 baris agar toko padat tidak kelaparan rotasi).
  const remainingBudget = Math.max(0, detailCap - batch.length)
  const pendingCheckCap = Math.min(PENDING_RECHECK_LIMIT, remainingBudget)
  if (!backfill && !hasMoreAfterBatch && !abortedDetail && pendingCheckCap > 0) {
    const floor72hMs = nowMs - PENDING_LOOKBACK_CAP_MS
    const pendingRows = await db.selectRows<PendingOrderRow>(
      'orders',
      {
        connection_id: `eq.${conn.id}`,
        app_status: 'eq.Pending',
        created_at: `gte.${new Date(floor72hMs).toISOString()}`,
        order: 'created_at.asc',
        limit: String(PENDING_QUERY_LIMIT),
      },
      'order_id,raw_order_id,created_at',
    )
    const agedPending = pendingRows.filter((row) => {
      const createdMs = parseTimestampMs(row.created_at)
      return createdMs !== null && createdMs <= nowMs - PENDING_RECHECK_MIN_AGE_MS
    })

    if (agedPending.length > 0) {
      const rotationStart =
        (Math.floor(nowMs / RECHECK_INTERVAL_MS) * PENDING_RECHECK_LIMIT) % agedPending.length
      const selected: PendingOrderRow[] = []
      const count = Math.min(pendingCheckCap, agedPending.length)
      for (let i = 0; i < count; i += 1) {
        const item = agedPending[(rotationStart + i) % agedPending.length]
        if (item) selected.push(item)
      }

      for (const row of selected) {
        const rawOrderId = extractRawOrderId(row, conn.slug)
        if (!rawOrderId) continue
        summary.pending_checked += 1

        const detailRes = await authedGet<{ data?: { status?: unknown } }>(
          `/orders/${encodeURIComponent(rawOrderId)}`,
        )
        if (!detailRes.ok) {
          abortedDetail = true
          summary.error = `PENDING_${detailRes.error}`
          if (detailRes.rateLimited) summary.cooldown = true
          break
        }
        const remoteStatus =
          typeof detailRes.data?.data?.status === 'string'
            ? detailRes.data.data.status.trim().toLowerCase()
            : ''
        if (!remoteStatus || remoteStatus === 'pending') continue

        const action = await ingestDetailPayload(db, conn, detailRes.data)
        if (action === 'inserted' || action === 'updated') summary.synced += 1
        else if (action === 'noop_already_paid') summary.noop += 1
      }
    }
  }

  if (backfill) {
    const reachedPageEnd =
      crossedCutoff || lastPageItemsCount < LIST_PAGE_LIMIT || currentBackfillPage >= MAX_BACKFILL_PAGES
    const retryableAbort = abortedDetail && summary.cooldown
    const hasMore = retryableAbort || (!abortedDetail && (hasMoreAfterBatch || !reachedPageEnd))
    const nextPage = hasMore
      ? retryableAbort || hasMoreAfterBatch
        ? currentBackfillPage
        : currentBackfillPage + 1
      : null
    if (!summary.cooldown && proactiveWaitSeconds !== null && hasMore) {
      summary.retry_after_seconds = proactiveWaitSeconds
    }
    summary.backfill = {
      page: currentBackfillPage,
      next_page: nextPage,
      has_more: hasMore,
      attempted_order_ids: attemptedOrderIds,
      skipped: skippedInBatch,
      reached_cutoff: reachedPageEnd,
    }
    const existingCursorIso = existingState?.last_synced_order_at ?? null
    const preservedCursorIso =
      newestOrderMs !== null && (lastSyncedMs === null || newestOrderMs > lastSyncedMs)
        ? newestOrderIso
        : existingCursorIso
    const cooldownMs = computeCooldownMs(summary.retry_after_seconds)
    const nextSkipIds =
      nextPage === currentBackfillPage
        ? Array.from(new Set([...currentSkipIds, ...attemptedOrderIds])).slice(0, LIST_PAGE_LIMIT)
        : []
    const backgroundPatch = backfill.background
      ? {
          backfill_active: hasMore,
          backfill_floor_at: new Date(floorMs).toISOString(),
          backfill_page: nextPage ?? currentBackfillPage,
          backfill_skip_order_ids: hasMore ? nextSkipIds : [],
          backfill_scanned: (existingState?.backfill_scanned ?? 0) + totalScannedCount,
          backfill_synced: (existingState?.backfill_synced ?? 0) + summary.synced,
          backfill_completed_at: hasMore ? null : nowIso,
        }
      : {}
    await saveSyncState(db, stateExists, conn.id, {
      last_checked_at: nowIso,
      last_synced_order_at: preservedCursorIso,
      needs_catchup: existingState?.needs_catchup ?? false,
      last_missing_count: summary.synced,
      cooldown_until:
        summary.cooldown || (!summary.cooldown && proactiveWaitSeconds !== null && hasMore && backfill.background)
          ? new Date(nowMs + cooldownMs).toISOString()
          : null,
      last_error: summary.error,
      ...backgroundPatch,
    })
    return summary
  }

  summary.needs_catchup = hasMoreAfterBatch || abortedDetail
  const nextCursorIso =
    abortedDetail
      ? existingState?.last_synced_order_at ?? null
      : hasMoreAfterBatch
        ? lastProcessedOrderIso ?? existingState?.last_synced_order_at ?? null
        : newestOrderIso ?? existingState?.last_synced_order_at ?? null

  await saveSyncState(db, stateExists, conn.id, {
    last_checked_at: nowIso,
    last_synced_order_at: nextCursorIso,
    needs_catchup: summary.needs_catchup,
    last_missing_count: summary.synced,
    cooldown_until: summary.cooldown ? new Date(nowMs + COOLDOWN_MS).toISOString() : null,
    last_error: summary.error,
  })

  return summary
}

export async function runOrderOnlineSyncBatch(
  db: Db,
  env: Env,
  nowDate: Date,
  options: { connectionId?: string; orderId?: string; all?: boolean; limit?: number; backfill?: BackfillOptions } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ checked: number; synced: number; results: ConnectionSyncSummary[] }> {
  const [connections, states] = await Promise.all([
    db.selectRows<ConnectionRow>(
      'orderonline_connections',
      { active: 'is.true', order: 'created_at.asc,id.asc', limit: '500' },
      'id,name,slug,active,api_token_encrypted,last_received_at,created_at,oo_profile_synced_at',
    ),
    db.selectRows<SyncStateRow>(
      'orderonline_sync_state',
      {},
      'connection_id,api_jwt_encrypted,api_jwt_expires_at,last_checked_at,last_synced_order_at,needs_catchup,cooldown_until,last_missing_count,last_error,backfill_active,backfill_floor_at,backfill_page,backfill_skip_order_ids,backfill_scanned,backfill_synced,backfill_completed_at',
    ),
  ])

  const withToken = connections.filter((c) => Boolean(c.api_token_encrypted))
  const stateById = new Map(states.map((s) => [s.connection_id, s]))
  const nowMs = nowDate.getTime()

  let targets: ConnectionRow[]
  if (options.connectionId) {
    targets = withToken.filter((c) => c.id === options.connectionId)
  } else if (options.all) {
    targets = withToken.filter((c) => {
      const st = stateById.get(c.id)
      const cooldownMs = parseTimestampMs(st?.cooldown_until)
      return cooldownMs === null || cooldownMs <= nowMs
    })
  } else {
    const syncHoursWib = parseSyncHoursWib(env.ORDERONLINE_SYNC_HOURS_WIB)
    const slotStartMs = getLatestScheduleSlotStartMs(nowMs, syncHoursWib)
    const due = withToken.filter((c) => {
      const st = stateById.get(c.id)
      const cooldownMs = parseTimestampMs(st?.cooldown_until)
      if (cooldownMs !== null && cooldownMs > nowMs) return false
      if (st?.needs_catchup || st?.backfill_active) return true
      const lastCheckedMs = parseTimestampMs(st?.last_checked_at)
      return lastCheckedMs === null || lastCheckedMs < slotStartMs
    })

    due.sort((a, b) => {
      const sa = stateById.get(a.id)
      const sb = stateById.get(b.id)
      if (Boolean(sa?.needs_catchup) !== Boolean(sb?.needs_catchup)) {
        return sa?.needs_catchup ? -1 : 1
      }
      if (Boolean(sa?.backfill_active) !== Boolean(sb?.backfill_active)) {
        return sa?.backfill_active ? -1 : 1
      }
      const ma = parseTimestampMs(sa?.last_checked_at)
      const mb = parseTimestampMs(sb?.last_checked_at)
      if (ma === null && mb === null) return 0
      if (ma === null) return -1
      if (mb === null) return 1
      return ma - mb
    })

    targets = due.slice(0, options.limit ?? MAX_CONNECTIONS_PER_RUN)
  }

  const results: ConnectionSyncSummary[] = []
  let syncedTotal = 0
  for (const conn of targets) {
    const st = stateById.get(conn.id)
    let effectiveBackfill = options.backfill
    if (!effectiveBackfill && !options.orderId && st?.backfill_active && !st.needs_catchup) {
      const floorMs = parseTimestampMs(st.backfill_floor_at) ?? nowMs - MAX_BACKFILL_DAYS * 24 * 60 * 60 * 1000
      effectiveBackfill = {
        lookbackDays: MAX_BACKFILL_DAYS,
        page: Math.max(1, Number(st.backfill_page ?? 1)),
        skipOrderIds: readSkipOrderIds(st.backfill_skip_order_ids),
        floorMs,
        background: true,
      }
    }
    const res = await syncSingleConnection(
      db,
      env,
      conn,
      st,
      nowDate,
      fetchImpl,
      options.orderId,
      effectiveBackfill,
    )
    results.push(res)
    syncedTotal += res.synced
  }

  return { checked: results.length, synced: syncedTotal, results }
}

/**
 * POST /api/internal/orderonline-sync/run
 *
 * Dipanggil cron Worker setiap 1 menit (dengan header `X-WA-Cron-Secret`); di dalamnya
 * memproses maksimal 1 toko per tick pada jadwal tetap 12 jam (default 00:00 & 12:00 WIB)
 * atau lanjutan `needs_catchup` agar tetap jauh di bawah batas subrequest & CPU Workers Free Plan.
 */
export async function runOrderOnlineSync(context: RouteContext): Promise<Response> {
  const expectedSecret = (context.env.WA_CRON_SECRET ?? '').trim()
  const providedSecret = (context.request.headers.get('x-wa-cron-secret') ?? '').trim()
  if (expectedSecret === '' || !constantTimeEqual(expectedSecret, providedSecret)) {
    throw new ApiFailure('RESOURCE_NOT_FOUND')
  }

  const nowDate = context.env.ORDERONLINE_API_BASE ? context.now : new Date()
  const result = await runOrderOnlineSyncBatch(context.db, context.env, nowDate)
  return ok(result)
}

/**
 * POST /api/integrations/orderonline/sync
 *
 * Trigger manual backup sync / backfill (atau per Order ID tertentu) oleh admin dengan izin `config.integrasi`.
 */
export async function syncOrderOnlineNow(context: RouteContext): Promise<Response> {
  await requirePermission(context, 'config.integrasi')

  let connectionId: string | undefined
  let orderId: string | undefined
  let all = false
  let background = false
  let cancelBackfill = false
  let backfill: BackfillOptions | undefined
  try {
    const raw = (await context.request.json()) as Record<string, unknown> | null
    if (raw && typeof raw === 'object') {
      if (typeof raw['connection_id'] === 'string' && /^[0-9a-f-]{36}$/i.test(raw['connection_id'])) {
        connectionId = raw['connection_id']
      }
      if (typeof raw['order_id'] === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw['order_id'].trim())) {
        orderId = raw['order_id'].trim()
      }
      if (raw['all'] === true) all = true
      if (raw['background'] === true) background = true
      if (raw['cancel_backfill'] === true) cancelBackfill = true
      if (raw['lookback_days'] !== undefined) {
        const rawDays = Number(raw['lookback_days'])
        if (!Number.isInteger(rawDays) || rawDays < 1 || rawDays > MAX_BACKFILL_DAYS) {
          throw new ApiFailure('INVALID_ARGUMENT', undefined, `lookback_days harus bilangan bulat 1–${MAX_BACKFILL_DAYS}`)
        }
        const rawPage = raw['page'] === undefined ? 1 : Number(raw['page'])
        if (!Number.isInteger(rawPage) || rawPage < 1 || rawPage > MAX_BACKFILL_PAGES) {
          throw new ApiFailure('INVALID_ARGUMENT', undefined, `page harus bilangan bulat 1–${MAX_BACKFILL_PAGES}`)
        }
        const skipOrderIds = readSkipOrderIds(raw['skip_order_ids'])
        backfill = { lookbackDays: rawDays, page: rawPage, skipOrderIds, background }
      }
    }
  } catch (err) {
    if (err instanceof ApiFailure) throw err
    // Body opsional — kosong berarti jalankan batch standar.
  }

  if ((backfill || cancelBackfill) && !connectionId) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Backfill membutuhkan connection_id toko target.')
  }

  const nowDate = context.env.ORDERONLINE_API_BASE ? context.now : new Date()
  const nowMs = nowDate.getTime()

  if (cancelBackfill && connectionId) {
    await context.db.updateRows(
      'orderonline_sync_state',
      { connection_id: `eq.${connectionId}` },
      { backfill_active: false, backfill_skip_order_ids: [] },
    )
    return ok({ checked: 0, synced: 0, cancelled: true, results: [] })
  }

  if (backfill?.background && connectionId) {
    const existingRows = await context.db.selectRows<SyncStateRow>(
      'orderonline_sync_state',
      { connection_id: `eq.${connectionId}` },
      'connection_id,cooldown_until',
    )
    const floorIso = new Date(nowMs - backfill.lookbackDays * 24 * 60 * 60 * 1000).toISOString()
    await saveSyncState(context.db, Boolean(existingRows[0]), connectionId, {
      backfill_active: true,
      backfill_floor_at: floorIso,
      backfill_page: 1,
      backfill_skip_order_ids: [],
      backfill_scanned: 0,
      backfill_synced: 0,
      backfill_completed_at: null,
      last_error: null,
    })

    const cooldownMs = parseTimestampMs(existingRows[0]?.cooldown_until)
    if (cooldownMs !== null && cooldownMs > nowMs) {
      return ok({
        checked: 0,
        synced: 0,
        queued: true,
        cooldown_until: existingRows[0]?.cooldown_until ?? null,
        results: [],
      })
    }

    backfill.floorMs = Date.parse(floorIso)
  }

  const result = await runOrderOnlineSyncBatch(context.db, context.env, nowDate, {
    connectionId,
    orderId: connectionId && !backfill ? orderId : undefined,
    all: backfill ? false : all,
    backfill,
  })
  return ok(result)
}
