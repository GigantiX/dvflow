import {
  CTA_DEFAULT_ACCENT_COLOR,
  CTA_DEFAULT_BUTTON_TEXT,
  CTA_DEFAULT_HEADING,
  CTA_MAX_SESSIONS_PER_BATCH,
  buildCtaEmbedSnippet,
  buildCtaJsonUrl,
  buildCtaPublicPayload,
  buildCtaR2Key,
  formatCalendarEventToCtaDraft,
  isUpcomingCalendarEventWib,
  normalizeCtaAccentColor,
  validateCtaBatchKey,
  validateCtaCheckoutUrl,
  type CalendarEventCandidate,
  type CtaBatchStatus,
  type CtaBatchSummary,
  type CtaSessionItem,
  type CtaSessionStatus,
} from '@dvflow/shared'
import type { Env } from '../env'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import {
  LP_PERMISSION,
  UUID_PATTERN,
  assertCanEditLpResource,
  assertUuidParam,
  canManageAllLp,
  loadAdvertisersMap,
  loadUsersLookup,
  lpMediaBaseUrl,
  lpPublicBaseUrl,
  resolveAndAssertAdvertiserCode,
  type AdvertiserMasterRow,
  type UserLookupRow,
} from './access'

type CtaBatchRow = {
  id: string
  batch_key: string
  advertiser_code: string
  name: string
  heading: string
  subheading: string | null
  default_button_text: string
  accent_color: string
  status: CtaBatchStatus
  archived_at: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

type CtaSessionRow = CtaSessionItem

type EventCalendarRow = {
  id: string
  product_code: string
  category: string
  event_date: string
  start_time: string
  location: string
  city: string | null
}

type ProductRow = { id: string; code: string; name: string; active: boolean }
type ProductAdvertiserRow = { product_id: string; advertiser_id: string }

const BATCH_SELECT =
  'id,batch_key,advertiser_code,name,heading,subheading,default_button_text,accent_color,status,archived_at,created_by,updated_by,created_at,updated_at'
const SESSION_SELECT =
  'id,batch_id,sort_order,title,subtitle,price_label,original_price_label,badge_text,button_text,checkout_url,status,source_event_id,created_at,updated_at'

async function syncCtaBatchToR2(
  env: Env,
  batch: CtaBatchRow,
  sessions: CtaSessionRow[],
  updatedAtIso: string,
  oldBatchKey?: string | null,
): Promise<boolean> {
  const bucket = env.LP_MEDIA_BUCKET
  if (!bucket) return false
  const payload = buildCtaPublicPayload(batch, sessions, updatedAtIso)
  await bucket.put(buildCtaR2Key(batch.batch_key), JSON.stringify(payload), {
    httpMetadata: {
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=10, stale-while-revalidate=30',
    },
  })
  if (oldBatchKey && oldBatchKey !== batch.batch_key) {
    await bucket.delete(buildCtaR2Key(oldBatchKey))
  }
  return true
}

function formatBatchSummary(
  row: CtaBatchRow,
  sessions: CtaSessionRow[],
  publicBase: string,
  mediaBase: string,
  advertisersByCode: Map<string, AdvertiserMasterRow>,
  users: Map<string, UserLookupRow>,
  canEdit: boolean,
): CtaBatchSummary {
  const ordered = [...sessions].sort((a, b) => a.sort_order - b.sort_order)
  const adv = advertisersByCode.get(row.advertiser_code)
  const creator = row.created_by ? users.get(row.created_by) : undefined
  return {
    id: row.id,
    batch_key: row.batch_key,
    advertiser_code: row.advertiser_code,
    advertiser_name: adv?.name ?? null,
    name: row.name,
    heading: row.heading,
    subheading: row.subheading,
    default_button_text: row.default_button_text,
    accent_color: row.accent_color,
    status: row.status,
    archived_at: row.archived_at,
    embed_code: buildCtaEmbedSnippet(publicBase, row.batch_key),
    json_url: buildCtaJsonUrl(mediaBase, row.batch_key),
    open_count: ordered.filter((s) => s.status === 'open').length,
    sold_out_count: ordered.filter((s) => s.status === 'sold_out').length,
    hidden_count: ordered.filter((s) => s.status === 'hidden').length,
    total_sessions: ordered.length,
    sessions: ordered,
    created_by: row.created_by,
    creator_name: creator?.display_name ?? null,
    updated_at: row.updated_at,
    can_edit: canEdit,
  }
}

type ValidatedSessionInput = {
  title: string
  subtitle: string | null
  price_label: string | null
  original_price_label: string | null
  badge_text: string | null
  button_text: string | null
  checkout_url: string
  status: CtaSessionStatus
  source_event_id: string | null
}

function parseSessionList(raw: unknown): ValidatedSessionInput[] {
  if (!Array.isArray(raw)) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Daftar jadwal/sesi harus berupa array.')
  }
  if (raw.length > CTA_MAX_SESSIONS_PER_BATCH) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `Maksimal ${CTA_MAX_SESSIONS_PER_BATCH} jadwal per batch.`)
  }
  const out: ValidatedSessionInput[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i]
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, `Format jadwal ke-${i + 1} tidak valid.`)
    }
    const obj = item as Record<string, unknown>
    const title = typeof obj['title'] === 'string' ? obj['title'].trim() : ''
    if (title === '' || title.length > 160) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, `Judul jadwal ke-${i + 1} wajib diisi (maks 160 karakter).`)
    }
    const rawUrl = typeof obj['checkout_url'] === 'string' ? obj['checkout_url'] : ''
    const checkoutUrl = validateCtaCheckoutUrl(rawUrl)
    if (!checkoutUrl) {
      throw new ApiFailure(
        'INVALID_ARGUMENT',
        undefined,
        `Link Checkout jadwal "${title}" harus berupa URL https:// yang valid.`,
      )
    }
    const rawStatus = typeof obj['status'] === 'string' ? obj['status'].trim() : 'open'
    if (rawStatus !== 'open' && rawStatus !== 'sold_out' && rawStatus !== 'hidden') {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, `Status jadwal "${title}" tidak valid.`)
    }
    const rawSource = typeof obj['source_event_id'] === 'string' ? obj['source_event_id'].trim() : ''
    const sourceEventId = rawSource !== '' && UUID_PATTERN.test(rawSource) ? rawSource : null
    const trimOpt = (key: string, max: number): string | null => {
      const val = typeof obj[key] === 'string' ? obj[key].trim() : ''
      if (val === '') return null
      return val.slice(0, max)
    }
    out.push({
      title,
      subtitle: trimOpt('subtitle', 240),
      price_label: trimOpt('price_label', 60),
      original_price_label: trimOpt('original_price_label', 60),
      badge_text: trimOpt('badge_text', 60),
      button_text: trimOpt('button_text', 60),
      checkout_url: checkoutUrl,
      status: rawStatus,
      source_event_id: sourceEventId,
    })
  }
  return out
}

function parseBatchFields(body: Record<string, unknown>) {
  const name = (readString(body, 'name') ?? '').trim()
  if (name === '' || name.length > 160) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Nama batch CTA wajib diisi (maks 160 karakter).')
  }
  const batchKey = validateCtaBatchKey(readString(body, 'batch_key') ?? '')
  if (!batchKey) {
    throw new ApiFailure(
      'INVALID_ARGUMENT',
      undefined,
      'Kode batch CTA harus 2–60 karakter (huruf kecil, angka, tanda hubung).',
    )
  }
  const heading = ((readString(body, 'heading') ?? '').trim() || CTA_DEFAULT_HEADING).slice(0, 160)
  const rawSub = (readString(body, 'subheading') ?? '').trim()
  const subheading = rawSub !== '' ? rawSub.slice(0, 300) : null
  const defaultButtonText = ((readString(body, 'default_button_text') ?? '').trim() || CTA_DEFAULT_BUTTON_TEXT).slice(0, 60)
  const accentColor = normalizeCtaAccentColor(readString(body, 'accent_color'), CTA_DEFAULT_ACCENT_COLOR)
  const sessions = parseSessionList(body['sessions'] ?? [])
  return { name, batchKey, heading, subheading, defaultButtonText, accentColor, sessions }
}

async function assertBatchKeyAvailable(context: RouteContext, batchKey: string, excludeId?: string): Promise<void> {
  const rows = await context.db.selectRows<{ id: string }>('lp_cta_batches', { batch_key: `eq.${batchKey}` }, 'id')
  if (rows.some((r) => r.id !== excludeId)) {
    throw new ApiFailure('LP_CTA_KEY_TAKEN')
  }
}

/** GET /api/lp/cta-batches?status=active|archived|all&advertiser_code=&search= */
export async function listCtaBatches(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const params = context.url.searchParams
  const statusFilter = (params.get('status') ?? 'active').trim()
  const advFilter = (params.get('advertiser_code') ?? '').trim()
  const search = (params.get('search') ?? '').trim().toLowerCase()

  const [batches, allSessions, advertisersData, users] = await Promise.all([
    context.db.selectRows<CtaBatchRow>('lp_cta_batches', { order: 'updated_at.desc', limit: '1000' }, BATCH_SELECT),
    context.db.selectRows<CtaSessionRow>('lp_cta_sessions', { order: 'sort_order.asc', limit: '5000' }, SESSION_SELECT),
    loadAdvertisersMap(context),
    loadUsersLookup(context),
  ])

  const sessionsByBatch = new Map<string, CtaSessionRow[]>()
  for (const s of allSessions) {
    const list = sessionsByBatch.get(s.batch_id) ?? []
    list.push(s)
    sessionsByBatch.set(s.batch_id, list)
  }

  const publicBase = lpPublicBaseUrl(context.env)
  const mediaBase = lpMediaBaseUrl(context.env)
  const manageAll = canManageAllLp(actor)
  const lockedAdvCode = actor.advertiser_id ? (advertisersData.byId.get(actor.advertiser_id)?.code ?? null) : null

  const filtered = batches
    .filter((row) => {
      if (statusFilter === 'active' && row.status !== 'active') return false
      if (statusFilter === 'archived' && row.status !== 'archived') return false
      if (advFilter !== '' && row.advertiser_code !== advFilter) return false
      if (search !== '') {
        const advName = advertisersData.byCode.get(row.advertiser_code)?.name ?? ''
        const haystack = `${row.name} ${row.batch_key} ${row.heading} ${advName}`.toLowerCase()
        if (!haystack.includes(search)) return false
      }
      return true
    })
    .map((row) =>
      formatBatchSummary(
        row,
        sessionsByBatch.get(row.id) ?? [],
        publicBase,
        mediaBase,
        advertisersData.byCode,
        users,
        manageAll || row.created_by === actor.id,
      ),
    )

  return ok({
    batches: filtered,
    advertisers: advertisersData.list.filter((a) => a.active !== false),
    locked_advertiser_code: lockedAdvCode,
    can_manage_all: manageAll,
    public_base_url: publicBase,
    media_base_url: mediaBase,
  })
}

/**
 * GET /api/lp/cta-batches/calendar-events?advertiser_code=01
 * Tombol "Cek Kalender Event": mencari jadwal mendatang di `event_calendar` yang bersesuaian
 * dengan produk milik pengiklan tersebut, sekaligus menyediakan event lain bila diperlukan.
 */
export async function checkCalendarEventsForCta(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const reqCode = (context.url.searchParams.get('advertiser_code') ?? '').trim()
  const [advertisersData, products, links, events] = await Promise.all([
    loadAdvertisersMap(context),
    context.db.selectRows<ProductRow>('products', { order: 'code.asc' }, 'id,code,name,active'),
    context.db.selectRows<ProductAdvertiserRow>('product_advertisers', {}, 'product_id,advertiser_id'),
    context.db.selectRows<EventCalendarRow>(
      'event_calendar',
      { order: 'event_date.asc,start_time.asc', limit: '500' },
      'id,product_code,category,event_date,start_time,location,city',
    ),
  ])

  const targetAdv = actor.advertiser_id
    ? advertisersData.byId.get(actor.advertiser_id) ?? null
    : reqCode !== ''
      ? advertisersData.byCode.get(reqCode) ?? null
      : null

  const productById = new Map(products.map((p) => [p.id, p]))
  const productByCode = new Map(products.map((p) => [p.code.toUpperCase(), p]))

  const assignedCodes = new Set<string>()
  if (targetAdv) {
    for (const link of links) {
      if (link.advertiser_id !== targetAdv.id) continue
      const prod = productById.get(link.product_id)
      if (prod) assignedCodes.add(prod.code.toUpperCase())
    }
  }
  // Juga hormati user_product_access bila actor memiliki akses produk terbatas.
  if (assignedCodes.size === 0 && !actor.has_all_product_access) {
    const accessRows = await context.db.selectRows<{ product_code: string }>(
      'user_product_access',
      { user_id: `eq.${actor.id}` },
      'product_code',
    )
    for (const row of accessRows) assignedCodes.add(row.product_code.toUpperCase())
  }

  const upcoming = events.filter((ev) => isUpcomingCalendarEventWib(ev.event_date, ev.start_time, context.now))

  const toCandidate = (ev: EventCalendarRow): CalendarEventCandidate => {
    const prod = productByCode.get(ev.product_code.toUpperCase())
    const draft = formatCalendarEventToCtaDraft({
      category: ev.category,
      event_date: ev.event_date,
      start_time: ev.start_time,
      location: ev.location,
      city: ev.city,
      product_name: prod?.name,
    })
    return {
      id: ev.id,
      product_code: ev.product_code,
      product_name: prod?.name ?? ev.product_code,
      category: ev.category,
      event_date: ev.event_date,
      start_time: ev.start_time.slice(0, 5),
      location: ev.location,
      city: ev.city,
      suggested_title: draft.suggested_title,
      suggested_subtitle: draft.suggested_subtitle,
    }
  }

  const matchedEvents: CalendarEventCandidate[] = []
  const otherEvents: CalendarEventCandidate[] = []
  for (const ev of upcoming) {
    const candidate = toCandidate(ev)
    if (assignedCodes.size === 0 || assignedCodes.has(ev.product_code.toUpperCase())) {
      matchedEvents.push(candidate)
    } else {
      otherEvents.push(candidate)
    }
  }

  return ok({
    advertiser_code: targetAdv?.code ?? null,
    assigned_product_codes: Array.from(assignedCodes).sort(),
    matched_events: matchedEvents,
    other_events: otherEvents,
  })
}

/** POST /api/lp/cta-batches */
export async function createCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const body = await readJsonObject(context.request)
  const adv = await resolveAndAssertAdvertiserCode(context, actor, readString(body, 'advertiser_code'))
  const input = parseBatchFields(body)
  await assertBatchKeyAvailable(context, input.batchKey)

  const created = await context.db.insertRow<CtaBatchRow>(
    'lp_cta_batches',
    {
      batch_key: input.batchKey,
      advertiser_code: adv.code,
      name: input.name,
      heading: input.heading,
      subheading: input.subheading,
      default_button_text: input.defaultButtonText,
      accent_color: input.accentColor,
      status: 'active',
      created_by: actor.id,
      updated_by: actor.id,
    },
    BATCH_SELECT,
  )

  const createdSessions: CtaSessionRow[] = []
  for (let i = 0; i < input.sessions.length; i += 1) {
    const s = input.sessions[i] as ValidatedSessionInput
    const row = await context.db.insertRow<CtaSessionRow>(
      'lp_cta_sessions',
      {
        batch_id: created.id,
        sort_order: i,
        title: s.title,
        subtitle: s.subtitle,
        price_label: s.price_label,
        original_price_label: s.original_price_label,
        badge_text: s.badge_text,
        button_text: s.button_text,
        checkout_url: s.checkout_url,
        status: s.status,
        source_event_id: s.source_event_id,
      },
      SESSION_SELECT,
    )
    createdSessions.push(row)
  }

  const synced = await syncCtaBatchToR2(context.env, created, createdSessions, context.now.toISOString())
  const [advertisersData, users] = await Promise.all([loadAdvertisersMap(context), loadUsersLookup(context)])

  return ok(
    {
      batch: formatBatchSummary(
        created,
        createdSessions,
        lpPublicBaseUrl(context.env),
        lpMediaBaseUrl(context.env),
        advertisersData.byCode,
        users,
        true,
      ),
      synced_to_r2: synced,
    },
    { status: 201 },
  )
}

/** PATCH /api/lp/cta-batches/:id */
export async function updateCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const id = assertUuidParam(context.params['id'], 'batch CTA')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Batch CTA tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'Batch CTA')

  const body = await readJsonObject(context.request)
  const adv = await resolveAndAssertAdvertiserCode(
    context,
    actor,
    readString(body, 'advertiser_code') ?? existing.advertiser_code,
  )
  const input = parseBatchFields(body)
  await assertBatchKeyAvailable(context, input.batchKey, existing.id)

  const nowIso = context.now.toISOString()
  const patch = {
    batch_key: input.batchKey,
    advertiser_code: adv.code,
    name: input.name,
    heading: input.heading,
    subheading: input.subheading,
    default_button_text: input.defaultButtonText,
    accent_color: input.accentColor,
    updated_by: actor.id,
    updated_at: nowIso,
  }
  await context.db.updateRows('lp_cta_batches', { id: `eq.${id}` }, patch)

  // Ganti susunan sesi secara bersih agar urutan dan perubahan selalu sinkron.
  await context.db.deleteRows('lp_cta_sessions', { batch_id: `eq.${id}` })
  const nextSessions: CtaSessionRow[] = []
  for (let i = 0; i < input.sessions.length; i += 1) {
    const s = input.sessions[i] as ValidatedSessionInput
    const row = await context.db.insertRow<CtaSessionRow>(
      'lp_cta_sessions',
      {
        batch_id: id,
        sort_order: i,
        title: s.title,
        subtitle: s.subtitle,
        price_label: s.price_label,
        original_price_label: s.original_price_label,
        badge_text: s.badge_text,
        button_text: s.button_text,
        checkout_url: s.checkout_url,
        status: s.status,
        source_event_id: s.source_event_id,
      },
      SESSION_SELECT,
    )
    nextSessions.push(row)
  }

  const updated: CtaBatchRow = { ...existing, ...patch }
  const synced = await syncCtaBatchToR2(context.env, updated, nextSessions, nowIso, existing.batch_key)
  const [advertisersData, users] = await Promise.all([loadAdvertisersMap(context), loadUsersLookup(context)])

  return ok({
    batch: formatBatchSummary(
      updated,
      nextSessions,
      lpPublicBaseUrl(context.env),
      lpMediaBaseUrl(context.env),
      advertisersData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/** PATCH /api/lp/cta-batches/:id/sessions/:sessionId/status — Quick Toggle 1-Klik ramah HP */
export async function toggleCtaSessionStatus(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const id = assertUuidParam(context.params['id'], 'batch CTA')
  const sessionId = assertUuidParam(context.params['sessionId'], 'sesi CTA')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Batch CTA tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'Batch CTA')

  const body = await readJsonObject(context.request)
  const nextStatus = (readString(body, 'status') ?? '').trim()
  if (nextStatus !== 'open' && nextStatus !== 'sold_out' && nextStatus !== 'hidden') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Status sesi harus open, sold_out, atau hidden.')
  }

  const sessions = await context.db.selectRows<CtaSessionRow>(
    'lp_cta_sessions',
    { batch_id: `eq.${id}`, order: 'sort_order.asc' },
    SESSION_SELECT,
  )
  const target = sessions.find((s) => s.id === sessionId)
  if (!target) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Jadwal tidak ditemukan pada batch ini.')
  }

  const nowIso = context.now.toISOString()
  await context.db.updateRows(
    'lp_cta_sessions',
    { id: `eq.${sessionId}` },
    { status: nextStatus, updated_at: nowIso },
  )
  await context.db.updateRows('lp_cta_batches', { id: `eq.${id}` }, { updated_by: actor.id, updated_at: nowIso })

  const nextSessions = sessions.map((s) =>
    s.id === sessionId ? { ...s, status: nextStatus as CtaSessionStatus, updated_at: nowIso } : s,
  )
  const updatedBatch: CtaBatchRow = { ...existing, updated_by: actor.id, updated_at: nowIso }
  const synced = await syncCtaBatchToR2(context.env, updatedBatch, nextSessions, nowIso)
  const [advertisersData, users] = await Promise.all([loadAdvertisersMap(context), loadUsersLookup(context)])

  return ok({
    batch: formatBatchSummary(
      updatedBatch,
      nextSessions,
      lpPublicBaseUrl(context.env),
      lpMediaBaseUrl(context.env),
      advertisersData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/** POST /api/lp/cta-batches/:id/archive */
export async function archiveCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const id = assertUuidParam(context.params['id'], 'batch CTA')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Batch CTA tidak ditemukan.')
  assertCanEditLpResource(actor, existing.created_by, 'Batch CTA')

  const nowIso = context.now.toISOString()
  const patch = { status: 'archived' as const, archived_at: nowIso, updated_by: actor.id, updated_at: nowIso }
  await context.db.updateRows('lp_cta_batches', { id: `eq.${id}` }, patch)

  const sessions = await context.db.selectRows<CtaSessionRow>(
    'lp_cta_sessions',
    { batch_id: `eq.${id}`, order: 'sort_order.asc' },
    SESSION_SELECT,
  )
  const updated: CtaBatchRow = { ...existing, ...patch }
  const synced = await syncCtaBatchToR2(context.env, updated, sessions, nowIso)
  const [advertisersData, users] = await Promise.all([loadAdvertisersMap(context), loadUsersLookup(context)])

  return ok({
    batch: formatBatchSummary(
      updated,
      sessions,
      lpPublicBaseUrl(context.env),
      lpMediaBaseUrl(context.env),
      advertisersData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/** POST /api/lp/cta-batches/:id/restore */
export async function restoreCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const id = assertUuidParam(context.params['id'], 'batch CTA')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Batch CTA tidak ditemukan.')
  assertCanEditLpResource(actor, existing.created_by, 'Batch CTA')

  const nowIso = context.now.toISOString()
  const patch = { status: 'active' as const, archived_at: null, updated_by: actor.id, updated_at: nowIso }
  await context.db.updateRows('lp_cta_batches', { id: `eq.${id}` }, patch)

  const sessions = await context.db.selectRows<CtaSessionRow>(
    'lp_cta_sessions',
    { batch_id: `eq.${id}`, order: 'sort_order.asc' },
    SESSION_SELECT,
  )
  const updated: CtaBatchRow = { ...existing, ...patch }
  const synced = await syncCtaBatchToR2(context.env, updated, sessions, nowIso)
  const [advertisersData, users] = await Promise.all([loadAdvertisersMap(context), loadUsersLookup(context)])

  return ok({
    batch: formatBatchSummary(
      updated,
      sessions,
      lpPublicBaseUrl(context.env),
      lpMediaBaseUrl(context.env),
      advertisersData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/** DELETE /api/lp/cta-batches/:id */
export async function deleteCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const id = assertUuidParam(context.params['id'], 'batch CTA')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Batch CTA tidak ditemukan.')
  assertCanEditLpResource(actor, existing.created_by, 'Batch CTA')

  await context.db.updateRows('landing_pages', { cta_batch_id: `eq.${id}` }, { cta_batch_id: null })
  await context.db.deleteRows('lp_cta_sessions', { batch_id: `eq.${id}` })
  await context.db.deleteRows('lp_cta_batches', { id: `eq.${id}` })
  if (context.env.LP_MEDIA_BUCKET) {
    await context.env.LP_MEDIA_BUCKET.delete(buildCtaR2Key(existing.batch_key))
  }

  return ok({ deleted: true, id })
}
