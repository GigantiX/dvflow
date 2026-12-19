import {
  formatFollowUpSessionLabel,
  normalizeBatch,
  normalizeCode,
  toWhatsAppNumber,
} from '@dvflow/shared'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { allowsOrder, assertProductAccess, productAccess, requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import {
  FOLLOW_UP_ORDER_SELECT,
  buildRenderedFollowUpForOrder,
  type FollowUpOrderRow,
} from './handlers'

type BroadcastOrderRow = FollowUpOrderRow

const ORDER_SELECT = FOLLOW_UP_ORDER_SELECT

type PaymentStatusFilter = 'paid' | 'unpaid' | 'both'

function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

function normalizeBroadcastEventType(value: string): string {
  const norm = value.trim().toLowerCase()
  if (norm === 'seminar' || norm === 'seminar offline') return 'seminar offline'
  if (norm === 'webinar' || norm === 'webinar online') return 'webinar online'
  if (norm === 'hybrid') return 'hybrid'
  return norm
}

function parsePaymentStatus(value: string | null): PaymentStatusFilter {
  const norm = (value ?? '').trim().toLowerCase()
  if (norm === 'paid') return 'paid'
  if (norm === 'unpaid' || norm === 'pending') return 'unpaid'
  if (norm === 'both' || norm === 'all' || norm === '') return 'both'
  throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Filter status pembayaran harus paid, unpaid, atau both.')
}

/**
 * POST /api/follow-up/broadcast — Broadcast Manual WA per Produk (terpisah dari 6 slot F1–F6).
 *
 * Produk mengikuti cakupan produk aktif (1 produk); admin dapat memilih Semua Batch
 * atau banyak Batch sekaligus, Semua Sesi atau banyak Sesi sekaligus, serta status
 * Sudah Paid / Belum Paid (Pending) / Keduanya.
 *
 * Masuk ke `follow_up_queue` (`slot = 0`, `priority = 30`, `trigger_source = 'broadcast'`)
 * agar tetap memakai aturan random-delay manusiawi & selalu memberi jalan bagi pembayaran Paid (#1).
 */
export async function broadcastEnqueueFollowUp(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)

  const singleProduct = (readString(body, 'product_code') ?? '').trim()
  const fallbackProducts = parseStringArray(body['product_codes'])
  const productCode = normalizeCode(singleProduct || fallbackProducts[0] || '')
  if (productCode === '') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Produk wajib dipilih untuk target broadcast.')
  }
  assertProductAccess(access, productCode)

  const paymentStatus = parsePaymentStatus(readString(body, 'payment_status'))
  const rawBatches = parseStringArray(body['batches'])
  const singleBatch = (readString(body, 'batch') ?? '').trim()
  if (singleBatch !== '') rawBatches.push(singleBatch)
  const batchSet = new Set(rawBatches.map((b) => normalizeBatch(b)).filter(Boolean))

  const rawSessions = parseStringArray(body['sessions'])
  const sessionSet = new Set(rawSessions.map((s) => normalizeCode(s)).filter(Boolean))
  const rawEventTypes = parseStringArray(body['event_types'])
  const singleEventType = (readString(body, 'event_type') ?? '').trim()
  if (singleEventType !== '') rawEventTypes.push(singleEventType)
  const eventTypeSet = new Set(rawEventTypes.map((et) => normalizeBroadcastEventType(et)).filter(Boolean))
  const cityFilter = (readString(body, 'city') ?? '').trim().toLowerCase()
  const dedupeByPhone = body['dedupe_by_phone'] === undefined ? true : Boolean(body['dedupe_by_phone'])
  const dryRun = Boolean(body['dry_run'])

  const title = (readString(body, 'title') ?? '').trim()
  if (title.length > 120) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Judul broadcast maksimal 120 karakter.')
  }

  const message = (readString(body, 'message') ?? '').trim()
  if (message === '' || message.length > 4000) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Isi pesan broadcast wajib diisi (maks 4000 karakter).')
  }

  const products = await context.db.selectRows<{ id: string; code: string; name: string; active: boolean }>(
    'products',
    { order: 'code.asc' },
    'id,code,name,active',
  )
  const product = products.find((p) => normalizeCode(p.code) === productCode)
  if (!product) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `Produk "${productCode}" tidak ditemukan.`)
  }

  const allowedStatuses =
    paymentStatus === 'paid'
      ? new Set(['Paid'])
      : paymentStatus === 'unpaid'
        ? new Set(['Pending'])
        : new Set(['Paid', 'Pending'])

  const orderFilters: Record<string, string> = {
    product_code: `eq.${product.code}`,
    order: 'created_at.desc',
    limit: '5000',
  }
  if (paymentStatus === 'paid') {
    orderFilters['app_status'] = 'eq.Paid'
  } else if (paymentStatus === 'unpaid') {
    orderFilters['app_status'] = 'eq.Pending'
  } else {
    orderFilters['app_status'] = 'in.(Paid,Pending)'
  }

  const orders = await context.db.selectRows<BroadcastOrderRow>('orders', orderFilters, ORDER_SELECT)

  const matched = orders.filter((o) => {
    if (normalizeCode(o.product_code ?? '') !== productCode) return false
    if (!allowsOrder(access, o)) return false
    if (!o.app_status || !allowedStatuses.has(o.app_status)) return false
    if (batchSet.size > 0) {
      const effBatch = normalizeBatch(o.effective_batch ?? o.batch ?? '')
      if (!batchSet.has(effBatch)) return false
    }
    if (sessionSet.size > 0) {
      const effSession = normalizeCode(o.effective_session ?? o.session ?? '')
      if (!sessionSet.has(effSession)) return false
    }
    if (eventTypeSet.size > 0) {
      const orderEventType = normalizeBroadcastEventType(o.event_type ?? '')
      if (!eventTypeSet.has(orderEventType)) return false
    }
    if (cityFilter !== '') {
      const effCity = (o.effective_city ?? o.city ?? '').trim().toLowerCase()
      if (!effCity.includes(cityFilter)) return false
    }
    return true
  })

  let invalidPhoneCount = 0
  let skippedDuplicatePhoneCount = 0
  const seenPhones = new Set<string>()
  const eligible: BroadcastOrderRow[] = []

  for (const o of matched) {
    const phoneWa = toWhatsAppNumber(o.phone)
    if (!phoneWa) {
      invalidPhoneCount += 1
      continue
    }
    if (dedupeByPhone && seenPhones.has(phoneWa)) {
      skippedDuplicatePhoneCount += 1
      continue
    }
    seenPhones.add(phoneWa)
    eligible.push(o)
  }

  const countsByBatch = new Map<string, number>()
  for (const o of eligible) {
    const effBatch = normalizeBatch(o.effective_batch ?? o.batch ?? '') || 'Tanpa Batch'
    countsByBatch.set(effBatch, (countsByBatch.get(effBatch) ?? 0) + 1)
  }
  const byBatch = [...countsByBatch.entries()]
    .map(([batchLabel, count]) => ({ batch: batchLabel, count }))
    .sort((a, b) => b.batch.localeCompare(a.batch, 'id', { numeric: true }))

  if (dryRun) {
    let previewMessage: string | null = null
    const firstOrder = eligible[0]
    if (firstOrder) {
      const rendered = await buildRenderedFollowUpForOrder(context, firstOrder, 0, message)
      previewMessage = rendered.ok ? rendered.message : message
    }
    return ok({
      dry_run: true,
      product_code: product.code,
      product_name: product.name,
      matched_count: matched.length,
      eligible_count: eligible.length,
      invalid_phone_count: invalidPhoneCount,
      skipped_duplicate_phone_count: skippedDuplicatePhoneCount,
      by_batch: byBatch,
      preview_message: previewMessage,
      sample: eligible.slice(0, 5).map((o) => ({
        order_id: o.order_id,
        name: o.name,
        phone: o.phone,
        product_code: o.product_code,
        event_type: o.event_type ?? null,
        batch: o.effective_batch ?? o.batch,
        session: formatFollowUpSessionLabel(o.effective_session ?? o.session ?? ''),
        city: o.effective_city ?? o.city,
        app_status: o.app_status ?? null,
      })),
    })
  }

  if (eligible.length === 0) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Tidak ada penerima yang cocok dengan filter broadcast ini.')
  }

  const broadcastId = crypto.randomUUID()
  const nowIso = context.now.toISOString()
  const expectedStatus =
    paymentStatus === 'paid' ? 'Paid' : paymentStatus === 'unpaid' ? 'Pending' : null

  let enqueuedCount = 0
  for (const o of eligible) {
    await context.db.insertRow(
      'follow_up_queue',
      {
        product_code: productCode,
        order_id: o.order_id,
        slot: 0,
        priority: 30,
        trigger_source: 'broadcast',
        broadcast_id: broadcastId,
        broadcast_title: title || null,
        expected_order_status: expectedStatus,
        custom_message: message,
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
    broadcast_id: broadcastId,
    product_code: product.code,
    title: title || null,
    enqueued_count: enqueuedCount,
    by_batch: byBatch,
    skipped_duplicate_phone_count: skippedDuplicatePhoneCount,
    invalid_phone_count: invalidPhoneCount,
  })
}
