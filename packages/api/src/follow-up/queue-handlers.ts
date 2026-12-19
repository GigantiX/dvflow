import {
  formatFollowUpSessionLabel,
  formatFollowUpSlotLabel,
  isFollowUpSlot,
  isOrderIdShaped,
  normalizeBatch,
  normalizeCode,
  toWhatsAppNumber,
  validateFollowUpRuleConfig,
  type FollowUpScheduleMode,
} from '@dvflow/shared'
import { decrypt } from '../integrations/crypto'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { allowsOrder, assertOrderAccess, assertProductAccess, productAccess, requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import { sendGatewayMessage, type WaGatewayProvider } from '../wa-bot/gateway'
import { formatDeviceIdentity, resolveFollowUpDeviceFromList, type WaFuDeviceRow } from './device-handlers'
import {
  FOLLOW_UP_ORDER_SELECT,
  buildRenderedFollowUpForOrder,
  loadFollowUpRuntimeCache,
  type FollowUpOrderRow,
  type FollowUpRuntimeCache,
} from './handlers'
import { getFollowUpMasterEnabled, setFollowUpMasterToggle } from './master-toggle'

export { setFollowUpMasterToggle }

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DEFAULT_MIN_DELAY_SEC = 15
const DEFAULT_MAX_DELAY_SEC = 25
const MAX_RUN_WINDOW_MS = 42_000
const MAX_ROUNDS_PER_RUN = 3
const MAX_RETRY_ATTEMPTS = 3

type QueueSettingsRow = {
  product_code: string
  min_delay_seconds: number
  max_delay_seconds: number
  is_paused: boolean
  next_allowed_at: string | null
  updated_at: string
}

type AutoRuleRow = {
  id: string
  product_code: string
  trigger_status: 'Pending' | 'Paid'
  slot: number
  schedule_mode: FollowUpScheduleMode
  schedule_value: number
  send_time: string | null
  delay_minutes: number
  is_active: boolean
  cancel_on_paid: boolean
  updated_at: string
}

const AUTO_RULE_SELECT =
  'id,product_code,trigger_status,slot,schedule_mode,schedule_value,send_time,delay_minutes,is_active,cancel_on_paid,updated_at'

type QueueItemRow = {
  id: string
  product_code: string
  order_id: string
  slot: number
  priority: number
  trigger_source: 'auto_paid' | 'auto_pending' | 'bulk' | 'manual' | 'broadcast'
  broadcast_id?: string | null
  broadcast_title?: string | null
  expected_order_status: string | null
  custom_message: string | null
  status: 'queued' | 'processing' | 'sent' | 'failed' | 'cancelled'
  scheduled_at: string
  attempts: number
  claimed_at: string | null
  sent_at: string | null
  device_id: string | null
  fonnte_message_id: string | null
  last_error: string | null
  created_by: string | null
  created_by_name: string | null
  created_at: string
  updated_at: string
}

type OrderRow = FollowUpOrderRow

const QUEUE_SELECT =
  'id,product_code,order_id,slot,priority,trigger_source,broadcast_id,broadcast_title,expected_order_status,custom_message,status,scheduled_at,attempts,claimed_at,sent_at,device_id,fonnte_message_id,last_error,created_by,created_by_name,created_at,updated_at'
const ORDER_SELECT = FOLLOW_UP_ORDER_SELECT

function randomDelaySeconds(minSec: number, maxSec: number): number {
  const low = Math.max(3, Math.round(minSec))
  const high = Math.max(low, Math.round(maxSec))
  return low + Math.floor(Math.random() * (high - low + 1))
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function wibTodayStartIso(now: Date): string {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000)
  const y = wib.getUTCFullYear()
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0')
  const d = String(wib.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}T00:00:00+07:00`
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** GET /api/follow-up/queue?product=&status= */
export async function getFollowUpQueueOverview(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)

  const productFilter = normalizeCode((context.url.searchParams.get('product') ?? '').trim())
  const statusFilter = (context.url.searchParams.get('status') ?? '').trim()

  const [products, sessionsRows, settingsRows, rulesRows, queueRows, masterEnabled] = await Promise.all([
    context.db.selectRows<{ id: string; code: string; name: string; active: boolean; bank_accounts?: unknown[] | null }>(
      'products',
      { order: 'code.asc' },
      'id,code,name,active,bank_accounts',
    ),
    context.db.selectRows<{ code: string; name: string; active: boolean }>(
      'sessions_config',
      { order: 'code.asc' },
      'code,name,active',
    ),
    context.db.selectRows<QueueSettingsRow>(
      'follow_up_queue_settings',
      {},
      'product_code,min_delay_seconds,max_delay_seconds,is_paused,next_allowed_at,updated_at',
    ),
    context.db.selectRows<AutoRuleRow>(
      'follow_up_auto_rules',
      { order: 'product_code.asc,slot.asc' },
      AUTO_RULE_SELECT,
    ),
    context.db.selectRows<QueueItemRow>(
      'follow_up_queue',
      { order: 'priority.asc,scheduled_at.asc,created_at.desc', limit: '500' },
      QUEUE_SELECT,
    ),
    getFollowUpMasterEnabled(context.db),
  ])

  const allowedSet = access.all ? null : new Set(access.codes.map((c) => normalizeCode(c)))
  const visibleProducts = products.filter(
    (p) => p.active !== false && (allowedSet === null || allowedSet.has(normalizeCode(p.code))),
  )
  const visibleCodes = new Set(visibleProducts.map((p) => normalizeCode(p.code)))

  const settingsByProd = new Map<string, QueueSettingsRow>()
  for (const s of settingsRows) settingsByProd.set(normalizeCode(s.product_code), s)

  const todayIso = wibTodayStartIso(context.now)
  const allowedQueue = queueRows.filter((q) => visibleCodes.has(normalizeCode(q.product_code)))
  const summaryProducts =
    productFilter !== ''
      ? visibleProducts.filter((p) => normalizeCode(p.code) === productFilter)
      : visibleProducts

  const summaryByProduct = summaryProducts.map((prod) => {
    const codeNorm = normalizeCode(prod.code)
    const prodJobs = allowedQueue.filter((q) => normalizeCode(q.product_code) === codeNorm)
    const cfg = settingsByProd.get(codeNorm)
    return {
      product_code: prod.code,
      product_name: prod.name,
      min_delay_seconds: cfg?.min_delay_seconds ?? DEFAULT_MIN_DELAY_SEC,
      max_delay_seconds: cfg?.max_delay_seconds ?? DEFAULT_MAX_DELAY_SEC,
      is_paused: cfg?.is_paused ?? false,
      next_allowed_at: cfg?.next_allowed_at ?? null,
      queued_count: prodJobs.filter((j) => j.status === 'queued').length,
      processing_count: prodJobs.filter((j) => j.status === 'processing').length,
      sent_today_count: prodJobs.filter((j) => j.status === 'sent' && (j.sent_at ?? j.updated_at) >= todayIso).length,
      failed_count: prodJobs.filter((j) => j.status === 'failed').length,
    }
  })

  const filteredItems = allowedQueue
    .filter((q) => {
      if (productFilter !== '' && normalizeCode(q.product_code) !== productFilter) return false
      if (statusFilter !== '' && statusFilter !== 'all' && q.status !== statusFilter) return false
      return true
    })
    .slice(0, 100)

  const orderIds = [...new Set(filteredItems.map((i) => i.order_id))]
  const orderRows =
    orderIds.length === 0
      ? []
      : await context.db.selectRows<{
          order_id: string
          name: string | null
          phone: string | null
          effective_batch?: string | null
          batch: string | null
          effective_session?: string | null
          session: string | null
          effective_city?: string | null
          city: string | null
          app_status?: string | null
        }>(
          'orders',
          { order_id: `in.(${orderIds.map((id) => `"${id.replaceAll('"', '\\"')}"`).join(',')})` },
          'order_id,name,phone,batch,session,city,effective_batch,effective_session,effective_city,app_status',
        )
  const orderMap = new Map(orderRows.map((o) => [o.order_id, o]))

  const items = filteredItems.map((q) => {
    const ord = orderMap.get(q.order_id)
    return {
      ...q,
      customer_name: ord?.name ?? null,
      customer_phone: ord?.phone ?? null,
      order_batch: ord?.effective_batch ?? ord?.batch ?? null,
      order_session: formatFollowUpSessionLabel(ord?.effective_session ?? ord?.session ?? ''),
      order_city: ord?.effective_city ?? ord?.city ?? null,
      order_status: ord?.app_status ?? null,
    }
  })

  const filteredRules = rulesRows.filter((r) => {
    if (!visibleCodes.has(normalizeCode(r.product_code))) return false
    if (productFilter !== '' && normalizeCode(r.product_code) !== productFilter) return false
    return true
  })

  // Kumpulkan daftar batch, sesi, & jenis acara unik yang benar-benar dipakai di produk terpilih (untuk Broadcast Manual).
  let availableBatches: string[] = []
  let availableEventTypes: string[] = []
  let productSessions = sessionsRows
    .filter((s) => s.active !== false)
    .map((s) => ({ code: s.code, name: s.name }))

  if (productFilter !== '' && visibleCodes.has(productFilter)) {
    const prod = visibleProducts.find((p) => normalizeCode(p.code) === productFilter)
    if (prod) {
      const prodOrders = await context.db.selectRows<{
        product_code: string | null
        advertiser_code: string | null
        event_type?: string | null
        batch: string | null
        effective_batch?: string | null
        session: string | null
        effective_session?: string | null
      }>(
        'orders',
        { product_code: `eq.${prod.code}`, order: 'created_at.desc', limit: '2000' },
        'product_code,advertiser_code,event_type,batch,effective_batch,session,effective_session',
      )
      const batchSet = new Set<string>()
      const eventTypeSet = new Set<string>()
      const usedSessionSet = new Set<string>()
      for (const row of prodOrders) {
        if (!allowsOrder(access, row)) continue
        const normalizedBatch = normalizeBatch(row.effective_batch ?? row.batch ?? '')
        if (normalizedBatch !== '') batchSet.add(normalizedBatch)
        const eventTypeName = (row.event_type ?? '').trim()
        if (eventTypeName !== '') eventTypeSet.add(eventTypeName)
        const normalizedSess = normalizeCode(row.effective_session ?? row.session ?? '')
        if (normalizedSess !== '') usedSessionSet.add(normalizedSess)
      }
      availableBatches = [...batchSet].sort((a, b) => b.localeCompare(a, 'id', { numeric: true }))
      availableEventTypes = [...eventTypeSet].sort((a, b) => a.localeCompare(b, 'id'))
      if (usedSessionSet.size > 0) {
        const filtered = productSessions.filter((s) => usedSessionSet.has(normalizeCode(s.code)))
        if (filtered.length > 0) productSessions = filtered
      }
    }
  }

  return ok({
    master_enabled: masterEnabled,
    products: visibleProducts.map((p) => ({
      code: p.code,
      name: p.name,
      bank_accounts: Array.isArray(p.bank_accounts) ? p.bank_accounts : [],
    })),
    sessions: productSessions,
    batches: availableBatches,
    event_types: availableEventTypes,
    summary_by_product: summaryByProduct,
    auto_rules: filteredRules,
    items,
  })
}

/** PUT /api/follow-up/queue/settings — Atur jeda manusiawi (default 15-25 detik) & Jeda/Lanjutkan per produk */
export async function saveFollowUpQueueSettings(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)

  const productCode = normalizeCode((readString(body, 'product_code') ?? '').trim())
  if (productCode === '') throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode produk wajib diisi.')
  assertProductAccess(access, productCode)

  const minDelay = Number(body['min_delay_seconds'] ?? DEFAULT_MIN_DELAY_SEC)
  const maxDelay = Number(body['max_delay_seconds'] ?? DEFAULT_MAX_DELAY_SEC)
  if (!Number.isFinite(minDelay) || minDelay < 3 || minDelay > 300) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Jeda minimum harus antara 3 sampai 300 detik.')
  }
  if (!Number.isFinite(maxDelay) || maxDelay < minDelay || maxDelay > 600) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Jeda maksimum harus >= jeda minimum (maks 600 detik).')
  }
  const isPaused = Boolean(body['is_paused'])

  const nowIso = context.now.toISOString()
  const existing = await context.db.selectRows<QueueSettingsRow>(
    'follow_up_queue_settings',
    { product_code: `eq.${productCode}` },
    'product_code,min_delay_seconds,max_delay_seconds,is_paused,next_allowed_at,updated_at',
  )

  const patch = {
    min_delay_seconds: Math.round(minDelay),
    max_delay_seconds: Math.round(maxDelay),
    is_paused: isPaused,
    updated_by: actor.id,
    updated_at: nowIso,
  }
  if (existing.length === 0) {
    await context.db.insertRow('follow_up_queue_settings', { product_code: productCode, ...patch }, 'product_code')
  } else {
    await context.db.updateRows('follow_up_queue_settings', { product_code: `eq.${productCode}` }, patch)
  }

  return ok({ settings: { product_code: productCode, ...patch } })
}

/** PUT /api/follow-up/auto-rules — Atur 2 tipe FU (Welcome/Paid otomatis vs FU-1..FU-4 terjadwal Jam/Hari) per produk × slot */
export async function saveFollowUpAutoRules(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)

  const productCode = normalizeCode((readString(body, 'product_code') ?? '').trim())
  if (productCode === '') throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode produk wajib diisi.')
  assertProductAccess(access, productCode)

  const rawSlot = Number(body['slot'])
  const rawMode = readString(body, 'schedule_mode')
  let scheduleMode: unknown = rawMode
  let scheduleValue: unknown = body['schedule_value']
  let sendTime: unknown = readString(body, 'send_time')

  // Kompatibilitas bila klien lama hanya mengirim delay_minutes tanpa schedule_mode.
  if (rawMode === null && rawSlot >= 3 && rawSlot <= 6) {
    const legacyDelay = Number(body['delay_minutes'] ?? 0)
    if (Number.isFinite(legacyDelay) && legacyDelay > 2880) {
      scheduleMode = 'days'
      scheduleValue = Math.min(14, Math.max(1, Math.round(legacyDelay / 1440)))
      sendTime = sendTime ?? '09:00'
    } else {
      scheduleMode = 'hours'
      scheduleValue = Math.min(48, Math.max(1, Math.round((Number.isFinite(legacyDelay) ? legacyDelay : 60) / 60)))
      sendTime = null
    }
  }

  const validation = validateFollowUpRuleConfig({
    slot: rawSlot,
    trigger_status: readString(body, 'trigger_status'),
    schedule_mode: scheduleMode,
    schedule_value: scheduleValue,
    send_time: sendTime,
  })
  if (!validation.ok) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, validation.message)
  }

  const ruleCfg = validation.value
  const isActive = Boolean(body['is_active'])
  const nowIso = context.now.toISOString()

  const existing = await context.db.selectRows<AutoRuleRow>(
    'follow_up_auto_rules',
    { product_code: `eq.${productCode}`, slot: `eq.${ruleCfg.slot}` },
    AUTO_RULE_SELECT,
  )

  const rowValues = {
    trigger_status: ruleCfg.trigger_status,
    schedule_mode: ruleCfg.schedule_mode,
    schedule_value: ruleCfg.schedule_value,
    send_time: ruleCfg.send_time,
    delay_minutes: ruleCfg.delay_minutes,
    is_active: isActive,
    cancel_on_paid: ruleCfg.trigger_status === 'Pending',
    updated_by: actor.id,
    updated_at: nowIso,
  }

  if (existing.length === 0) {
    const created = await context.db.insertRow<AutoRuleRow>(
      'follow_up_auto_rules',
      {
        product_code: productCode,
        slot: ruleCfg.slot,
        ...rowValues,
      },
      AUTO_RULE_SELECT,
    )
    return ok({ rule: created })
  }

  await context.db.updateRows('follow_up_auto_rules', { id: `eq.${existing[0]!.id}` }, rowValues)
  return ok({
    rule: {
      ...existing[0]!,
      ...rowValues,
    },
  })
}

/** POST /api/orders/:orderId/follow-up/enqueue — Masukkan 1 order ke antrean produk dari Modal FU */
export async function enqueueSingleFollowUp(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const orderId = (context.params['orderId'] ?? '').trim()
  if (!isOrderIdShaped(orderId)) throw new ApiFailure('ORDER_NOT_FOUND')

  const rows = await context.db.selectRows<OrderRow>('orders', { order_id: `eq.${orderId}` }, ORDER_SELECT)
  const order = rows[0]
  if (!order) throw new ApiFailure('ORDER_NOT_FOUND')
  assertOrderAccess(access, order)

  const body = await readJsonObject(context.request)
  const slot = Number(body['slot'])
  if (!isFollowUpSlot(slot)) throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Slot Follow-Up harus 1 sampai 6.')
  if (!order.product_code) throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Order belum terpetakan ke kode produk.')
  if (!toWhatsAppNumber(order.phone)) throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Nomor WhatsApp peserta tidak valid.')

  const customMessage = (readString(body, 'message') ?? '').trim() || null
  const activeExisting = await context.db.selectRows<{ id: string }>(
    'follow_up_queue',
    { order_id: `eq.${orderId}`, slot: `eq.${slot}`, status: 'in.(queued,processing)' },
    'id',
  )
  if (activeExisting.length > 0) {
    return ok({ queued: false, already_queued: true, job_id: activeExisting[0]!.id })
  }

  const priority = slot === 2 || order.app_status === 'Paid' ? 10 : slot === 1 || order.app_status === 'Pending' ? 20 : 30
  const inserted = await context.db.insertRow<QueueItemRow>(
    'follow_up_queue',
    {
      product_code: normalizeCode(order.product_code),
      order_id: orderId,
      slot,
      priority,
      trigger_source: 'manual',
      expected_order_status: null,
      custom_message: customMessage,
      status: 'queued',
      scheduled_at: context.now.toISOString(),
      created_by: actor.id,
      created_by_name: `${actor.display_name} (${formatFollowUpSlotLabel(slot)})`,
    },
    QUEUE_SELECT,
  )
  return ok({ queued: true, already_queued: false, job: inserted }, { status: 201 })
}

/** POST /api/follow-up/queue/bulk — FU Massal (dry_run untuk cek jumlah, atau masukkan antrean produk) */
export async function bulkEnqueueFollowUp(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)

  const productCode = normalizeCode((readString(body, 'product_code') ?? '').trim())
  if (productCode === '') throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Produk wajib dipilih.')
  assertProductAccess(access, productCode)

  const slot = Number(body['slot'])
  if (!isFollowUpSlot(slot)) throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Slot Follow-Up harus 1 sampai 6.')

  const appStatus = (readString(body, 'app_status') ?? '').trim()
  const eventTypeFilter = (readString(body, 'event_type') ?? '').trim().toLowerCase()
  const batchFilter = normalizeBatch((readString(body, 'batch') ?? '').trim())
  const sessionFilter = normalizeCode((readString(body, 'session') ?? '').trim())
  const cityFilter = (readString(body, 'city') ?? '').trim().toLowerCase()
  const advFilter = normalizeCode((readString(body, 'advertiser_code') ?? '').trim())
  const skipAlreadySent = body['skip_already_sent'] === undefined ? true : Boolean(body['skip_already_sent'])
  const dryRun = Boolean(body['dry_run'])

  const [orders, existingQueue, existingMarks] = await Promise.all([
    context.db.selectRows<OrderRow>('orders', { order: 'created_at.desc', limit: '2000' }, ORDER_SELECT),
    context.db.selectRows<{ order_id: string; slot: number; status: string }>(
      'follow_up_queue',
      { slot: `eq.${slot}` },
      'order_id,slot,status',
    ),
    context.db.selectRows<{ order_id: string; slot: number }>('order_follow_up_marks', { slot: `eq.${slot}` }, 'order_id,slot'),
  ])

  const matched = orders.filter((o) => {
    if (normalizeCode(o.product_code ?? '') !== productCode) return false
    if (appStatus !== '' && appStatus !== 'all' && o.app_status !== appStatus) return false
    if (eventTypeFilter !== '' && (o.event_type ?? '').trim().toLowerCase() !== eventTypeFilter) return false
    const effBatch = normalizeBatch(o.effective_batch ?? o.batch ?? '')
    if (batchFilter !== '' && effBatch !== batchFilter) return false
    const effSession = normalizeCode(o.effective_session ?? o.session ?? '')
    if (sessionFilter !== '' && effSession !== sessionFilter) return false
    const effCity = (o.effective_city ?? o.city ?? '').trim().toLowerCase()
    if (cityFilter !== '' && !effCity.includes(cityFilter)) return false
    if (advFilter !== '' && normalizeCode(o.advertiser_code ?? '') !== advFilter) return false
    return true
  })

  const activeQueuedIds = new Set(
    existingQueue.filter((q) => q.status === 'queued' || q.status === 'processing').map((q) => q.order_id),
  )
  const sentIds = new Set([
    ...existingQueue.filter((q) => q.status === 'sent').map((q) => q.order_id),
    ...existingMarks.map((m) => m.order_id),
  ])

  let invalidPhoneCount = 0
  let skippedQueuedCount = 0
  let skippedSentCount = 0
  const eligible: OrderRow[] = []

  for (const o of matched) {
    if (!toWhatsAppNumber(o.phone)) {
      invalidPhoneCount += 1
      continue
    }
    if (activeQueuedIds.has(o.order_id)) {
      skippedQueuedCount += 1
      continue
    }
    if (skipAlreadySent && sentIds.has(o.order_id)) {
      skippedSentCount += 1
      continue
    }
    eligible.push(o)
  }

  if (dryRun) {
    return ok({
      dry_run: true,
      matched_count: matched.length,
      eligible_count: eligible.length,
      invalid_phone_count: invalidPhoneCount,
      skipped_queued_count: skippedQueuedCount,
      skipped_sent_count: skippedSentCount,
      sample: eligible.slice(0, 5).map((o) => ({
        order_id: o.order_id,
        name: o.name,
        phone: o.phone,
        batch: o.effective_batch ?? o.batch,
        session: formatFollowUpSessionLabel(o.effective_session ?? o.session ?? ''),
        city: o.effective_city ?? o.city,
        app_status: o.app_status ?? null,
      })),
    })
  }

  const nowIso = context.now.toISOString()
  let enqueuedCount = 0
  for (const o of eligible) {
    await context.db.insertRow(
      'follow_up_queue',
      {
        product_code: productCode,
        order_id: o.order_id,
        slot,
        priority: 30,
        trigger_source: 'bulk',
        expected_order_status: appStatus === 'Pending' || appStatus === 'Paid' ? appStatus : null,
        status: 'queued',
        scheduled_at: nowIso,
        created_by: actor.id,
        created_by_name: actor.display_name,
      },
      'id',
    )
    enqueuedCount += 1
  }

  return ok({
    dry_run: false,
    enqueued_count: enqueuedCount,
    skipped_queued_count: skippedQueuedCount,
    skipped_sent_count: skippedSentCount,
    invalid_phone_count: invalidPhoneCount,
  })
}

/** POST /api/follow-up/queue/:id/cancel */
export async function cancelFollowUpQueueItem(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const id = (context.params['id'] ?? '').trim()
  if (!UUID_PATTERN.test(id)) throw new ApiFailure('RESOURCE_NOT_FOUND')

  const job = (await context.db.selectRows<QueueItemRow>('follow_up_queue', { id: `eq.${id}` }, QUEUE_SELECT))[0]
  if (!job) throw new ApiFailure('RESOURCE_NOT_FOUND')
  assertProductAccess(access, job.product_code)

  if (job.status !== 'queued' && job.status !== 'failed') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Hanya antrean berstatus menunggu atau gagal yang dapat dibatalkan.')
  }
  await context.db.updateRows(
    'follow_up_queue',
    { id: `eq.${id}` },
    { status: 'cancelled', last_error: `Dibatalkan oleh ${actor.display_name}`, updated_at: context.now.toISOString() },
  )
  return ok({ cancelled: true, id })
}

/** POST /api/follow-up/queue/:id/retry */
export async function retryFollowUpQueueItem(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const id = (context.params['id'] ?? '').trim()
  if (!UUID_PATTERN.test(id)) throw new ApiFailure('RESOURCE_NOT_FOUND')

  const job = (await context.db.selectRows<QueueItemRow>('follow_up_queue', { id: `eq.${id}` }, QUEUE_SELECT))[0]
  if (!job) throw new ApiFailure('RESOURCE_NOT_FOUND')
  assertProductAccess(access, job.product_code)

  if (job.status !== 'failed' && job.status !== 'cancelled') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Hanya antrean gagal/dibatalkan yang dapat dicoba ulang.')
  }
  const nowIso = context.now.toISOString()
  await context.db.updateRows(
    'follow_up_queue',
    { id: `eq.${id}` },
    { status: 'queued', attempts: 0, last_error: null, scheduled_at: nowIso, updated_at: nowIso },
  )
  return ok({ retried: true, id })
}

/** POST /api/follow-up/queue/cancel-product — Batalkan semua antrean queued milik 1 produk */
export async function cancelProductFollowUpQueue(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)
  const productCode = normalizeCode((readString(body, 'product_code') ?? '').trim())
  if (productCode === '') throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode produk wajib diisi.')
  assertProductAccess(access, productCode)

  await context.db.updateRows(
    'follow_up_queue',
    { product_code: `eq.${productCode}`, status: 'eq.queued' },
    { status: 'cancelled', last_error: `Antrean produk dibatalkan oleh ${actor.display_name}`, updated_at: context.now.toISOString() },
  )
  return ok({ cancelled: true, product_code: productCode })
}

/**
 * POST /api/internal/follow-up-queue/run
 *
 * Dipanggil oleh `divination-wa-cron` tiap 1 menit (X-WA-Cron-Secret).
 * Loop re-claim 1 pesan prioritas tertinggi per produk (Paid=10 > Pending=20 > Bulk=30)
 * dengan jeda manusiawi acak (default 15–25 detik) yang dijaga antar menit lewat `next_allowed_at`.
 */
export async function runFollowUpQueue(context: RouteContext): Promise<Response> {
  const expectedSecret = (context.env.WA_CRON_SECRET ?? '').trim()
  const providedSecret = (context.request.headers.get('x-wa-cron-secret') ?? '').trim()
  if (expectedSecret === '' || !constantTimeEqual(expectedSecret, providedSecret)) {
    throw new ApiFailure('RESOURCE_NOT_FOUND')
  }

  // Master Switch: bila OFF (default), berhenti cepat tanpa memanggil gateway atau mengklaim antrean.
  const masterEnabled = await getFollowUpMasterEnabled(context.db)
  if (!masterEnabled) {
    return ok({ processed: 0, sent: 0, failed: 0, cancelled: 0, master_enabled: false })
  }

  const startedAtMs = Date.now()
  // Untuk unit test agar tidak menunggu real sleep 15-25 detik, hormati env WA_SEND_DELAY_MS === '0'.
  const skipRealSleep = context.env.WA_SEND_DELAY_MS === '0'
  const runStats = { processed: 0, sent: 0, failed: 0, cancelled: 0 }

  let runtimeCache: FollowUpRuntimeCache | null = null
  const decryptedTokens = new Map<string, string>()
  const deviceNextAllowedMs = new Map<string, number>()

  for (let round = 0; round < MAX_ROUNDS_PER_RUN; round += 1) {
    const nowDate = skipRealSleep ? context.now : new Date()
    const nowMs = nowDate.getTime()
    const nowIso = nowDate.toISOString()
    if (!skipRealSleep && Date.now() - startedAtMs >= MAX_RUN_WINDOW_MS) break

    const [queuedRows, settingsRows] = await Promise.all([
      context.db.selectRows<{ product_code: string; scheduled_at: string }>(
        'follow_up_queue',
        { status: 'eq.queued', order: 'priority.asc,scheduled_at.asc', limit: '200' },
        'product_code,scheduled_at',
      ),
      context.db.selectRows<QueueSettingsRow>(
        'follow_up_queue_settings',
        {},
        'product_code,min_delay_seconds,max_delay_seconds,is_paused,next_allowed_at,updated_at',
      ),
    ])

    const dueProducts = [...new Set(queuedRows.filter((q) => q.scheduled_at <= nowIso).map((q) => normalizeCode(q.product_code)))]
    if (dueProducts.length === 0) break

    if (runtimeCache === null) {
      runtimeCache = await loadFollowUpRuntimeCache(context.db)
      for (const dev of runtimeCache.activeDevices) {
        if (dev.next_allowed_at) {
          const ts = Date.parse(dev.next_allowed_at)
          if (Number.isFinite(ts)) deviceNextAllowedMs.set(dev.id, ts)
        }
      }
    }
    const cache = runtimeCache

    const settingsByProd = new Map<string, QueueSettingsRow>()
    for (const s of settingsRows) settingsByProd.set(normalizeCode(s.product_code), s)

    let earliestNextMs: number | null = null
    const trackNextWait = (ts: number) => {
      if (Number.isFinite(ts) && ts > nowMs && (earliestNextMs === null || ts < earliestNextMs)) {
        earliestNextMs = ts
      }
    }

    const readyProducts: string[] = []
    for (const prodCode of dueProducts) {
      const cfg = settingsByProd.get(prodCode)
      if (cfg?.is_paused) continue
      if (cfg?.next_allowed_at && cfg.next_allowed_at > nowIso) {
        trackNextWait(Date.parse(cfg.next_allowed_at))
        continue
      }
      readyProducts.push(prodCode)
    }

    if (readyProducts.length === 0) {
      if (skipRealSleep || earliestNextMs === null) break
      const waitMs = earliestNextMs - Date.now()
      const remainingMs = MAX_RUN_WINDOW_MS - (Date.now() - startedAtMs)
      if (waitMs <= 0 || waitMs + 2500 > remainingMs) break
      await sleep(waitMs + 150)
      continue
    }

    // Tahap A: Klaim + render + resolusi device secara paralel lintas produk.
    type ReadyDispatch = {
      prodCode: string
      cfg: QueueSettingsRow | undefined
      job: QueueItemRow
      phoneWa: string
      message: string
      device: WaFuDeviceRow
    }

    const claimedResults = await Promise.all(
      readyProducts.map(async (prodCode): Promise<ReadyDispatch | null> => {
        const claimed = await context.db.rpc<QueueItemRow[]>('claim_next_follow_up_job', {
          p_product_code: prodCode,
          p_now: nowIso,
        })
        const job = Array.isArray(claimed) ? claimed[0] : undefined
        if (!job) return null

        runStats.processed += 1

        const order = (
          await context.db.selectRows<OrderRow>('orders', { order_id: `eq.${job.order_id}` }, ORDER_SELECT)
        )[0]
        if (!order) {
          await context.db.updateRows(
            'follow_up_queue',
            { id: `eq.${job.id}` },
            { status: 'cancelled', last_error: 'Order tidak ditemukan.', updated_at: nowIso },
          )
          runStats.cancelled += 1
          return null
        }

        // Re-check status order terbaru sebelum kirim (mis. Pending yang keburu Paid/Cancelled).
        if (job.expected_order_status && order.app_status && order.app_status !== job.expected_order_status) {
          await context.db.updateRows(
            'follow_up_queue',
            { id: `eq.${job.id}` },
            {
              status: 'cancelled',
              last_error: `Status order sudah berubah menjadi ${order.app_status}.`,
              updated_at: nowIso,
            },
          )
          runStats.cancelled += 1
          return null
        }

        const rendered = await buildRenderedFollowUpForOrder(context, order, job.slot, job.custom_message, cache)
        if (!rendered.ok) {
          await context.db.updateRows(
            'follow_up_queue',
            { id: `eq.${job.id}` },
            { status: 'failed', last_error: rendered.error, updated_at: nowIso },
          )
          runStats.failed += 1
          return null
        }

        const device = resolveFollowUpDeviceFromList(
          cache.activeDevices,
          cache.config.advertisers,
          cache.config.products,
          rendered.productCode,
          rendered.advertiserCode,
        )
        if (!device) {
          await context.db.updateRows(
            'follow_up_queue',
            { id: `eq.${job.id}` },
            {
              status: 'failed',
              last_error: 'Belum ada nomor WA aktif di WA Gateway untuk pengiklan/produk ini.',
              updated_at: nowIso,
            },
          )
          runStats.failed += 1
          return null
        }

        return {
          prodCode,
          cfg: settingsByProd.get(prodCode),
          job,
          phoneWa: rendered.phoneWa,
          message: rendered.message,
          device,
        }
      }),
    )

    // Tahap B: Jaga agar 1 nomor WA fisik hanya menembak 1 pesan per ronde & hormati cooldown device.
    const claimedDevicesThisRound = new Set<string>()
    const toDispatch: ReadyDispatch[] = []

    for (const item of claimedResults) {
      if (!item) continue
      const devCooldown = deviceNextAllowedMs.get(item.device.id) ?? 0
      if (claimedDevicesThisRound.has(item.device.id) || devCooldown > nowMs) {
        const deferToMs = Math.max(nowMs + 5_000, devCooldown)
        trackNextWait(deferToMs)
        await context.db.updateRows(
          'follow_up_queue',
          { id: `eq.${item.job.id}` },
          {
            status: 'queued',
            claimed_at: null,
            attempts: Math.max(0, item.job.attempts - 1),
            scheduled_at: new Date(deferToMs).toISOString(),
            updated_at: nowIso,
          },
        )
        runStats.processed = Math.max(0, runStats.processed - 1)
        continue
      }
      claimedDevicesThisRound.add(item.device.id)
      toDispatch.push(item)
    }

    if (toDispatch.length === 0) {
      if (skipRealSleep || earliestNextMs === null) break
      const waitMs = earliestNextMs - Date.now()
      const remainingMs = MAX_RUN_WINDOW_MS - (Date.now() - startedAtMs)
      if (waitMs <= 0 || waitMs + 2500 > remainingMs) break
      await sleep(waitMs + 150)
      continue
    }

    // Tahap C: Kirim paralel ke seluruh WA Gateway dengan device berbeda secara bersamaan.
    await Promise.allSettled(
      toDispatch.map(async ({ prodCode, cfg, job, phoneWa, message, device }) => {
        let token = decryptedTokens.get(device.id)
        if (token === undefined) {
          try {
            token = await decrypt(device.fonnte_token_encrypted, context.env.INTEGRATION_ENCRYPTION_KEY)
            decryptedTokens.set(device.id, token)
          } catch {
            await context.db.updateRows(
              'follow_up_queue',
              { id: `eq.${job.id}` },
              {
                status: 'failed',
                device_id: device.id,
                last_error: `Token nomor "${formatDeviceIdentity(device)}" tidak dapat dibaca (kunci enkripsi server berbeda).`,
                updated_at: nowIso,
              },
            )
            runStats.failed += 1
            return
          }
        }

        const provider: WaGatewayProvider = device.provider === 'woowa' ? 'woowa' : 'fonnte'
        const sendRes = await sendGatewayMessage(context.env, provider, token, phoneWa, message, {
          customBaseUrl: device.provider_base_url,
          typing: true,
          duration: 2,
        })
        const sendError = sendRes.sent ? null : `${sendRes.error} [Nomor: ${formatDeviceIdentity(device)}]`

        const finishedDate = skipRealSleep ? context.now : new Date()
        const finishedIso = finishedDate.toISOString()

        await context.db.insertRow(
          'follow_up_dispatches',
          {
            order_id: job.order_id,
            slot: job.slot,
            device_id: device.id,
            provider,
            phone: phoneWa,
            message,
            status: sendRes.sent ? 'sent' : 'failed',
            fonnte_message_id: sendRes.sent ? sendRes.messageId : null,
            error: sendError,
            sent_by: job.created_by,
            sent_by_name: job.created_by_name ?? 'Antrean FU',
          },
          'id',
        )

        // Hitung jeda manusiawi acak (default 15-25 detik) untuk produk & nomor WA ini.
        const minSec = cfg?.min_delay_seconds ?? DEFAULT_MIN_DELAY_SEC
        const maxSec = cfg?.max_delay_seconds ?? DEFAULT_MAX_DELAY_SEC
        const delaySec = randomDelaySeconds(minSec, maxSec)
        const nextAllowedMs = finishedDate.getTime() + delaySec * 1000
        const nextAllowedIso = new Date(nextAllowedMs).toISOString()
        deviceNextAllowedMs.set(device.id, nextAllowedMs)
        trackNextWait(nextAllowedMs)

        await Promise.all([
          cfg
            ? context.db.updateRows(
                'follow_up_queue_settings',
                { product_code: `eq.${prodCode}` },
                { next_allowed_at: nextAllowedIso, updated_at: finishedIso },
              )
            : context.db.insertRow(
                'follow_up_queue_settings',
                {
                  product_code: prodCode,
                  min_delay_seconds: DEFAULT_MIN_DELAY_SEC,
                  max_delay_seconds: DEFAULT_MAX_DELAY_SEC,
                  is_paused: false,
                  next_allowed_at: nextAllowedIso,
                  updated_at: finishedIso,
                },
                'product_code',
              ),
          context.db.updateRows(
            'wa_fu_devices',
            { id: `eq.${device.id}` },
            { next_allowed_at: nextAllowedIso, updated_at: finishedIso },
          ),
        ])

        if (sendRes.sent) {
          await context.db.updateRows(
            'follow_up_queue',
            { id: `eq.${job.id}` },
            {
              status: 'sent',
              sent_at: finishedIso,
              device_id: device.id,
              fonnte_message_id: sendRes.messageId,
              last_error: null,
              updated_at: finishedIso,
            },
          )
          // Tandai bubble hijau di order_follow_up_marks khusus slot F1-F6 (Broadcast slot=0 tidak menyentuh tanda FU).
          if (job.slot > 0) {
            await context.db.deleteRows('order_follow_up_marks', { order_id: `eq.${job.order_id}`, slot: `eq.${job.slot}` })
            await context.db.insertRow(
              'order_follow_up_marks',
              {
                order_id: job.order_id,
                slot: job.slot,
                used_at: finishedIso,
                used_by: job.created_by,
                used_by_name: job.created_by_name ?? 'Antrean FU',
              },
              'order_id',
            )
          }
          runStats.sent += 1
        } else if (job.attempts < MAX_RETRY_ATTEMPTS) {
          const retryAtIso = new Date(finishedDate.getTime() + 5 * 60 * 1000).toISOString()
          await context.db.updateRows(
            'follow_up_queue',
            { id: `eq.${job.id}` },
            {
              status: 'queued',
              device_id: device.id,
              last_error: sendError,
              scheduled_at: retryAtIso,
              updated_at: finishedIso,
            },
          )
          runStats.failed += 1
        } else {
          await context.db.updateRows(
            'follow_up_queue',
            { id: `eq.${job.id}` },
            {
              status: 'failed',
              device_id: device.id,
              last_error: sendError,
              updated_at: finishedIso,
            },
          )
          runStats.failed += 1
        }
      }),
    )

    if (skipRealSleep) break
  }

  return ok(runStats)
}
