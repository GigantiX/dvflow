import type {
  CalendarEventCandidate,
  CtaBatchSummary,
  CtaGlobalDefaults,
  CtaSessionStatus,
  CtaTemplateKey,
  CtaThemeMode,
  LandingPageDetail,
  LandingPageSummary,
  LpImageConfig,
  LpMediaAsset,
  LpMode,
} from '@dvflow/shared'
import { authorizedRequest, authorizedUpload } from '../../lib/session'

export type LpMediaItem = LpMediaAsset & { can_delete: boolean }

export type LpUploaderSummary = {
  id: string
  display_name: string
  username: string
  count: number
}

export type LpAdvertiserOption = {
  id: string
  code: string
  name: string
  active: boolean
}

export type LpProductOption = {
  id?: string
  code: string
  name: string
  active?: boolean
}

export type LpCtaBatchOption = {
  id: string
  batch_key: string
  advertiser_code: string
  product_code?: string | null
  name: string
  status: 'active' | 'archived'
}

export type LpPagesResponse = {
  pages: LandingPageSummary[]
  counts: { active: number; archived: number }
  categories: string[]
  advertisers: LpAdvertiserOption[]
  products?: LpProductOption[]
  cta_batches: LpCtaBatchOption[]
  locked_advertiser_code: string | null
  can_manage_all: boolean
  public_base_url: string
  media_base_url: string
}

export type LpPageDetailResponse = {
  page: LandingPageDetail
  media_assets: LpMediaAsset[]
  advertisers: LpAdvertiserOption[]
  products?: LpProductOption[]
  cta_batches: LpCtaBatchOption[]
  locked_advertiser_code: string | null
}

export type LpMediaListResponse = {
  items: LpMediaItem[]
  total: number
  page: number
  page_size: number
  uploaders: LpUploaderSummary[]
  can_manage_all: boolean
  media_base_url: string
}

export type LpSavePayload = {
  advertiser_code: string
  product_code?: string | null
  slug: string
  title: string
  category: string | null
  mode: LpMode
  pixel_code: string | null
  html_content?: string | null
  image_config?: LpImageConfig | null
  cta_batch_id?: string | null
  cta_sticky_enabled?: boolean
  publish?: boolean
}

export type CtaBatchesResponse = {
  batches: CtaBatchSummary[]
  defaults: CtaGlobalDefaults
  advertisers: LpAdvertiserOption[]
  products?: LpProductOption[]
  locked_advertiser_code: string | null
  can_manage_all: boolean
  public_base_url: string
  media_base_url: string
}

export type CtaCalendarCheckResponse = {
  advertiser_code: string | null
  scoped_product_code?: string | null
  assigned_product_codes: string[]
  matched_events: CalendarEventCandidate[]
  other_events: CalendarEventCandidate[]
}

export type CtaSessionDraftInput = {
  title: string
  event_date_label?: string | null
  event_time_label?: string | null
  event_location?: string | null
  subtitle?: string | null
  badge_text?: string | null
  button_text?: string | null
  checkout_url: string
  is_orderonline?: boolean
  status: CtaSessionStatus
  source_event_id?: string | null
}

export type CtaBatchSavePayload = {
  advertiser_code: string
  product_code?: string | null
  name: string
  batch_key: string
  heading: string
  subheading?: string | null
  default_button_text: string
  accent_color: string
  template_key: CtaTemplateKey
  theme_mode: CtaThemeMode
  sessions: CtaSessionDraftInput[]
}

export function fetchLpPages(filters: {
  search?: string
  category?: string
  advertiser_code?: string
  product_code?: string
  mode?: string
  status?: string
  created_by?: string
}): Promise<LpPagesResponse> {
  const params = new URLSearchParams()
  if (filters.search) params.set('search', filters.search)
  if (filters.category) params.set('category', filters.category)
  if (filters.advertiser_code) params.set('advertiser_code', filters.advertiser_code)
  if (filters.product_code) params.set('product_code', filters.product_code)
  if (filters.mode) params.set('mode', filters.mode)
  if (filters.status) params.set('status', filters.status)
  if (filters.created_by && filters.created_by !== 'all') params.set('created_by', filters.created_by)
  const qs = params.toString()
  return authorizedRequest<LpPagesResponse>(`/api/lp/pages${qs ? `?${qs}` : ''}`)
}

export function fetchLpDetail(id: string): Promise<LpPageDetailResponse> {
  return authorizedRequest<LpPageDetailResponse>(`/api/lp/pages/${id}`)
}

export function createLp(payload: LpSavePayload): Promise<{ page: LandingPageDetail }> {
  return authorizedRequest<{ page: LandingPageDetail }>('/api/lp/pages', { method: 'POST', body: payload })
}

export function updateLp(id: string, payload: LpSavePayload): Promise<{ page: LandingPageDetail }> {
  return authorizedRequest<{ page: LandingPageDetail }>(`/api/lp/pages/${id}`, { method: 'PATCH', body: payload })
}

export function publishLp(id: string): Promise<{ page: LandingPageDetail }> {
  return authorizedRequest<{ page: LandingPageDetail }>(`/api/lp/pages/${id}/publish`, { method: 'POST' })
}

export function unpublishLp(id: string): Promise<{ page: LandingPageDetail }> {
  return authorizedRequest<{ page: LandingPageDetail }>(`/api/lp/pages/${id}/unpublish`, { method: 'POST' })
}

export function archiveLp(id: string): Promise<{ page: LandingPageDetail }> {
  return authorizedRequest<{ page: LandingPageDetail }>(`/api/lp/pages/${id}/archive`, { method: 'POST' })
}

export function restoreLp(id: string): Promise<{ page: LandingPageDetail }> {
  return authorizedRequest<{ page: LandingPageDetail }>(`/api/lp/pages/${id}/restore`, { method: 'POST' })
}

export function duplicateLp(id: string): Promise<{ page: LandingPageDetail }> {
  return authorizedRequest<{ page: LandingPageDetail }>(`/api/lp/pages/${id}/duplicate`, { method: 'POST' })
}

export function deleteLp(id: string): Promise<{ deleted: boolean; id: string }> {
  return authorizedRequest<{ deleted: boolean; id: string }>(`/api/lp/pages/${id}`, { method: 'DELETE' })
}

export function fetchCtaBatches(filters: {
  status?: string
  advertiser_code?: string
  product_code?: string
  search?: string
}): Promise<CtaBatchesResponse> {
  const params = new URLSearchParams()
  if (filters.status) params.set('status', filters.status)
  if (filters.advertiser_code) params.set('advertiser_code', filters.advertiser_code)
  if (filters.product_code) params.set('product_code', filters.product_code)
  if (filters.search) params.set('search', filters.search)
  const qs = params.toString()
  return authorizedRequest<CtaBatchesResponse>(`/api/lp/cta-batches${qs ? `?${qs}` : ''}`)
}

export function checkCtaCalendarEvents(
  advertiserCode?: string,
  productCode?: string,
): Promise<CtaCalendarCheckResponse> {
  const params = new URLSearchParams()
  if (advertiserCode) params.set('advertiser_code', advertiserCode)
  if (productCode) params.set('product_code', productCode)
  const qs = params.toString()
  return authorizedRequest<CtaCalendarCheckResponse>(`/api/lp/cta-batches/calendar-events${qs ? `?${qs}` : ''}`)
}

export function createCtaBatch(payload: CtaBatchSavePayload): Promise<{ batch: CtaBatchSummary; synced_to_r2: boolean }> {
  return authorizedRequest<{ batch: CtaBatchSummary; synced_to_r2: boolean }>('/api/lp/cta-batches', {
    method: 'POST',
    body: payload,
  })
}

export function updateCtaBatch(
  id: string,
  payload: CtaBatchSavePayload,
): Promise<{ batch: CtaBatchSummary; synced_to_r2: boolean }> {
  return authorizedRequest<{ batch: CtaBatchSummary; synced_to_r2: boolean }>(`/api/lp/cta-batches/${id}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function saveCtaDefaults(payload: {
  default_template_key: CtaTemplateKey
  default_theme_mode: CtaThemeMode
}): Promise<{ defaults: CtaGlobalDefaults }> {
  return authorizedRequest<{ defaults: CtaGlobalDefaults }>('/api/lp/cta-settings', {
    method: 'PATCH',
    body: payload,
  })
}

export function updateCtaBatchAppearance(
  id: string,
  payload: { template_key?: CtaTemplateKey; theme_mode?: CtaThemeMode; accent_color?: string },
): Promise<{ batch: CtaBatchSummary; synced_to_r2: boolean }> {
  return authorizedRequest<{ batch: CtaBatchSummary; synced_to_r2: boolean }>(`/api/lp/cta-batches/${id}/appearance`, {
    method: 'PATCH',
    body: payload,
  })
}

export function toggleCtaSessionStatus(
  batchId: string,
  sessionId: string,
  status: CtaSessionStatus,
): Promise<{ batch: CtaBatchSummary; synced_to_r2: boolean }> {
  return authorizedRequest<{ batch: CtaBatchSummary; synced_to_r2: boolean }>(
    `/api/lp/cta-batches/${batchId}/sessions/${sessionId}/status`,
    { method: 'PATCH', body: { status } },
  )
}

export function updateCtaSessionBadge(
  batchId: string,
  sessionId: string,
  badgeText: string | null,
): Promise<{ batch: CtaBatchSummary; synced_to_r2: boolean }> {
  return authorizedRequest<{ batch: CtaBatchSummary; synced_to_r2: boolean }>(
    `/api/lp/cta-batches/${batchId}/sessions/${sessionId}/status`,
    { method: 'PATCH', body: { badge_text: badgeText ?? '' } },
  )
}

export function archiveCtaBatch(id: string): Promise<{ batch: CtaBatchSummary; synced_to_r2: boolean }> {
  return authorizedRequest<{ batch: CtaBatchSummary; synced_to_r2: boolean }>(`/api/lp/cta-batches/${id}/archive`, {
    method: 'POST',
  })
}

export function restoreCtaBatch(id: string): Promise<{ batch: CtaBatchSummary; synced_to_r2: boolean }> {
  return authorizedRequest<{ batch: CtaBatchSummary; synced_to_r2: boolean }>(`/api/lp/cta-batches/${id}/restore`, {
    method: 'POST',
  })
}

export function deleteCtaBatch(id: string): Promise<{ deleted: boolean; id: string }> {
  return authorizedRequest<{ deleted: boolean; id: string }>(`/api/lp/cta-batches/${id}`, { method: 'DELETE' })
}

export function fetchLpMedia(filters: {
  uploaded_by?: string
  search?: string
  page?: number
  page_size?: number
}): Promise<LpMediaListResponse> {
  const params = new URLSearchParams()
  if (filters.uploaded_by) params.set('uploaded_by', filters.uploaded_by)
  if (filters.search) params.set('search', filters.search)
  if (filters.page) params.set('page', String(filters.page))
  if (filters.page_size) params.set('page_size', String(filters.page_size))
  const qs = params.toString()
  return authorizedRequest<LpMediaListResponse>(`/api/lp/media${qs ? `?${qs}` : ''}`)
}

export async function uploadLpMediaFile(
  file: File,
  title?: string,
  precomputedDims?: { width: number; height: number } | null,
): Promise<{ asset: LpMediaItem; deduplicated: boolean }> {
  const form = new FormData()
  form.append('file', file)
  if (title && title.trim() !== '') form.append('title', title.trim())
  const dims = precomputedDims ?? (await readImageDimensions(file))
  if (dims) {
    form.append('width', String(dims.width))
    form.append('height', String(dims.height))
  }
  return authorizedUpload<{ asset: LpMediaItem; deduplicated: boolean }>('/api/lp/media', form)
}

export function renameLpMedia(id: string, title: string): Promise<{ asset: LpMediaItem }> {
  return authorizedRequest<{ asset: LpMediaItem }>(`/api/lp/media/${id}`, { method: 'PATCH', body: { title } })
}

export function deleteLpMedia(id: string): Promise<{ deleted: boolean; id: string; affected_lp_count?: number }> {
  return authorizedRequest<{ deleted: boolean; id: string; affected_lp_count?: number }>(`/api/lp/media/${id}`, {
    method: 'DELETE',
  })
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function formatMediaType(contentType?: string | null, filenameOrKey?: string | null): string {
  const extMatch = (filenameOrKey ?? '').trim().toLowerCase().match(/\.([a-z0-9]+)$/)
  const ext = extMatch?.[1] ?? ''
  const normalizedType = (contentType ?? '').trim().toLowerCase()
  if (normalizedType === 'image/jpeg') {
    return ext === 'jpg' ? 'JPG' : 'JPEG'
  }
  if (normalizedType === 'image/png') return 'PNG'
  if (normalizedType === 'image/webp') return 'WEBP'
  if (normalizedType === 'image/gif') return 'GIF'
  if (normalizedType === 'image/avif') return 'AVIF'
  if (normalizedType.startsWith('image/')) {
    return normalizedType.slice('image/'.length).toUpperCase()
  }
  if (ext !== '') return ext.toUpperCase()
  return 'IMG'
}

async function readImageDimensions(file: File): Promise<{ width: number; height: number } | null> {
  if (typeof window === 'undefined' || typeof URL.createObjectURL !== 'function') return null
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null)
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(null)
    }
    img.src = objectUrl
  })
}
