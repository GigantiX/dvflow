import {
  EVENT_TYPE_NAME_BY_KIND,
  FOLLOW_UP_LABEL_MAX_LENGTH,
  FOLLOW_UP_SLOTS,
  buildOrderOnlinePaymentConfirmationUrl,
  formatFollowUpBankAccounts,
  formatFollowUpBump,
  formatFollowUpCustomFields,
  formatFollowUpNominal,
  formatFollowUpOrderDateWib,
  formatFollowUpPaymentChannel,
  formatFollowUpPaymentMethod,
  formatFollowUpScheduleSummary,
  formatFollowUpSessionLabel,
  formatFollowUpSlotLabel,
  formatIndonesianDate,
  isFollowUpSlot,
  isOrderIdShaped,
  normalizeBatch,
  normalizeCode,
  parseProductRaw,
  renderFollowUpTemplate,
  resolveProductBankAccounts,
  templateUsesSchedulePlaceholders,
  toWhatsAppNumber,
  validateFollowUpTemplate,
  type EventKind,
  type FollowUpTemplateValues,
  type OrderCheckoutMeta,
  type OrderOnlineBankAccount,
} from '@dvflow/shared'
import { decrypt } from '../integrations/crypto'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { assertOrderAccess, assertProductAccess, allowsOrder, productAccess, requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import { sendGatewayMessage, type WaGatewayProvider } from '../wa-bot/gateway'
import { loadProductConfig, resolveProductAlias } from '../webhooks/handlers'
import { formatDeviceIdentity, resolveFollowUpDeviceForOrder, WA_FU_DEVICE_SELECT, type WaFuDeviceRow } from './device-handlers'
import { getFollowUpMasterEnabled } from './master-toggle'

/**
 * Follow Up WhatsApp (F1-F6 — Manual & Kirim 1-Klik via Fonnte Gateway).
 *
 * Template memakai skema 2 lapis:
 *   1. Khusus Advertiser (`Produk × Jenis Acara × Advertiser`);
 *   2. Fallback Default Produk (`Produk × Jenis Acara`, `advertiser_id IS NULL`).
 * Data jadwal (`tanggal`, `jam`, `lokasi`, `jadwal`) diisi otomatis dari `event_calendar`,
 * sedangkan `batch`, `sesi` (`Sesi - 1` / `Sesi - 2`), & `kota` mengikuti jadwal efektif order (A58).
 */
export type FollowUpOrderRow = {
  order_id: string
  raw_order_id?: string | null
  connection_id?: string | null
  source: string | null
  name: string | null
  phone: string | null
  email?: string | null
  product_code: string | null
  product_name: string | null
  product_raw: string | null
  advertiser_code: string | null
  advertiser_name: string | null
  event_type: string | null
  batch: string | null
  session: string | null
  city: string | null
  effective_batch?: string | null
  effective_session?: string | null
  effective_city?: string | null
  gross_amount?: number | string | null
  app_status?: string | null
  quantity: number
  payment_method?: string | null
  payment_identifier?: string | null
  payment_link_url?: string | null
  source_created_at?: string | null
  created_at?: string | null
  checkout_meta?: OrderCheckoutMeta | null
}

type ConnectionProfileRow = {
  id: string
  slug?: string | null
  oo_username?: string | null
  oo_bank_accounts?: OrderOnlineBankAccount[] | null
}

type TemplateRow = {
  slot: number
  label?: string | null
  body: string
  advertiser_id?: string | null
  updated_at: string
  updated_by: string | null
}

type MarkRow = {
  slot: number
  used_at: string
  used_by_name: string | null
}

type ProductFullRow = {
  id: string
  code: string
  name: string
  active: boolean
  bank_accounts?: OrderOnlineBankAccount[] | null
}

type EventTypeFullRow = {
  id: string
  code: string
  name: string
  kind: EventKind
  active: boolean
}

type AdvertiserFullRow = {
  id: string
  code: string
  name: string
  active: boolean
}

type SessionFullRow = {
  name: string
  code: string
  active: boolean
}

type TemplateCacheRow = TemplateRow & {
  product_id: string
  event_type_id: string
}

export type FollowUpRuntimeCache = {
  config: {
    products: ProductFullRow[]
    advertisers: AdvertiserFullRow[]
    eventTypes: EventTypeFullRow[]
    sessions: SessionFullRow[]
  }
  aliasesByRaw: Map<string, string>
  productsByCode: Map<string, ProductFullRow>
  eventTypesByCode: Map<string, EventTypeFullRow>
  advertisersList: AdvertiserFullRow[]
  connectionsById: Map<string, ConnectionProfileRow>
  eventsByProduct: Map<string, EventCalendarLookupRow[]>
  templatesByProdEvent: Map<string, TemplateRow[]>
  activeDevices: WaFuDeviceRow[]
}

/**
 * Preload seluruh konfigurasi, template, jadwal, & device aktif dalam 1 batch query
 * agar eksekusi antrean paralel (10-15 nomor WA) hemat subrequest dan tidak N+1.
 */
export async function loadFollowUpRuntimeCache(db: RouteContext['db']): Promise<FollowUpRuntimeCache> {
  const [products, advertisers, eventTypes, sessions, aliases, connections, events, templates, activeDevices] =
    await Promise.all([
      db.selectRows<ProductFullRow>('products', {}, 'id,code,name,active,bank_accounts'),
      db.selectRows<AdvertiserFullRow>('advertisers', {}, 'id,code,name,active'),
      db.selectRows<EventTypeFullRow>('event_types', {}, 'id,code,name,kind,active'),
      db.selectRows<SessionFullRow>('sessions_config', {}, 'name,code,active'),
      db.selectRows<{ alias_name_normalized: string; canonical_target: string }>(
        'product_aliases',
        {},
        'alias_name_normalized,canonical_target',
      ),
      db.selectRows<ConnectionProfileRow>('orderonline_connections', {}, 'id,slug,oo_username,oo_bank_accounts'),
      db.selectRows<EventCalendarLookupRow>(
        'event_calendar',
        { order: 'event_date.desc,start_time.asc', limit: '500' },
        'id,product_code,category,event_date,start_time,time_zone,location,city,batch,session_code,event_type_code',
      ),
      db.selectRows<TemplateCacheRow>(
        'follow_up_templates',
        { order: 'slot.asc' },
        'product_id,event_type_id,slot,label,body,advertiser_id,updated_at,updated_by',
      ),
      db.selectRows<WaFuDeviceRow>('wa_fu_devices', { is_active: 'eq.true' }, WA_FU_DEVICE_SELECT),
    ])

  const aliasesByRaw = new Map<string, string>()
  for (const a of aliases) {
    if (a.alias_name_normalized && a.canonical_target) {
      aliasesByRaw.set(a.alias_name_normalized.trim().toLowerCase(), a.canonical_target)
    }
  }
  const productsByCode = new Map<string, ProductFullRow>()
  for (const p of products) productsByCode.set(normalizeCode(p.code), p)

  const eventTypesByCode = new Map<string, EventTypeFullRow>()
  for (const e of eventTypes) eventTypesByCode.set(normalizeCode(e.code), e)

  const connectionsById = new Map<string, ConnectionProfileRow>()
  for (const c of connections) connectionsById.set(c.id, c)

  const eventsByProduct = new Map<string, EventCalendarLookupRow[]>()
  for (const ev of events) {
    const code = normalizeCode(ev.product_code)
    const bucket = eventsByProduct.get(code)
    if (bucket) bucket.push(ev)
    else eventsByProduct.set(code, [ev])
  }

  const templatesByProdEvent = new Map<string, TemplateRow[]>()
  for (const tpl of templates) {
    const key = `${tpl.product_id}|${tpl.event_type_id}`
    const bucket = templatesByProdEvent.get(key)
    if (bucket) bucket.push(tpl)
    else templatesByProdEvent.set(key, [tpl])
  }

  return {
    config: { products, advertisers, eventTypes, sessions },
    aliasesByRaw,
    productsByCode,
    eventTypesByCode,
    advertisersList: advertisers,
    connectionsById,
    eventsByProduct,
    templatesByProdEvent,
    activeDevices,
  }
}

type DispatchRow = {
  id: string
  order_id: string
  slot: number
  device_id: string | null
  provider?: WaGatewayProvider
  phone: string
  status: 'sent' | 'failed'
  fonnte_message_id: string | null
  error: string | null
  sent_by_name: string | null
  created_at: string
}

type EventCalendarLookupRow = {
  id: string
  product_code: string
  category?: string | null
  event_date: string
  start_time: string
  time_zone?: string | null
  location: string
  city: string | null
  batch?: string | null
  session_code?: string | null
  /** Kolom shared-DB `dvflow` (ada di produksi); dipakai bila terisi. */
  event_type_code?: string | null
}

type ResolvedSchedule = {
  found: boolean
  event_date: string | null
  date_label: string
  time_label: string
  location: string
  city: string
  schedule_summary: string
}

export const FOLLOW_UP_ORDER_SELECT =
  'order_id,raw_order_id,connection_id,source,name,phone,email,product_code,product_name,product_raw,advertiser_code,advertiser_name,event_type,batch,session,city,effective_batch,effective_session,effective_city,gross_amount,app_status,quantity,payment_method,payment_identifier,payment_link_url,source_created_at,created_at,checkout_meta'
const ORDER_SELECT = FOLLOW_UP_ORDER_SELECT

function effectiveBatchOf(order: FollowUpOrderRow): string | null {
  return order.effective_batch ?? order.batch ?? null
}
function effectiveSessionOf(order: FollowUpOrderRow): string | null {
  return order.effective_session ?? order.session ?? null
}
function effectiveCityOf(order: FollowUpOrderRow): string | null {
  return order.effective_city ?? order.city ?? null
}

function sameLoose(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? '').trim().toLowerCase()
  const y = (b ?? '').trim().toLowerCase()
  return x !== '' && x === y
}

function sameBatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeBatch(a ?? '')
  const y = normalizeBatch(b ?? '')
  return x !== '' && x === y
}

function categoryMatchesKind(category: string | null | undefined, kind: EventKind | null | undefined): boolean | null {
  if (!category || !kind || kind === 'hybrid') return null
  const c = category.trim().toLowerCase()
  if (kind === 'seminar') return c === 'seminar' || c === 'workshop'
  if (kind === 'webinar') return c === 'webinar'
  return null
}

function eventKindFromOrderEventType(eventType: string | null | undefined): EventKind | null {
  if (!eventType) return null
  const norm = eventType.trim().toLowerCase()
  if (norm === 'webinar online' || norm === 'webinar') return 'webinar'
  if (norm === 'seminar offline' || norm === 'seminar' || norm === 'workshop') return 'seminar'
  if (norm === 'hybrid') return 'hybrid'
  return null
}

async function resolveOrderSchedule(
  context: RouteContext,
  target: {
    productCode: string | null
    batch: string | null
    sessionCode: string | null
    eventKind: EventKind | null
    eventTypeCode: string | null
    city: string | null
  },
  cache?: FollowUpRuntimeCache,
): Promise<ResolvedSchedule> {
  if (!target.productCode) {
    return { found: false, event_date: null, date_label: '', time_label: '', location: '', city: '', schedule_summary: '' }
  }
  const sameProd = cache
    ? (cache.eventsByProduct.get(normalizeCode(target.productCode)) ?? [])
    : (
        await context.db.selectRows<EventCalendarLookupRow>(
          'event_calendar',
          { order: 'event_date.desc,start_time.asc', limit: '500' },
          'id,product_code,category,event_date,start_time,time_zone,location,city,batch,session_code,event_type_code',
        )
      ).filter((r) => normalizeCode(r.product_code) === normalizeCode(target.productCode!))
  if (sameProd.length === 0) {
    return { found: false, event_date: null, date_label: '', time_label: '', location: '', city: '', schedule_summary: '' }
  }

  let best: EventCalendarLookupRow | null = null
  let bestScore = -1
  for (const row of sameProd) {
    let score = 0
    if (target.batch && row.batch) {
      if (!sameBatch(row.batch, target.batch)) continue
      score += 8
    } else if (target.batch && !row.batch) {
      // Event lama tanpa kolom batch tetap bisa cocok bila kota & jenis cocok, skor lebih rendah.
      score += 0
    }
    if (target.sessionCode && row.session_code) {
      if (normalizeCode(row.session_code) !== normalizeCode(target.sessionCode)) continue
      score += 6
    }
    if (target.city && row.city) {
      if (!sameLoose(row.city, target.city)) continue
      score += 4
    }
    const catMatch = categoryMatchesKind(row.category, target.eventKind)
    if (catMatch === false) continue
    if (target.eventTypeCode && row.event_type_code) {
      if (normalizeCode(row.event_type_code) !== normalizeCode(target.eventTypeCode)) continue
      score += 2
    } else if (catMatch === true) {
      score += 2
    }
    if (score > 0 && score > bestScore) {
      best = row
      bestScore = score
    }
  }

  if (!best) {
    return { found: false, event_date: null, date_label: '', time_label: '', location: '', city: '', schedule_summary: '' }
  }

  const dateLabel = formatIndonesianDate(best.event_date)
  const tz = best.time_zone === 'WITA' || best.time_zone === 'WIT' ? best.time_zone : 'WIB'
  const timeLabel = best.start_time ? `${best.start_time.slice(0, 5)} ${tz}` : ''
  const location = (best.location ?? '').trim()
  const city = (best.city ?? '').trim()
  return {
    found: true,
    event_date: best.event_date,
    date_label: dateLabel,
    time_label: timeLabel,
    location,
    city,
    schedule_summary: formatFollowUpScheduleSummary({ dateLabel, timeLabel, location }),
  }
}

function mergeTemplatesForAdvertiser(
  allRows: TemplateRow[],
  advertiserId: string | null,
): Array<{ slot: number; label: string | null; body: string; source: 'advertiser' | 'default'; updated_at: string; updated_by: string | null }> {
  const bySlot = new Map<
    number,
    { slot: number; label: string | null; body: string; source: 'advertiser' | 'default'; updated_at: string; updated_by: string | null }
  >()
  for (const row of allRows) {
    if (row.advertiser_id == null) {
      bySlot.set(row.slot, {
        slot: row.slot,
        label: row.label ?? null,
        body: row.body,
        source: 'default',
        updated_at: row.updated_at,
        updated_by: row.updated_by,
      })
    }
  }
  if (advertiserId) {
    for (const row of allRows) {
      if (row.advertiser_id === advertiserId) {
        bySlot.set(row.slot, {
          slot: row.slot,
          label: row.label ?? null,
          body: row.body,
          source: 'advertiser',
          updated_at: row.updated_at,
          updated_by: row.updated_by,
        })
      }
    }
  }
  return [...bySlot.values()].sort((a, b) => a.slot - b.slot)
}

async function resolveOrderMeta(context: RouteContext, order: FollowUpOrderRow, cache?: FollowUpRuntimeCache) {
  const isOts = order.source === 'ots' || /^OTS-\d+$/.test(order.order_id)
  const config = cache ? cache.config : await loadProductConfig(context.db)
  const aliasTarget = cache
    ? (order.product_raw ? cache.aliasesByRaw.get(order.product_raw.trim().toLowerCase()) ?? null : null)
    : await resolveProductAlias(context.db, order.product_raw)
  const parsed = parseProductRaw(aliasTarget ?? order.product_raw, config)

  let productCode = order.product_code
  let eventTypeCode: string | null = null
  if (parsed.product_parse_status === 'valid') {
    productCode = parsed.product_code
    eventTypeCode = parsed.event_type_code
  }
  if (eventTypeCode === null && order.event_type !== null) {
    const matches = config.eventTypes.filter(
      (eventType) => EVENT_TYPE_NAME_BY_KIND[eventType.kind as EventKind] === order.event_type,
    )
    if (matches.length === 1) eventTypeCode = matches[0]?.code ?? null
  }

  const eventType = eventTypeCode === null
    ? null
    : config.eventTypes.find((row) => normalizeCode(row.code) === normalizeCode(eventTypeCode)) ?? null

  const [productRows, eventTypeRows, advRows, connRows] = cache
    ? [
        (() => {
          const hit = productCode ? cache.productsByCode.get(normalizeCode(productCode)) : undefined
          return hit ? [hit] : []
        })(),
        (() => {
          const hit = eventType ? cache.eventTypesByCode.get(normalizeCode(eventType.code)) : undefined
          return hit ? [{ id: hit.id }] : []
        })(),
        order.advertiser_code ? cache.advertisersList : [],
        (() => {
          const hit = order.connection_id ? cache.connectionsById.get(order.connection_id) : undefined
          return hit ? [hit] : []
        })(),
      ]
    : await Promise.all([
        productCode
          ? context.db.selectRows<{ id: string; code: string; name: string; bank_accounts?: OrderOnlineBankAccount[] | null }>(
              'products',
              { code: `eq.${productCode}` },
              'id,code,name,bank_accounts',
            )
          : Promise.resolve([]),
        eventType
          ? context.db.selectRows<{ id: string }>('event_types', { code: `eq.${normalizeCode(eventType.code)}` }, 'id')
          : Promise.resolve([]),
        order.advertiser_code
          ? context.db.selectRows<{ id: string; code: string; name: string }>('advertisers', {}, 'id,code,name')
          : Promise.resolve([]),
        order.connection_id
          ? context.db.selectRows<ConnectionProfileRow>(
              'orderonline_connections',
              { id: `eq.${order.connection_id}` },
              'id,slug,oo_username,oo_bank_accounts',
            )
          : Promise.resolve([]),
      ])

  const product = productRows[0] ?? null
  const eventTypeId = eventTypeRows[0]?.id ?? null
  const adv = order.advertiser_code
    ? advRows.find((a) => normalizeCode(a.code) === normalizeCode(order.advertiser_code!)) ?? null
    : null
  const conn = connRows[0] ?? null

  const effBatch = effectiveBatchOf(order)
  const effSessionRaw = effectiveSessionOf(order)
  const effCity = effectiveCityOf(order)

  const resolvedEventKind: EventKind | null =
    (eventType?.kind as EventKind | undefined) ?? eventKindFromOrderEventType(order.event_type)

  const schedule = await resolveOrderSchedule(
    context,
    {
      productCode: product?.code ?? productCode,
      batch: effBatch,
      sessionCode: effSessionRaw,
      eventKind: resolvedEventKind,
      eventTypeCode: eventType?.code ?? null,
      city: effCity,
    },
    cache,
  )

  return {
    isOts,
    product,
    productCode: product?.code ?? productCode,
    eventType,
    eventTypeId,
    advertiserId: adv?.id ?? null,
    advertiserName: adv?.name ?? order.advertiser_name,
    effBatch,
    effSessionRaw,
    effSessionLabel: formatFollowUpSessionLabel(effSessionRaw),
    effCity,
    nominal: formatFollowUpNominal(order.gross_amount),
    schedule,
    connection: conn,
  }
}

function resolveRawOrderId(order: FollowUpOrderRow, connSlug?: string | null): string {
  const explicit = (order.raw_order_id ?? '').trim()
  if (explicit !== '') return explicit
  if (connSlug) {
    const prefix = `${connSlug}-`
    if (order.order_id.startsWith(prefix)) return order.order_id.slice(prefix.length)
  }
  return order.order_id
}

function buildFollowUpTemplateValues(
  order: FollowUpOrderRow,
  meta: Awaited<ReturnType<typeof resolveOrderMeta>>,
  appBase: string,
): FollowUpTemplateValues {
  const checkout: OrderCheckoutMeta =
    order.checkout_meta && typeof order.checkout_meta === 'object' ? order.checkout_meta : {}
  const rawOrderId = resolveRawOrderId(order, meta.connection?.slug)
  const channelRaw =
    (order.payment_identifier ?? '').trim() ||
    (Array.isArray(checkout.payment_channels) && checkout.payment_channels.length === 1
      ? (checkout.payment_channels[0] ?? '')
      : '')
  const uniqueCodeStr =
    typeof checkout.unique_code === 'number' && Number.isFinite(checkout.unique_code) && checkout.unique_code > 0
      ? String(Math.round(checkout.unique_code))
      : ''

  return {
    // Grup 1: Peserta & Order
    nama: order.name ?? '',
    email: order.email ?? '',
    order_id: order.order_id,
    order_id_asli: rawOrderId,
    tanggal_order: formatFollowUpOrderDateWib(order.source_created_at ?? order.created_at),
    qty: String(order.quantity ?? 1),
    produk: meta.product?.name ?? order.product_name ?? '',
    harga_produk: formatFollowUpNominal(checkout.product_price),
    pengiklan: meta.advertiserName ?? '',
    jenis: meta.eventType?.name ?? order.event_type ?? '',
    bump: formatFollowUpBump(checkout.bump_name, checkout.bump_price),
    bump_nama: (checkout.bump_name ?? '').trim(),
    bump_harga: formatFollowUpNominal(checkout.bump_price),
    variasi: (checkout.variation ?? '').trim(),
    catatan: (checkout.notes ?? '').trim(),
    alamat: (checkout.customer_address ?? '').trim(),
    provinsi: (checkout.customer_province ?? '').trim(),
    kota_peserta: (checkout.customer_city ?? '').trim(),
    kecamatan: (checkout.customer_district ?? '').trim(),
    kode_pos: (checkout.customer_zip ?? '').trim(),
    custom_field: formatFollowUpCustomFields(checkout.customer_fields),
    // Grup 2: Acara & Jadwal
    batch: meta.effBatch ?? '',
    sesi: meta.effSessionLabel,
    kota: meta.effCity || meta.schedule.city || '',
    tanggal: meta.schedule.date_label,
    jam: meta.schedule.time_label,
    venue: meta.schedule.location,
    jadwal: meta.schedule.schedule_summary,
    'e-ticket': meta.isOts ? '' : `${appBase}/access/${encodeURIComponent(order.order_id)}`,
    // Grup 3: Pembayaran & Link
    nominal: meta.nominal,
    kode_unik: uniqueCodeStr,
    kupon: (checkout.coupon_code ?? '').trim(),
    diskon_kupon: formatFollowUpNominal(checkout.coupon_discount),
    metode_bayar: formatFollowUpPaymentMethod(order.payment_method),
    channel_bayar: formatFollowUpPaymentChannel(channelRaw),
    e_payment_link: (order.payment_link_url ?? '').trim(),
    payment_link: buildOrderOnlinePaymentConfirmationUrl(meta.connection?.oo_username, rawOrderId),
    bank_accounts: formatFollowUpBankAccounts(
      resolveProductBankAccounts(meta.product?.bank_accounts, meta.connection?.oo_bank_accounts),
    ),
  }
}

/** Template (6 slot, Advertiser override -> Default Produk) + jadwal Kalender Event + status Fonnte untuk 1 order. */
export async function getFollowUpContext(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const order = await loadOrder(context, readOrderId(context))
  assertOrderAccess(access, order)

  const meta = await resolveOrderMeta(context, order)

  const [rawTemplates, marks, dispatches, fonnteDevice] = await Promise.all([
    meta.product !== null && meta.eventTypeId !== null
      ? context.db.selectRows<TemplateRow>(
          'follow_up_templates',
          { product_id: `eq.${meta.product.id}`, event_type_id: `eq.${meta.eventTypeId}`, order: 'slot.asc' },
          'slot,label,body,advertiser_id,updated_at,updated_by',
        )
      : Promise.resolve([]),
    context.db.selectRows<MarkRow>(
      'order_follow_up_marks',
      { order_id: `eq.${order.order_id}`, order: 'slot.asc' },
      'slot,used_at,used_by_name',
    ),
    context.db.selectRows<DispatchRow>(
      'follow_up_dispatches',
      { order_id: `eq.${order.order_id}`, order: 'created_at.desc', limit: '30' },
      'id,order_id,slot,device_id,provider,phone,status,fonnte_message_id,error,sent_by_name,created_at',
    ),
    resolveFollowUpDeviceForOrder(context, meta.productCode, order.advertiser_code),
  ])

  const templates = mergeTemplatesForAdvertiser(rawTemplates, meta.advertiserId)

  const latest = templates.reduce<(typeof templates)[number] | null>(
    (current, row) => (current === null || row.updated_at > current.updated_at ? row : current),
    null,
  )
  const updatedBy = latest?.updated_by === null || latest?.updated_by === undefined
    ? null
    : (await context.db.selectRows<{ display_name: string }>(
        'users',
        { id: `eq.${latest.updated_by}` },
        'display_name',
      ))[0]?.display_name ?? null

  const appBase = context.url.origin.replace(/\/+$/, '')
  const templateValues = buildFollowUpTemplateValues(order, meta, appBase)

  return ok({
    order: {
      order_id: order.order_id,
      raw_order_id: templateValues.order_id_asli || null,
      name: order.name,
      email: order.email ?? null,
      phone: order.phone,
      phone_wa: toWhatsAppNumber(order.phone),
      product_code: meta.productCode ?? order.product_code,
      product_name: meta.product?.name ?? order.product_name,
      advertiser_code: order.advertiser_code,
      advertiser_name: meta.advertiserName,
      event_type: order.event_type,
      batch: meta.effBatch,
      session: meta.effSessionLabel || null,
      session_raw: meta.effSessionRaw,
      city: meta.effCity,
      nominal: meta.nominal || null,
      event_date: meta.schedule.event_date,
      date_label: meta.schedule.date_label || null,
      time_label: meta.schedule.time_label || null,
      location: meta.schedule.location || null,
      schedule_summary: meta.schedule.schedule_summary || null,
      schedule_found: meta.schedule.found,
      is_ots: meta.isOts,
    },
    template_values: templateValues,
    event_type: meta.eventType === null ? null : { code: meta.eventType.code, name: meta.eventType.name },
    templates: templates.map((row) => ({
      slot: row.slot,
      label: row.label,
      body: row.body,
      source: row.source,
    })),
    marks: marks.map((row) => ({ slot: row.slot, used_at: row.used_at, used_by_name: row.used_by_name })),
    dispatches: dispatches.map((d) => ({
      id: d.id,
      slot: d.slot,
      provider: d.provider === 'woowa' ? 'woowa' : 'fonnte',
      status: d.status,
      fonnte_message_id: d.fonnte_message_id,
      error: d.error,
      sent_by_name: d.sent_by_name,
      created_at: d.created_at,
    })),
    fonnte_device: fonnteDevice
      ? {
          id: fonnteDevice.id,
          provider: fonnteDevice.provider === 'woowa' ? 'woowa' : 'fonnte',
          label: fonnteDevice.label,
          scope_type: fonnteDevice.scope_type,
          device_number: fonnteDevice.device_number,
          device_status: fonnteDevice.device_status,
        }
      : null,
    template_updated: latest === null ? null : { at: latest.updated_at, by: updatedBy },
  })
}

/** Tandai satu bubble (F1-F6) sudah dipakai untuk order ini (jalur WA manual). */
export async function markFollowUp(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const orderId = readOrderId(context)
  const order = await loadOrder(context, orderId)
  assertOrderAccess(access, order)

  const body = await readJsonObject(context.request)
  const slot = body['slot']
  if (!isFollowUpSlot(slot)) throw new ApiFailure('INVALID_ARGUMENT', 'slot=invalid')

  const result = await context.db.rpc<Record<string, unknown>>('mark_order_follow_up', {
    p_actor: actor.id,
    p_order_id: orderId,
    p_slot: slot,
  })
  return ok(result)
}

/** Helper bersama untuk merender pesan Follow-Up satu order (dipakai kirim langsung & queue worker). */
export async function buildRenderedFollowUpForOrder(
  context: RouteContext,
  order: FollowUpOrderRow,
  slot: number,
  customMessage?: string | null,
  cache?: FollowUpRuntimeCache,
): Promise<
  | {
      ok: true
      message: string
      phoneWa: string
      productCode: string | null
      advertiserCode: string | null
      orderStatus: string | null
    }
  | { ok: false; error: string }
> {
  const phoneWa = toWhatsAppNumber(order.phone)
  if (!phoneWa) {
    return { ok: false, error: 'Nomor WhatsApp peserta tidak valid.' }
  }
  const meta = await resolveOrderMeta(context, order, cache)
  const custom = (customMessage ?? '').trim()
  const appBase = context.url.origin.replace(/\/+$/, '')
  const templateValues = buildFollowUpTemplateValues(order, meta, appBase)

  if (custom !== '') {
    const renderedCustom = slot === 0 ? renderFollowUpTemplate(custom, templateValues).trim() : custom
    if (renderedCustom === '') {
      return { ok: false, error: 'Hasil render pesan broadcast kosong.' }
    }
    return {
      ok: true,
      message: renderedCustom.slice(0, 4000),
      phoneWa,
      productCode: meta.productCode,
      advertiserCode: order.advertiser_code,
      orderStatus: order.app_status ?? null,
    }
  }
  if (!meta.product || !meta.eventTypeId) {
    return { ok: false, error: 'Produk atau jenis acara order belum terpetakan untuk template Follow-Up.' }
  }
  const rawTemplates = cache
    ? (cache.templatesByProdEvent.get(`${meta.product.id}|${meta.eventTypeId}`) ?? [])
    : await context.db.selectRows<TemplateRow>(
        'follow_up_templates',
        { product_id: `eq.${meta.product.id}`, event_type_id: `eq.${meta.eventTypeId}`, order: 'slot.asc' },
        'slot,label,body,advertiser_id,updated_at,updated_by',
      )
  const resolved = mergeTemplatesForAdvertiser(rawTemplates, meta.advertiserId).find((t) => t.slot === slot)
  if (!resolved) {
    return { ok: false, error: `Template ${formatFollowUpSlotLabel(slot)} belum diisi untuk produk ${meta.product.code}.` }
  }
  if (templateUsesSchedulePlaceholders(resolved.body) && !meta.schedule.found) {
    return {
      ok: false,
      error: `Jadwal ${meta.product.code} Batch ${meta.effBatch ?? '-'} ${meta.effSessionLabel || ''} belum ada di Kalender Event.`.trim(),
    }
  }
  const message = renderFollowUpTemplate(resolved.body, templateValues).trim()
  if (message === '') {
    return { ok: false, error: `Hasil render pesan ${formatFollowUpSlotLabel(slot)} kosong.` }
  }
  return {
    ok: true,
    message: message.slice(0, 4000),
    phoneWa,
    productCode: meta.productCode,
    advertiserCode: order.advertiser_code,
    orderStatus: order.app_status ?? null,
  }
}

/**
 * POST /api/orders/:orderId/follow-up/send — Trigger kirim Follow-Up 1-Klik langsung via Fonnte dari Apps.
 */
export async function sendFollowUpViaFonnte(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const orderId = readOrderId(context)
  const order = await loadOrder(context, orderId)
  assertOrderAccess(access, order)

  const phoneWa = toWhatsAppNumber(order.phone)
  if (!phoneWa) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Nomor WhatsApp peserta tidak valid untuk dikirim.')
  }

  const body = await readJsonObject(context.request)
  const slot = body['slot']
  if (!isFollowUpSlot(slot)) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Slot Follow-Up harus 1 sampai 6.')
  }

  const meta = await resolveOrderMeta(context, order)
  const device = await resolveFollowUpDeviceForOrder(context, meta.productCode, order.advertiser_code)
  if (!device) {
    throw new ApiFailure(
      'INVALID_ARGUMENT',
      undefined,
      'Belum ada nomor WA aktif di WA Gateway. Hubungkan nomor WA terlebih dahulu di menu WA Gateway -> Nomor WA.',
    )
  }

  let message = (readString(body, 'message') ?? '').trim()
  if (message === '') {
    if (!meta.product || !meta.eventTypeId) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Template tidak ditemukan untuk order ini.')
    }
    const rawTemplates = await context.db.selectRows<TemplateRow>(
      'follow_up_templates',
      { product_id: `eq.${meta.product.id}`, event_type_id: `eq.${meta.eventTypeId}`, order: 'slot.asc' },
      'slot,label,body,advertiser_id,updated_at,updated_by',
    )
    const resolved = mergeTemplatesForAdvertiser(rawTemplates, meta.advertiserId).find((t) => t.slot === slot)
    if (!resolved) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, `Template ${formatFollowUpSlotLabel(slot)} belum diisi.`)
    }
    const appBase = context.url.origin.replace(/\/+$/, '')
    const values = buildFollowUpTemplateValues(order, meta, appBase)
    message = renderFollowUpTemplate(resolved.body, values).trim()
  }

  if (message === '' || message.length > 4000) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Isi pesan Follow-Up tidak boleh kosong (maks 4000 karakter).')
  }

  let token: string
  try {
    token = await decrypt(device.fonnte_token_encrypted, context.env.INTEGRATION_ENCRYPTION_KEY)
  } catch {
    throw new ApiFailure(
      'INVALID_ARGUMENT',
      undefined,
      `Token nomor "${formatDeviceIdentity(device)}" tidak dapat dibaca (kunci enkripsi server berbeda). Simpan ulang token di menu WA Gateway.`,
    )
  }
  const provider: WaGatewayProvider = device.provider === 'woowa' ? 'woowa' : 'fonnte'
  const sendRes = await sendGatewayMessage(context.env, provider, token, phoneWa, message, {
    customBaseUrl: device.provider_base_url,
    typing: true,
    duration: 2,
  })
  const formattedError = sendRes.sent
    ? null
    : `${sendRes.error} [Nomor: ${formatDeviceIdentity(device)}]`

  const dispatch = await context.db.insertRow<DispatchRow>(
    'follow_up_dispatches',
    {
      order_id: orderId,
      slot,
      device_id: device.id,
      provider,
      phone: phoneWa,
      message,
      status: sendRes.sent ? 'sent' : 'failed',
      fonnte_message_id: sendRes.sent ? sendRes.messageId : null,
      error: formattedError,
      sent_by: actor.id,
      sent_by_name: actor.display_name,
    },
    'id,order_id,slot,device_id,provider,phone,status,fonnte_message_id,error,sent_by_name,created_at',
  )

  let mark: Record<string, unknown> | null = null
  if (sendRes.sent) {
    mark = await context.db.rpc<Record<string, unknown>>('mark_order_follow_up', {
      p_actor: actor.id,
      p_order_id: orderId,
      p_slot: slot,
    })
  }

  return ok({
    sent: sendRes.sent,
    error: formattedError,
    dispatch,
    mark,
    device: {
      id: device.id,
      provider,
      label: device.label,
      device_number: device.device_number,
    },
  })
}

/**
 * Ringkasan untuk daftar Order di HP: slot F1-F6 yang punya template + slot yang sudah dipakai.
 */
export async function getFollowUpSummaries(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)

  const idsParam = (context.url.searchParams.get('ids') ?? '').trim()
  const ids = [...new Set(idsParam.split(',').map((value) => value.trim()).filter(Boolean))]
  if (ids.length === 0) return ok({ orders: [] })
  if (ids.length > 50) throw new ApiFailure('INVALID_ARGUMENT', 'ids>50')
  if (ids.some((id) => !isOrderIdShaped(id))) throw new ApiFailure('INVALID_ARGUMENT', 'ids=invalid')

  const orders = await context.db.selectRows<FollowUpOrderRow>(
    'orders',
    { order_id: `in.(${quoteIn(ids)})` },
    ORDER_SELECT,
  )
  const allowed = orders.filter((order) => allowsOrder(access, order))
  if (allowed.length === 0) return ok({ orders: [] })

  const config = await loadProductConfig(context.db)
  const aliasKeys = [...new Set(
    allowed
      .map((order) => (order.product_raw ?? '').trim().toLowerCase())
      .filter((value) => value !== ''),
  )]
  const aliases = aliasKeys.length === 0 ? [] : await context.db.selectRows<{ alias_name_normalized: string; canonical_target: string }>(
    'product_aliases',
    { alias_name_normalized: `in.(${quoteIn(aliasKeys)})` },
    'alias_name_normalized,canonical_target',
  )
  const aliasByRaw = new Map(aliases.map((row) => [row.alias_name_normalized, row.canonical_target]))

  const [productRows, eventTypeRows, advRows] = await Promise.all([
    context.db.selectRows<{ id: string; code: string }>('products', {}, 'id,code'),
    context.db.selectRows<{ id: string; code: string }>('event_types', {}, 'id,code'),
    context.db.selectRows<{ id: string; code: string }>('advertisers', {}, 'id,code'),
  ])
  const productIdByCode = new Map(productRows.map((row) => [normalizeCode(row.code), row.id]))
  const eventTypeIdByCode = new Map(eventTypeRows.map((row) => [normalizeCode(row.code), row.id]))
  const advIdByCode = new Map(advRows.map((row) => [normalizeCode(row.code), row.id]))

  const targets = new Map<string, { productId: string | null; eventTypeId: string | null; advId: string | null }>()
  for (const order of allowed) {
    const aliasTarget = aliasByRaw.get((order.product_raw ?? '').trim().toLowerCase()) ?? null
    const parsed = parseProductRaw(aliasTarget ?? order.product_raw, config)
    let productCode = order.product_code
    let eventTypeCode: string | null = null
    if (parsed.product_parse_status === 'valid') {
      productCode = parsed.product_code
      eventTypeCode = parsed.event_type_code
    } else if (order.event_type !== null) {
      const matches = config.eventTypes.filter(
        (eventType) => EVENT_TYPE_NAME_BY_KIND[eventType.kind as EventKind] === order.event_type,
      )
      if (matches.length === 1) eventTypeCode = matches[0]?.code ?? null
    }
    targets.set(order.order_id, {
      productId: productCode === null ? null : productIdByCode.get(normalizeCode(productCode)) ?? null,
      eventTypeId: eventTypeCode === null ? null : eventTypeIdByCode.get(normalizeCode(eventTypeCode)) ?? null,
      advId: order.advertiser_code ? advIdByCode.get(normalizeCode(order.advertiser_code)) ?? null : null,
    })
  }

  const productIds = [...new Set(
    [...targets.values()]
      .map((target) => target.productId)
      .filter((value): value is string => value !== null),
  )]
  const templateRows = productIds.length === 0 ? [] : await context.db.selectRows<{
    product_id: string
    event_type_id: string
    advertiser_id?: string | null
    slot: number
  }>(
    'follow_up_templates',
    { product_id: `in.(${quoteIn(productIds)})` },
    'product_id,event_type_id,advertiser_id,slot',
  )
  const defaultTemplateSlots = new Set<string>()
  const advTemplateSlots = new Set<string>()
  for (const row of templateRows) {
    if (row.advertiser_id == null) {
      defaultTemplateSlots.add(`${row.product_id}:${row.event_type_id}:${row.slot}`)
    } else {
      advTemplateSlots.add(`${row.product_id}:${row.event_type_id}:${row.advertiser_id}:${row.slot}`)
    }
  }

  const markRows = await context.db.selectRows<{ order_id: string; slot: number }>(
    'order_follow_up_marks',
    { order_id: `in.(${quoteIn(allowed.map((order) => order.order_id))})` },
    'order_id,slot',
  )
  const usedByOrder = new Map<string, number[]>()
  for (const row of markRows) {
    const current = usedByOrder.get(row.order_id) ?? []
    current.push(row.slot)
    usedByOrder.set(row.order_id, current)
  }

  return ok({
    orders: allowed.map((order) => {
      const target = targets.get(order.order_id)
      const slots: number[] = []
      if (target?.productId !== null && target?.productId !== undefined && target.eventTypeId !== null) {
        for (const slot of FOLLOW_UP_SLOTS) {
          const hasDefault = defaultTemplateSlots.has(`${target.productId}:${target.eventTypeId}:${slot}`)
          const hasAdv =
            target.advId !== null &&
            advTemplateSlots.has(`${target.productId}:${target.eventTypeId}:${target.advId}:${slot}`)
          if (hasDefault || hasAdv) slots.push(slot)
        }
      }
      return {
        order_id: order.order_id,
        slots,
        used: [...new Set(usedByOrder.get(order.order_id) ?? [])].sort((left, right) => left - right),
        quantity: order.quantity,
      }
    }),
  })
}

/** Enam slot template (F1-F6) untuk satu Produk x Jenis Acara (Default Produk atau Khusus Advertiser). */
export async function getFollowUpTemplates(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const productCode = (context.url.searchParams.get('product') ?? '').trim()
  if (productCode === '') throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Produk wajib dipilih.')

  const [products, eventTypes, advertisers, connections] = await Promise.all([
    context.db.selectRows<{
      id: string
      code: string
      name: string
      active: boolean
      bank_accounts?: OrderOnlineBankAccount[] | null
    }>('products', {}, 'id,code,name,active,bank_accounts'),
    context.db.selectRows<{ id: string; code: string; name: string; kind: EventKind; active: boolean }>(
      'event_types',
      { order: 'code.asc' },
      'id,code,name,kind,active',
    ),
    context.db.selectRows<{ id: string; code: string; name: string; active: boolean }>(
      'advertisers',
      { order: 'code.asc' },
      'id,code,name,active',
    ),
    context.db.selectRows<{ id: string; slug: string; oo_bank_accounts?: OrderOnlineBankAccount[] | null }>(
      'orderonline_connections',
      { active: 'is.true', order: 'created_at.asc' },
      'id,slug,oo_bank_accounts',
    ),
  ])

  const product = products.find((row) => normalizeCode(row.code) === normalizeCode(productCode))
  if (product === undefined) throw new ApiFailure('RESOURCE_NOT_FOUND', `product=${productCode}`)
  assertProductAccess(access, product.code)

  const lockedAdv = actor.advertiser_id ? advertisers.find((a) => a.id === actor.advertiser_id) ?? null : null
  const requestedAdvCode = (context.url.searchParams.get('advertiser') ?? '').trim()
  const selectedAdv = lockedAdv
    ? lockedAdv
    : requestedAdvCode !== ''
      ? advertisers.find((a) => normalizeCode(a.code) === normalizeCode(requestedAdvCode)) ?? null
      : null

  const [allTemplates, masterEnabled, recentProdOrders] = await Promise.all([
    context.db.selectRows<TemplateRow & { event_type_id: string }>(
      'follow_up_templates',
      { product_id: `eq.${product.id}`, order: 'event_type_id.asc,slot.asc' },
      'event_type_id,advertiser_id,slot,label,body,updated_at,updated_by',
    ),
    getFollowUpMasterEnabled(context.db),
    context.db.selectRows<{ connection_id?: string | null }>(
      'orders',
      { product_code: `eq.${product.code}`, order: 'created_at.desc', limit: '20' },
      'connection_id',
    ),
  ])

  const usedConnIds = new Set(
    recentProdOrders.map((o) => o.connection_id).filter((id): id is string => typeof id === 'string' && id !== ''),
  )
  const fallbackConn =
    connections.find(
      (c) => usedConnIds.has(c.id) && Array.isArray(c.oo_bank_accounts) && c.oo_bank_accounts.length > 0,
    ) ??
    connections.find(
      (c) =>
        normalizeCode(c.slug) === normalizeCode(product.code) &&
        Array.isArray(c.oo_bank_accounts) &&
        c.oo_bank_accounts.length > 0,
    ) ??
    null

  const productBankAccounts = Array.isArray(product.bank_accounts) ? product.bank_accounts : []
  const fallbackBankAccounts = Array.isArray(fallbackConn?.oo_bank_accounts) ? fallbackConn.oo_bank_accounts : []

  const defaultTemplates = allTemplates.filter((row) => row.advertiser_id == null)
  const scopedTemplates = selectedAdv
    ? allTemplates.filter((row) => row.advertiser_id === selectedAdv.id)
    : defaultTemplates

  return ok({
    master_enabled: masterEnabled,
    product: {
      code: product.code,
      name: product.name,
      bank_accounts: productBankAccounts,
      fallback_bank_accounts: fallbackBankAccounts,
    },
    event_types: eventTypes.map((row) => ({ id: row.id, code: row.code, name: row.name, kind: row.kind, active: row.active })),
    advertisers: advertisers.filter((a) => a.active !== false).map((a) => ({ id: a.id, code: a.code, name: a.name })),
    locked_advertiser_code: lockedAdv?.code ?? null,
    selected_advertiser_code: selectedAdv?.code ?? null,
    templates: scopedTemplates.map((row) => ({
      event_type_id: row.event_type_id,
      slot: row.slot,
      label: row.label ?? null,
      body: row.body,
      updated_at: row.updated_at,
    })),
    default_templates: defaultTemplates.map((row) => ({
      event_type_id: row.event_type_id,
      slot: row.slot,
      label: row.label ?? null,
      body: row.body,
      updated_at: row.updated_at,
    })),
  })
}

/** Simpan 6 slot (F1-F6) untuk Default Produk atau Khusus Advertiser; slot kosong dihapus. */
export async function saveFollowUpTemplates(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)

  const productCode = (readString(body, 'productCode') ?? '').trim()
  const eventTypeCode = (readString(body, 'eventTypeCode') ?? '').trim()
  if (productCode === '') throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Produk wajib dipilih.')
  if (eventTypeCode === '') throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Jenis acara wajib dipilih.')

  const [products, advertisers] = await Promise.all([
    context.db.selectRows<{ code: string }>('products', {}, 'code'),
    context.db.selectRows<{ id: string; code: string }>('advertisers', {}, 'id,code'),
  ])
  const product = products.find((row) => normalizeCode(row.code) === normalizeCode(productCode))
  if (product === undefined) throw new ApiFailure('RESOURCE_NOT_FOUND', `product=${productCode}`)
  assertProductAccess(access, product.code)

  const lockedAdv = actor.advertiser_id ? advertisers.find((a) => a.id === actor.advertiser_id) ?? null : null
  const rawAdvCode = (readString(body, 'advertiserCode') ?? '').trim()
  let targetAdvertiserCode: string | null = null
  if (lockedAdv) {
    // Akun role Advertiser hanya boleh menulis template miliknya sendiri (bukan Default Produk / adv lain).
    if (rawAdvCode !== '' && normalizeCode(rawAdvCode) !== normalizeCode(lockedAdv.code)) {
      throw new ApiFailure('FORBIDDEN', undefined, 'Anda hanya dapat mengubah template milik pengiklan Anda sendiri.')
    }
    targetAdvertiserCode = lockedAdv.code
  } else if (rawAdvCode !== '') {
    const foundAdv = advertisers.find((a) => normalizeCode(a.code) === normalizeCode(rawAdvCode))
    if (!foundAdv) throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode pengiklan tidak ditemukan.')
    targetAdvertiserCode = foundAdv.code
  }

  const rawSlots = body['slots']
  if (rawSlots === null || typeof rawSlots !== 'object' || Array.isArray(rawSlots)) {
    throw new ApiFailure('INVALID_PAYLOAD', 'slots harus objek 1-6')
  }
  const rawLabels =
    body['labels'] !== null && typeof body['labels'] === 'object' && !Array.isArray(body['labels'])
      ? (body['labels'] as Record<string, unknown>)
      : {}

  const slots: Record<string, string> = {}
  const labels: Record<string, string> = {}
  for (const slot of FOLLOW_UP_SLOTS) {
    const value = (rawSlots as Record<string, unknown>)[String(slot)]
    const lblVal = rawLabels[String(slot)]
    if (typeof lblVal === 'string' && lblVal.trim() !== '') {
      labels[String(slot)] = lblVal.trim().slice(0, FOLLOW_UP_LABEL_MAX_LENGTH)
    }
    if (value === undefined || value === null) continue
    if (typeof value !== 'string') throw new ApiFailure('INVALID_PAYLOAD', `slot=${slot}`)
    const text = value.trim()
    if (text === '') continue
    const validation = validateFollowUpTemplate(text)
    if (!validation.ok) throw new ApiFailure('INVALID_ARGUMENT', undefined, validation.message)
    slots[String(slot)] = text
  }
  for (const slot of FOLLOW_UP_SLOTS) {
    if (slots[String(slot)] === undefined) slots[String(slot)] = ''
  }

  await context.db.rpc('save_follow_up_templates_v2', {
    p_actor: actor.id,
    p_product_code: product.code,
    p_event_type_code: eventTypeCode,
    p_advertiser_code: targetAdvertiserCode,
    p_slots: slots,
    p_labels: labels,
  })
  return ok({ saved: true })
}

async function loadOrder(context: RouteContext, orderId: string): Promise<FollowUpOrderRow> {
  const rows = await context.db.selectRows<FollowUpOrderRow>(
    'orders',
    { order_id: `eq.${orderId}` },
    ORDER_SELECT,
  )
  const row = rows[0]
  if (row === undefined) throw new ApiFailure('ORDER_NOT_FOUND', `order=${orderId}`)
  return row
}

function quoteIn(values: readonly string[]): string {
  return values.map((value) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')
}

function readOrderId(context: RouteContext): string {
  const orderId = (context.params['orderId'] ?? '').trim()
  if (!isOrderIdShaped(orderId)) throw new ApiFailure('ORDER_NOT_FOUND')
  return orderId
}
