import { authorizedRequest } from './session'

/**
 * Klien Follow Up WhatsApp (F1-F6 — Manual & Fonnte Gateway).
 */
export type FollowUpOrderInfo = {
  order_id: string
  name: string | null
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

export type FollowUpDispatchItem = {
  id: string
  slot: number
  status: 'sent' | 'failed'
  fonnte_message_id: string | null
  error: string | null
  sent_by_name: string | null
  created_at: string
}

export type FollowUpContextDevice = {
  id: string
  label: string
  scope_type: 'global' | 'product' | 'advertiser'
  device_number: string | null
  device_status: string | null
}

export type FollowUpContext = {
  order: FollowUpOrderInfo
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
  product: { code: string; name: string }
  event_types: Array<{ id: string; code: string; name: string; kind: string; active: boolean }>
  advertisers?: FollowUpAdvertiserOption[]
  locked_advertiser_code?: string | null
  selected_advertiser_code?: string | null
  templates: FollowUpTemplateRow[]
  default_templates?: FollowUpTemplateRow[]
}

export type WaFuDeviceItem = {
  id: string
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
  device: { id: string; label: string; device_number: string | null }
}> {
  return authorizedRequest(`/api/orders/${encodeURIComponent(orderId)}/follow-up/send`, {
    method: 'POST',
    body: payload,
  })
}

export function fetchFollowUpSummaries(orderIds: readonly string[]): Promise<{ orders: FollowUpSummary[] }> {
  const ids = orderIds.map((id) => encodeURIComponent(id)).join(',')
  return authorizedRequest<{ orders: FollowUpSummary[] }>(`/api/orders/follow-up-summary?ids=${ids}`)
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
  scope_type: 'global' | 'product' | 'advertiser'
  advertiser_code?: string
  product_code?: string
  label: string
  fonnte_token?: string
  is_active?: boolean
}): Promise<{ device: WaFuDeviceItem }> {
  return authorizedRequest<{ device: WaFuDeviceItem }>('/api/follow-up/devices', {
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
