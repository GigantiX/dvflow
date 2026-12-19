import type { FollowUpTemplateValues, OrderOnlineBankAccount } from '@dvflow/shared'
import { authorizedRequest } from './session'

/**
 * Klien Follow Up WhatsApp (F1-F6 — Manual & Fonnte Gateway).
 */
export type FollowUpOrderInfo = {
  order_id: string
  raw_order_id?: string | null
  name: string | null
  email?: string | null
  phone: string | null
  phone_wa: string | null
  product_code: string | null
  product_name: string | null
  advertiser_code?: string | null
  advertiser_name: string | null
  event_type: string | null
  batch: string | null
  session: string | null
  session_raw?: string | null
  city: string | null
  nominal?: string | null
  event_date?: string | null
  date_label?: string | null
  time_label?: string | null
  location?: string | null
  schedule_summary?: string | null
  schedule_found?: boolean
  is_ots: boolean
}

export type WaGatewayProvider = 'fonnte' | 'woowa'

export function formatWaProviderLabel(provider?: string | null): string {
  return provider === 'woowa' ? 'WooWA' : 'Fonnte'
}

export type FollowUpDispatchItem = {
  id: string
  slot: number
  provider?: WaGatewayProvider
  status: 'sent' | 'failed'
  fonnte_message_id: string | null
  error: string | null
  sent_by_name: string | null
  created_at: string
}

export type FollowUpContextDevice = {
  id: string
  provider?: WaGatewayProvider
  label: string
  scope_type: 'global' | 'product' | 'advertiser'
  device_number: string | null
  device_status: string | null
}

export type FollowUpContext = {
  order: FollowUpOrderInfo
  template_values?: FollowUpTemplateValues
  event_type: { code: string; name: string } | null
  templates: Array<{
    slot: number
    label?: string | null
    body: string
    source?: 'advertiser' | 'default'
  }>
  marks: Array<{ slot: number; used_at: string; used_by_name: string | null }>
  dispatches?: FollowUpDispatchItem[]
  fonnte_device?: FollowUpContextDevice | null
  template_updated: { at: string; by: string | null } | null
}

export type FollowUpMark = {
  order_id: string
  slot: number
  used_at: string
  used_by_name: string | null
}

export type FollowUpSummary = {
  order_id: string
  slots: number[]
  used: number[]
  quantity: number
}

export type FollowUpTemplateRow = {
  event_type_id: string
  slot: number
  label?: string | null
  body: string
  updated_at: string
}

export type FollowUpAdvertiserOption = {
  id: string
  code: string
  name: string
}

export type FollowUpTemplateMatrix = {
  master_enabled?: boolean
  product: {
    code: string
    name: string
    bank_accounts?: OrderOnlineBankAccount[]
    fallback_bank_accounts?: OrderOnlineBankAccount[]
  }
  event_types: Array<{ id: string; code: string; name: string; kind: string; active: boolean }>
  advertisers?: FollowUpAdvertiserOption[]
  locked_advertiser_code?: string | null
  selected_advertiser_code?: string | null
  templates: FollowUpTemplateRow[]
  default_templates?: FollowUpTemplateRow[]
}

export type WaFuDeviceItem = {
  id: string
  provider?: WaGatewayProvider
  provider_base_url?: string | null
  scope_type: 'global' | 'product' | 'advertiser'
  advertiser_id: string | null
  advertiser_code: string | null
  advertiser_name: string | null
  product_id: string | null
  product_code: string | null
  product_name: string | null
  label: string
  has_token: boolean
  device_number: string | null
  device_name: string | null
  device_status: string | null
  device_quota: string | null
  device_package: string | null
  device_expired: string | null
  last_error?: string | null
  last_checked_at: string | null
  is_active: boolean
  updated_at: string
  can_edit: boolean
}

export type WaFuDevicesResponse = {
  devices: WaFuDeviceItem[]
  advertisers: FollowUpAdvertiserOption[]
  products: Array<{ id: string; code: string; name: string }>
  locked_advertiser_code: string | null
  can_manage_all: boolean
}

export function fetchFollowUpContext(orderId: string): Promise<FollowUpContext> {
  return authorizedRequest<FollowUpContext>(`/api/orders/${encodeURIComponent(orderId)}/follow-up`)
}

export function markFollowUpSlot(orderId: string, slot: number): Promise<FollowUpMark> {
  return authorizedRequest<FollowUpMark>(`/api/orders/${encodeURIComponent(orderId)}/follow-up`, {
    method: 'POST',
    body: { slot },
    keepalive: true,
  })
}

export function sendFollowUpViaFonnte(
  orderId: string,
  payload: { slot: number; message?: string },
): Promise<{
  sent: boolean
  error: string | null
  dispatch: FollowUpDispatchItem
  mark: FollowUpMark | null
  device: { id: string; provider?: WaGatewayProvider; label: string; device_number: string | null }
}> {
  return authorizedRequest(`/api/orders/${encodeURIComponent(orderId)}/follow-up/send`, {
    method: 'POST',
    body: payload,
  })
}

const SUMMARY_CHUNK_SIZE = 50

export async function fetchFollowUpSummaries(orderIds: readonly string[]): Promise<{ orders: FollowUpSummary[] }> {
  const uniqueIds = [...new Set(orderIds.filter(Boolean))]
  if (uniqueIds.length === 0) return { orders: [] }
  const chunks: string[][] = []
  for (let i = 0; i < uniqueIds.length; i += SUMMARY_CHUNK_SIZE) {
    chunks.push(uniqueIds.slice(i, i + SUMMARY_CHUNK_SIZE))
  }
  const responses = await Promise.all(
    chunks.map((chunk) => {
      const ids = chunk.map((id) => encodeURIComponent(id)).join(',')
      return authorizedRequest<{ orders: FollowUpSummary[] }>(`/api/orders/follow-up-summary?ids=${ids}`)
    }),
  )
  return { orders: responses.flatMap((res) => res.orders ?? []) }
}

export function fetchFollowUpTemplates(productCode: string, advertiserCode?: string): Promise<FollowUpTemplateMatrix> {
  const params = new URLSearchParams({ product: productCode })
  if (advertiserCode && advertiserCode.trim() !== '') {
    params.set('advertiser', advertiserCode.trim())
  }
  return authorizedRequest<FollowUpTemplateMatrix>(`/api/follow-up-templates?${params.toString()}`)
}

export function saveFollowUpTemplates(input: {
  productCode: string
  eventTypeCode: string
  advertiserCode?: string | null
  slots: Record<string, string>
  labels?: Record<string, string>
}): Promise<{ saved: boolean }> {
  return authorizedRequest<{ saved: boolean }>('/api/follow-up-templates', {
    method: 'PUT',
    body: input,
  })
}

export function fetchFollowUpDevices(): Promise<WaFuDevicesResponse> {
  return authorizedRequest<WaFuDevicesResponse>('/api/follow-up/devices')
}

export function saveFollowUpDevice(payload: {
  provider?: WaGatewayProvider
  provider_base_url?: string | null
  scope_type: 'global' | 'product' | 'advertiser'
  advertiser_code?: string
  product_code?: string
  label: string
  device_number?: string | null
  api_token?: string
  fonnte_token?: string
  is_active?: boolean
}): Promise<{
  device: WaFuDeviceItem
  check?: { reachable: boolean; error: string | null; detail: string | null } | null
}> {
  return authorizedRequest('/api/follow-up/devices', {
    method: 'PUT',
    body: payload,
  })
}

export function verifyFollowUpDevice(id: string): Promise<{
  check: { reachable: boolean; error: string | null; detail: string | null }
  device: WaFuDeviceItem
}> {
  return authorizedRequest(`/api/follow-up/devices/${encodeURIComponent(id)}/verify`, { method: 'POST' })
}

export function testSendFollowUpDevice(
  id: string,
  payload: { phone: string; message?: string },
): Promise<{ sent: boolean; message_id: string | null; error: string | null; phone: string }> {
  return authorizedRequest(`/api/follow-up/devices/${encodeURIComponent(id)}/test-send`, {
    method: 'POST',
    body: payload,
  })
}

export function deleteFollowUpDevice(id: string): Promise<{ deleted: boolean; id: string }> {
  return authorizedRequest<{ deleted: boolean; id: string }>(`/api/follow-up/devices/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export type FollowUpQueueProductSummary = {
  product_code: string
  product_name: string
  min_delay_seconds: number
  max_delay_seconds: number
  is_paused: boolean
  next_allowed_at: string | null
  queued_count: number
  processing_count: number
  sent_today_count: number
  failed_count: number
}

export type FollowUpAutoRuleItem = {
  id: string
  product_code: string
  trigger_status: 'Pending' | 'Paid'
  slot: number
  schedule_mode?: 'instant' | 'hours' | 'days'
  schedule_value?: number
  send_time?: string | null
  delay_minutes: number
  is_active: boolean
  cancel_on_paid: boolean
  updated_at: string
}

export type FollowUpQueueItem = {
  id: string
  product_code: string
  order_id: string
  slot: number
  priority: number
  trigger_source: 'auto_paid' | 'auto_pending' | 'bulk' | 'manual' | 'broadcast'
  broadcast_id?: string | null
  broadcast_title?: string | null
  expected_order_status: string | null
  status: 'queued' | 'processing' | 'sent' | 'failed' | 'cancelled'
  scheduled_at: string
  attempts: number
  sent_at: string | null
  last_error: string | null
  created_by_name: string | null
  created_at: string
  customer_name: string | null
  customer_phone: string | null
  order_batch: string | null
  order_session: string
  order_city: string | null
  order_status: string | null
}

export type FollowUpQueueOverview = {
  master_enabled?: boolean
  products: Array<{ code: string; name: string; bank_accounts?: OrderOnlineBankAccount[] }>
  sessions?: Array<{ code: string; name: string }>
  batches?: string[]
  event_types?: string[]
  summary_by_product: FollowUpQueueProductSummary[]
  auto_rules: FollowUpAutoRuleItem[]
  items: FollowUpQueueItem[]
}

export function fetchFollowUpQueue(filters: { product?: string; status?: string } = {}): Promise<FollowUpQueueOverview> {
  const params = new URLSearchParams()
  if (filters.product) params.set('product', filters.product)
  if (filters.status) params.set('status', filters.status)
  const qs = params.toString()
  return authorizedRequest<FollowUpQueueOverview>(`/api/follow-up/queue${qs ? `?${qs}` : ''}`)
}

export function setFollowUpMasterToggle(enabled: boolean): Promise<{ master_enabled: boolean }> {
  return authorizedRequest<{ master_enabled: boolean }>('/api/follow-up/queue/master', {
    method: 'POST',
    body: { enabled },
  })
}

export function saveProductBankAccounts(payload: {
  product_code: string
  bank_accounts: OrderOnlineBankAccount[]
}): Promise<{ product_code: string; bank_accounts: OrderOnlineBankAccount[] }> {
  return authorizedRequest<{ product_code: string; bank_accounts: OrderOnlineBankAccount[] }>(
    '/api/follow-up/bank-accounts',
    {
      method: 'PUT',
      body: payload,
    },
  )
}

export function saveFollowUpQueueSettings(payload: {
  product_code: string
  min_delay_seconds: number
  max_delay_seconds: number
  is_paused: boolean
}): Promise<{ settings: Record<string, unknown> }> {
  return authorizedRequest('/api/follow-up/queue/settings', { method: 'PUT', body: payload })
}

export function saveFollowUpAutoRule(payload: {
  product_code: string
  slot: number
  trigger_status?: 'Pending' | 'Paid'
  schedule_mode?: 'instant' | 'hours' | 'days'
  schedule_value?: number
  send_time?: string | null
  delay_minutes?: number
  is_active: boolean
}): Promise<{ rule: FollowUpAutoRuleItem }> {
  return authorizedRequest('/api/follow-up/auto-rules', { method: 'PUT', body: payload })
}

export function enqueueSingleFollowUp(
  orderId: string,
  payload: { slot: number; message?: string },
): Promise<{ queued: boolean; already_queued: boolean }> {
  return authorizedRequest(`/api/orders/${encodeURIComponent(orderId)}/follow-up/enqueue`, {
    method: 'POST',
    body: payload,
  })
}

export type BulkFollowUpDryRunResult = {
  dry_run: true
  matched_count: number
  eligible_count: number
  invalid_phone_count: number
  skipped_queued_count: number
  skipped_sent_count: number
  sample: Array<{
    order_id: string
    name: string | null
    phone: string | null
    batch: string | null
    session: string
    city: string | null
    app_status: string | null
  }>
}

export type BulkFollowUpCommitResult = {
  dry_run: false
  enqueued_count: number
  skipped_queued_count: number
  skipped_sent_count: number
  invalid_phone_count: number
}

export function bulkEnqueueFollowUp(payload: {
  product_code: string
  slot: number
  app_status?: string
  batch?: string
  session?: string
  city?: string
  skip_already_sent?: boolean
  dry_run?: boolean
}): Promise<BulkFollowUpDryRunResult | BulkFollowUpCommitResult> {
  return authorizedRequest('/api/follow-up/queue/bulk', { method: 'POST', body: payload })
}

export function cancelFollowUpQueueItem(id: string): Promise<{ cancelled: boolean }> {
  return authorizedRequest(`/api/follow-up/queue/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
}

export function retryFollowUpQueueItem(id: string): Promise<{ retried: boolean }> {
  return authorizedRequest(`/api/follow-up/queue/${encodeURIComponent(id)}/retry`, { method: 'POST' })
}

export function cancelProductFollowUpQueue(productCode: string): Promise<{ cancelled: boolean }> {
  return authorizedRequest('/api/follow-up/queue/cancel-product', {
    method: 'POST',
    body: { product_code: productCode },
  })
}

export type BroadcastPaymentStatus = 'paid' | 'unpaid' | 'both'

export type BroadcastBatchCount = {
  batch: string
  count: number
}

export type BroadcastDryRunResult = {
  dry_run: true
  product_code: string
  product_name: string
  matched_count: number
  eligible_count: number
  invalid_phone_count: number
  skipped_duplicate_phone_count: number
  by_batch: BroadcastBatchCount[]
  preview_message: string | null
  sample: Array<{
    order_id: string
    name: string | null
    phone: string | null
    product_code: string | null
    event_type?: string | null
    batch: string | null
    session: string
    city: string | null
    app_status: string | null
  }>
}

export type BroadcastCommitResult = {
  dry_run: false
  broadcast_id: string
  product_code: string
  title: string | null
  enqueued_count: number
  by_batch: BroadcastBatchCount[]
  skipped_duplicate_phone_count: number
  invalid_phone_count: number
}

export function sendFollowUpBroadcast(payload: {
  product_code: string
  batches?: string[]
  sessions?: string[]
  event_types?: string[]
  event_type?: string
  payment_status: BroadcastPaymentStatus
  city?: string
  dedupe_by_phone?: boolean
  title?: string
  message: string
  dry_run?: boolean
}): Promise<BroadcastDryRunResult | BroadcastCommitResult> {
  return authorizedRequest('/api/follow-up/broadcast', {
    method: 'POST',
    body: payload,
  })
}
