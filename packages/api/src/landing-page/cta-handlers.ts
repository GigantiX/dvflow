import {
  CTA_DEFAULT_ACCENT_COLOR,
  CTA_DEFAULT_BUTTON_TEXT,
  CTA_DEFAULT_HEADING,
  CTA_DEFAULT_TEMPLATE_KEY,
  CTA_DEFAULT_THEME_MODE,
  CTA_MAX_SESSIONS_PER_BATCH,
  buildCtaEmbedSnippet,
  buildCtaJsonUrl,
  buildCtaPublicPayload,
  buildCtaR2Key,
  composeCtaSessionSubtitle,
  formatCalendarEventToCtaDraft,
  isUpcomingCalendarEventWib,
  normalizeCtaAccentColor,
  normalizeCtaTemplateKey,
  normalizeCtaThemeMode,
  validateCtaBatchKey,
  validateCtaCheckoutUrl,
  type CalendarEventCandidate,
  type CtaBatchStatus,
  type CtaBatchSummary,
  type CtaGlobalDefaults,
  type CtaSessionItem,
  type CtaSessionStatus,
  type CtaTemplateKey,
  type CtaThemeMode,
} from '@dvflow/shared'
import type { Env } from '../env'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { allowsProduct, productAccess, requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import {
  LP_PERMISSION,
  UUID_PATTERN,
  allowedActiveProducts,
  assertCanAccessLpScopedRow,
  assertCanEditLpResource,
  assertUuidParam,
  canManageAllLp,
  canViewLpScopedRow,
  loadAdvertisersMap,
  loadProductsMap,
  loadUsersLookup,
  lpMediaBaseUrl,
  lpPublicBaseUrl,
  normalizeLpProductCode,
  parseProductScopeFilter,
  resolveAndAssertAdvertiserCode,
  resolveAndAssertLpProductCode,
  type AdvertiserMasterRow,
  type ProductMasterRow,
  type UserLookupRow,
} from './access'

type CtaBatchRow = {
  id: string
  batch_key: string
  advertiser_code: string
  product_code?: string | null
  name: string
  heading: string
  subheading: string | null
  default_button_text: string
  accent_color: string
  template_key: CtaTemplateKey
  theme_mode: CtaThemeMode
  status: CtaBatchStatus
  archived_at: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

type CtaSettingsRow = {
  id: string
  default_template_key: string
  default_theme_mode: string
  updated_by: string | null
  updated_at: string
}

type CtaSessionRow = CtaSessionItem

type EventCalendarRow = {
  id: string
  product_code: string
  category: string
  event_date: string
  start_time: string
  time_zone?: string | null
  location: string
  city: string | null
}

type ProductRow = { id: string; code: string; name: string; active: boolean }
type ProductAdvertiserRow = { product_id: string; advertiser_id: string }

const BATCH_SELECT =
  'id,batch_key,advertiser_code,product_code,name,heading,subheading,default_button_text,accent_color,template_key,theme_mode,status,archived_at,created_by,updated_by,created_at,updated_at'
const SESSION_SELECT =
  'id,batch_id,sort_order,title,event_date_label,event_time_label,event_location,subtitle,price_label,original_price_label,badge_text,button_text,checkout_url,is_orderonline,status,source_event_id,created_at,updated_at'
const SETTINGS_SELECT = 'id,default_template_key,default_theme_mode,updated_by,updated_at'

async function loadCtaDefaults(context: RouteContext): Promise<CtaGlobalDefaults> {
  const rows = await context.db.selectRows<CtaSettingsRow>(
    'lp_cta_settings',
    { id: 'eq.default', limit: '1' },
    SETTINGS_SELECT,
  )
  const row = rows[0]
  return {
    template_key: normalizeCtaTemplateKey(row?.default_template_key, CTA_DEFAULT_TEMPLATE_KEY),
    theme_mode: normalizeCtaThemeMode(row?.default_theme_mode, CTA_DEFAULT_THEME_MODE),
  }
}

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
  productsByCode: Map<string, ProductMasterRow>,
  users: Map<string, UserLookupRow>,
  canEdit: boolean,
): CtaBatchSummary {
  const ordered = [...sessions].sort((a, b) => a.sort_order - b.sort_order)
  const adv = advertisersByCode.get(row.advertiser_code)
  const productCode = normalizeLpProductCode(row.product_code)
  const prod = productCode ? productsByCode.get(productCode) : undefined
  const creator = row.created_by ? users.get(row.created_by) : undefined
  return {
    id: row.id,
    batch_key: row.batch_key,
    advertiser_code: row.advertiser_code,
    advertiser_name: adv?.name ?? null,
    product_code: prod?.code ?? productCode,
    product_name: prod?.name ?? null,
    name: row.name,
    heading: row.heading,
    subheading: row.subheading,
    default_button_text: row.default_button_text,
    accent_color: row.accent_color,
    template_key: normalizeCtaTemplateKey(row.template_key, CTA_DEFAULT_TEMPLATE_KEY),
    theme_mode: normalizeCtaThemeMode(row.theme_mode, CTA_DEFAULT_THEME_MODE),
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
  event_date_label: string | null
  event_time_label: string | null
  event_location: string | null
  subtitle: string | null
  badge_text: string | null
  button_text: string | null
  checkout_url: string
  is_orderonline: boolean
  status: CtaSessionStatus
  source_event_id: string | null
}

function parseSessionList(raw: unknown): ValidatedSessionInput[] {
  if (!Array.isArray(raw)) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Daftar jadwal/sesi harus berupa array.')
  }
  if (raw.length > CTA_MAX_SESSIONS_PER_BATCH) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `Maksimal ${CTA_MAX_SESSIONS_PER_BATCH} jadwal per CTA Section.`)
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
    const eventDateLabel = trimOpt('event_date_label', 100)
    const eventTimeLabel = trimOpt('event_time_label', 100)
    const eventLocation = trimOpt('event_location', 240)
    const rawSub = trimOpt('subtitle', 240)
    const subtitle =
      rawSub ??
      composeCtaSessionSubtitle({
        event_date_label: eventDateLabel,
        event_time_label: eventTimeLabel,
        event_location: eventLocation,
      })

    out.push({
      title,
      event_date_label: eventDateLabel,
      event_time_label: eventTimeLabel,
      event_location: eventLocation,
      subtitle,
      badge_text: trimOpt('badge_text', 60),
      button_text: trimOpt('button_text', 60),
      checkout_url: checkoutUrl,
      is_orderonline: obj['is_orderonline'] === true,
      status: rawStatus,
      source_event_id: sourceEventId,
    })
  }
  return out
}

function parseBatchFields(body: Record<string, unknown>, defaults: CtaGlobalDefaults) {
  const name = (readString(body, 'name') ?? '').trim()
  if (name === '' || name.length > 160) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Nama CTA Section wajib diisi (maks 160 karakter).')
  }
  const batchKey = validateCtaBatchKey(readString(body, 'batch_key') ?? '')
  if (!batchKey) {
    throw new ApiFailure(
      'INVALID_ARGUMENT',
      undefined,
      'Kode embed CTA Section harus 2–60 karakter (huruf kecil, angka, tanda hubung).',
    )
  }
  const heading = ((readString(body, 'heading') ?? '').trim() || CTA_DEFAULT_HEADING).slice(0, 160)
  const rawSub = (readString(body, 'subheading') ?? '').trim()
  const subheading = rawSub !== '' ? rawSub.slice(0, 300) : null
  const defaultButtonText = ((readString(body, 'default_button_text') ?? '').trim() || CTA_DEFAULT_BUTTON_TEXT).slice(0, 60)
  const accentColor = normalizeCtaAccentColor(readString(body, 'accent_color'), CTA_DEFAULT_ACCENT_COLOR)
  const templateKey = normalizeCtaTemplateKey(readString(body, 'template_key'), defaults.template_key)
  const themeMode = normalizeCtaThemeMode(readString(body, 'theme_mode'), defaults.theme_mode)
  const sessions = parseSessionList(body['sessions'] ?? [])
  return { name, batchKey, heading, subheading, defaultButtonText, accentColor, templateKey, themeMode, sessions }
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
  const access = await productAccess(context, actor)
  const params = context.url.searchParams
  const productScope = parseProductScopeFilter(params.get('product_code'), access)
  const statusFilter = (params.get('status') ?? 'active').trim()
  const advFilter = (params.get('advertiser_code') ?? '').trim()
  const search = (params.get('search') ?? '').trim().toLowerCase()

  const [batches, allSessions, advertisersData, productsData, users, defaults] = await Promise.all([
    context.db.selectRows<CtaBatchRow>('lp_cta_batches', { order: 'updated_at.desc', limit: '1000' }, BATCH_SELECT),
    context.db.selectRows<CtaSessionRow>('lp_cta_sessions', { order: 'sort_order.asc', limit: '5000' }, SESSION_SELECT),
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
    loadCtaDefaults(context),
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
      if (!canViewLpScopedRow(access, row.product_code ?? null)) return false
      if (productScope !== '' && normalizeLpProductCode(row.product_code) !== productScope) return false
      if (statusFilter === 'active' && row.status !== 'active') return false
      if (statusFilter === 'archived' && row.status !== 'archived') return false
      if (advFilter !== '' && row.advertiser_code !== advFilter) return false
      if (search !== '') {
        const advName = advertisersData.byCode.get(row.advertiser_code)?.name ?? ''
        const prodCode = normalizeLpProductCode(row.product_code)
        const prodName = prodCode ? (productsData.byCode.get(prodCode)?.name ?? '') : ''
        const haystack = `${row.name} ${row.batch_key} ${row.heading} ${advName} ${prodCode ?? ''} ${prodName}`.toLowerCase()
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
        productsData.byCode,
        users,
        manageAll || row.created_by === actor.id,
      ),
    )

  return ok({
    batches: filtered,
    defaults,
    advertisers: advertisersData.list.filter((a) => a.active !== false),
    products: allowedActiveProducts(productsData.list, access),
    locked_advertiser_code: lockedAdvCode,
    can_manage_all: manageAll,
    public_base_url: publicBase,
    media_base_url: mediaBase,
  })
}

/** PATCH /api/lp/cta-settings — Ubah Template & Mode Default untuk CTA Section baru */
export async function saveCtaSettings(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const body = await readJsonObject(context.request)
  const rawTemplate = (readString(body, 'default_template_key') ?? readString(body, 'template_key') ?? '').trim().toLowerCase()
  const rawTheme = (readString(body, 'default_theme_mode') ?? readString(body, 'theme_mode') ?? '').trim().toLowerCase()

  if (rawTemplate !== 'card-clean' && rawTemplate !== 'ticket-pass' && rawTemplate !== 'milestone') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Template default harus card-clean, ticket-pass, atau milestone.')
  }
  if (rawTheme !== 'light' && rawTheme !== 'dark') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Mode tema default harus light atau dark.')
  }

  const nowIso = context.now.toISOString()
  const existing = await context.db.selectRows<CtaSettingsRow>(
    'lp_cta_settings',
    { id: 'eq.default', limit: '1' },
    SETTINGS_SELECT,
  )

  if (existing.length === 0) {
    await context.db.insertRow(
      'lp_cta_settings',
      {
        id: 'default',
        default_template_key: rawTemplate,
        default_theme_mode: rawTheme,
        updated_by: actor.id,
        updated_at: nowIso,
      },
      SETTINGS_SELECT,
    )
  } else {
    await context.db.updateRows(
      'lp_cta_settings',
      { id: 'eq.default' },
      {
        default_template_key: rawTemplate,
        default_theme_mode: rawTheme,
        updated_by: actor.id,
        updated_at: nowIso,
      },
    )
  }

  return ok({
    defaults: {
      template_key: rawTemplate as CtaTemplateKey,
      theme_mode: rawTheme as CtaThemeMode,
    },
  })
}

/**
 * GET /api/lp/cta-batches/calendar-events?advertiser_code=01
 * Menarik jadwal mendatang (WIB) di `event_calendar` yang bersesuaian dengan produk milik pengiklan.
 */
export async function checkCalendarEventsForCta(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const reqCode = (context.url.searchParams.get('advertiser_code') ?? '').trim()
  const reqProductCode = (context.url.searchParams.get('product_code') ?? '').trim().toUpperCase()
  const [advertisersData, products, links, events] = await Promise.all([
    loadAdvertisersMap(context),
    context.db.selectRows<ProductRow>('products', { order: 'code.asc' }, 'id,code,name,active'),
    context.db.selectRows<ProductAdvertiserRow>('product_advertisers', {}, 'product_id,advertiser_id'),
    context.db.selectRows<EventCalendarRow>(
      'event_calendar',
      { order: 'event_date.asc,start_time.asc', limit: '500' },
      'id,product_code,category,event_date,start_time,time_zone,location,city',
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
  if (assignedCodes.size === 0 && !actor.has_all_product_access) {
    const accessRows = await context.db.selectRows<{ product_code: string }>(
      'user_product_access',
      { user_id: `eq.${actor.id}` },
      'product_code',
    )
    for (const row of accessRows) assignedCodes.add(row.product_code.toUpperCase())
  }

  const upcoming = events.filter((ev) =>
    isUpcomingCalendarEventWib(ev.event_date, ev.start_time, context.now, ev.time_zone),
  )

  const toCandidate = (ev: EventCalendarRow): CalendarEventCandidate => {
    const prod = productByCode.get(ev.product_code.toUpperCase())
    const draft = formatCalendarEventToCtaDraft({
      category: ev.category,
      event_date: ev.event_date,
      start_time: ev.start_time,
      time_zone: ev.time_zone,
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
      suggested_date_label: draft.suggested_date_label,
      suggested_time_label: draft.suggested_time_label,
      suggested_location: draft.suggested_location,
      suggested_subtitle: draft.suggested_subtitle,
    }
  }

  const matchedEvents: CalendarEventCandidate[] = []
  const otherEvents: CalendarEventCandidate[] = []

  // Jika pengguna sedang membuka Product Scope spesifik (bukan "Semua Produk"),
  // scan HANYA jadwal milik produk tersebut tanpa mencampur produk lain.
  if (reqProductCode !== '') {
    const allowedByScope =
      access.all || allowsProduct(access, reqProductCode) || (access.codes.length === 0 && assignedCodes.has(reqProductCode))
    if (allowedByScope) {
      for (const ev of upcoming) {
        if (ev.product_code.toUpperCase() === reqProductCode) {
          matchedEvents.push(toCandidate(ev))
        }
      }
    }
  } else {
    for (const ev of upcoming) {
      if (!access.all && access.codes.length > 0 && !allowsProduct(access, ev.product_code)) continue
      const candidate = toCandidate(ev)
      if (assignedCodes.size === 0 || assignedCodes.has(ev.product_code.toUpperCase())) {
        matchedEvents.push(candidate)
      } else {
        otherEvents.push(candidate)
      }
    }
  }

  return ok({
    advertiser_code: targetAdv?.code ?? null,
    scoped_product_code: reqProductCode !== '' ? reqProductCode : null,
    assigned_product_codes: Array.from(assignedCodes).sort(),
    matched_events: matchedEvents,
    other_events: otherEvents,
  })
}

/** POST /api/lp/cta-batches */
export async function createCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)
  const [adv, productsData, defaults] = await Promise.all([
    resolveAndAssertAdvertiserCode(context, actor, readString(body, 'advertiser_code')),
    loadProductsMap(context),
    loadCtaDefaults(context),
  ])
  const productCode = resolveAndAssertLpProductCode(productsData.byCode, access, readString(body, 'product_code'))
  const input = parseBatchFields(body, defaults)
  await assertBatchKeyAvailable(context, input.batchKey)

  const created = await context.db.insertRow<CtaBatchRow>(
    'lp_cta_batches',
    {
      batch_key: input.batchKey,
      advertiser_code: adv.code,
      product_code: productCode,
      name: input.name,
      heading: input.heading,
      subheading: input.subheading,
      default_button_text: input.defaultButtonText,
      accent_color: input.accentColor,
      template_key: input.templateKey,
      theme_mode: input.themeMode,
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
        event_date_label: s.event_date_label,
        event_time_label: s.event_time_label,
        event_location: s.event_location,
        subtitle: s.subtitle,
        price_label: null,
        original_price_label: null,
        badge_text: s.badge_text,
        button_text: s.button_text,
        checkout_url: s.checkout_url,
        is_orderonline: s.is_orderonline,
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
        productsData.byCode,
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
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'CTA Section')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'CTA Section tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'CTA Section')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  const body = await readJsonObject(context.request)
  const [adv, productsData] = await Promise.all([
    resolveAndAssertAdvertiserCode(context, actor, readString(body, 'advertiser_code') ?? existing.advertiser_code),
    loadProductsMap(context),
  ])
  const nextProductCode =
    'product_code' in body
      ? resolveAndAssertLpProductCode(productsData.byCode, access, readString(body, 'product_code'))
      : (existing.product_code ?? null)
  const input = parseBatchFields(body, {
    template_key: normalizeCtaTemplateKey(existing.template_key, CTA_DEFAULT_TEMPLATE_KEY),
    theme_mode: normalizeCtaThemeMode(existing.theme_mode, CTA_DEFAULT_THEME_MODE),
  })
  await assertBatchKeyAvailable(context, input.batchKey, existing.id)

  const nowIso = context.now.toISOString()
  const patch = {
    batch_key: input.batchKey,
    advertiser_code: adv.code,
    product_code: nextProductCode,
    name: input.name,
    heading: input.heading,
    subheading: input.subheading,
    default_button_text: input.defaultButtonText,
    accent_color: input.accentColor,
    template_key: input.templateKey,
    theme_mode: input.themeMode,
    updated_by: actor.id,
    updated_at: nowIso,
  }
  await context.db.updateRows('lp_cta_batches', { id: `eq.${id}` }, patch)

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
        event_date_label: s.event_date_label,
        event_time_label: s.event_time_label,
        event_location: s.event_location,
        subtitle: s.subtitle,
        price_label: null,
        original_price_label: null,
        badge_text: s.badge_text,
        button_text: s.button_text,
        checkout_url: s.checkout_url,
        is_orderonline: s.is_orderonline,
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
      productsData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/** PATCH /api/lp/cta-batches/:id/appearance — Ubah Template / Light-Dark / Warna per CTA Section secara instan */
export async function updateCtaBatchAppearance(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'CTA Section')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'CTA Section tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'CTA Section')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  const body = await readJsonObject(context.request)
  const nextTemplate =
    body['template_key'] !== undefined
      ? (() => {
          const val = (readString(body, 'template_key') ?? '').trim().toLowerCase()
          if (val !== 'card-clean' && val !== 'ticket-pass' && val !== 'milestone') {
            throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Template tidak valid.')
          }
          return val as CtaTemplateKey
        })()
      : normalizeCtaTemplateKey(existing.template_key, CTA_DEFAULT_TEMPLATE_KEY)

  const nextTheme =
    body['theme_mode'] !== undefined
      ? (() => {
          const val = (readString(body, 'theme_mode') ?? '').trim().toLowerCase()
          if (val !== 'light' && val !== 'dark') {
            throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Mode tema harus light atau dark.')
          }
          return val as CtaThemeMode
        })()
      : normalizeCtaThemeMode(existing.theme_mode, CTA_DEFAULT_THEME_MODE)

  const nextColor =
    body['accent_color'] !== undefined
      ? normalizeCtaAccentColor(readString(body, 'accent_color'), existing.accent_color)
      : existing.accent_color

  const nowIso = context.now.toISOString()
  const patch = {
    template_key: nextTemplate,
    theme_mode: nextTheme,
    accent_color: nextColor,
    updated_by: actor.id,
    updated_at: nowIso,
  }
  await context.db.updateRows('lp_cta_batches', { id: `eq.${id}` }, patch)

  const sessions = await context.db.selectRows<CtaSessionRow>(
    'lp_cta_sessions',
    { batch_id: `eq.${id}`, order: 'sort_order.asc' },
    SESSION_SELECT,
  )
  const updated: CtaBatchRow = { ...existing, ...patch }
  const synced = await syncCtaBatchToR2(context.env, updated, sessions, nowIso)
  const [advertisersData, productsData, users] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
  ])

  return ok({
    batch: formatBatchSummary(
      updated,
      sessions,
      lpPublicBaseUrl(context.env),
      lpMediaBaseUrl(context.env),
      advertisersData.byCode,
      productsData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/**
 * PATCH /api/lp/cta-batches/:id/sessions/:sessionId/status
 * Quick Toggle 1-Klik ramah HP (Buka / Sold Out / Hide) sekaligus dukung quick-edit `badge_text`.
 */
export async function toggleCtaSessionStatus(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'CTA Section')
  const sessionId = assertUuidParam(context.params['sessionId'], 'sesi CTA')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'CTA Section tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'CTA Section')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  const body = await readJsonObject(context.request)
  const hasStatus = body['status'] !== undefined
  const hasBadge = body['badge_text'] !== undefined
  if (!hasStatus && !hasBadge) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kirim status atau badge_text untuk diperbarui.')
  }

  let nextStatus: CtaSessionStatus | undefined
  if (hasStatus) {
    const rawStatus = (readString(body, 'status') ?? '').trim()
    if (rawStatus !== 'open' && rawStatus !== 'sold_out' && rawStatus !== 'hidden') {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Status sesi harus open, sold_out, atau hidden.')
    }
    nextStatus = rawStatus
  }

  let nextBadge: string | null | undefined
  if (hasBadge) {
    const rawBadge = typeof body['badge_text'] === 'string' ? body['badge_text'].trim() : ''
    nextBadge = rawBadge !== '' ? rawBadge.slice(0, 60) : null
  }

  const sessions = await context.db.selectRows<CtaSessionRow>(
    'lp_cta_sessions',
    { batch_id: `eq.${id}`, order: 'sort_order.asc' },
    SESSION_SELECT,
  )
  const target = sessions.find((s) => s.id === sessionId)
  if (!target) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Jadwal tidak ditemukan pada CTA Section ini.')
  }

  const nowIso = context.now.toISOString()
  const sessionPatch: Record<string, unknown> = { updated_at: nowIso }
  if (nextStatus !== undefined) sessionPatch['status'] = nextStatus
  if (nextBadge !== undefined) sessionPatch['badge_text'] = nextBadge

  await context.db.updateRows('lp_cta_sessions', { id: `eq.${sessionId}` }, sessionPatch)
  await context.db.updateRows('lp_cta_batches', { id: `eq.${id}` }, { updated_by: actor.id, updated_at: nowIso })

  const nextSessions = sessions.map((s) =>
    s.id === sessionId
      ? {
          ...s,
          status: nextStatus ?? s.status,
          badge_text: nextBadge !== undefined ? nextBadge : s.badge_text,
          updated_at: nowIso,
        }
      : s,
  )
  const updatedBatch: CtaBatchRow = { ...existing, updated_by: actor.id, updated_at: nowIso }
  const synced = await syncCtaBatchToR2(context.env, updatedBatch, nextSessions, nowIso)
  const [advertisersData, productsData, users] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
  ])

  return ok({
    batch: formatBatchSummary(
      updatedBatch,
      nextSessions,
      lpPublicBaseUrl(context.env),
      lpMediaBaseUrl(context.env),
      advertisersData.byCode,
      productsData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/** POST /api/lp/cta-batches/:id/archive */
export async function archiveCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'CTA Section')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'CTA Section tidak ditemukan.')
  assertCanEditLpResource(actor, existing.created_by, 'CTA Section')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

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
  const [advertisersData, productsData, users] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
  ])

  return ok({
    batch: formatBatchSummary(
      updated,
      sessions,
      lpPublicBaseUrl(context.env),
      lpMediaBaseUrl(context.env),
      advertisersData.byCode,
      productsData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/** POST /api/lp/cta-batches/:id/restore */
export async function restoreCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'CTA Section')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'CTA Section tidak ditemukan.')
  assertCanEditLpResource(actor, existing.created_by, 'CTA Section')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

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
  const [advertisersData, productsData, users] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
  ])

  return ok({
    batch: formatBatchSummary(
      updated,
      sessions,
      lpPublicBaseUrl(context.env),
      lpMediaBaseUrl(context.env),
      advertisersData.byCode,
      productsData.byCode,
      users,
      true,
    ),
    synced_to_r2: synced,
  })
}

/** DELETE /api/lp/cta-batches/:id */
export async function deleteCtaBatch(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'CTA Section')
  const existing = (await context.db.selectRows<CtaBatchRow>('lp_cta_batches', { id: `eq.${id}` }, BATCH_SELECT))[0]
  if (!existing) throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'CTA Section tidak ditemukan.')
  assertCanEditLpResource(actor, existing.created_by, 'CTA Section')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  await context.db.updateRows('landing_pages', { cta_batch_id: `eq.${id}` }, { cta_batch_id: null })
  await context.db.deleteRows('lp_cta_sessions', { batch_id: `eq.${id}` })
  await context.db.deleteRows('lp_cta_batches', { id: `eq.${id}` })
  if (context.env.LP_MEDIA_BUCKET) {
    await context.env.LP_MEDIA_BUCKET.delete(buildCtaR2Key(existing.batch_key))
  }

  return ok({ deleted: true, id })
}
