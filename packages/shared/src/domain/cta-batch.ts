/**
 * Aturan bisnis murni untuk fitur CTA Section (`lp_cta_batches`, `lp_cta_sessions`, `lp_cta_settings`).
 *
 * Output publik:
 *   1. JSON ringan per CTA Section di R2 (`cta/<batch_key>.json`), diperbarui instan saat ubah template/mode/badge/status;
 *   2. Potongan embed 2 baris (`<div data-dv-cta="..."></div>` + `embed.js`) yang 100% pure static CSS di Shadow DOM.
 */

import {
  CTA_DEFAULT_TEMPLATE_KEY,
  CTA_DEFAULT_THEME_MODE,
  normalizeCtaTemplateKey,
  normalizeCtaThemeMode,
  type CtaTemplateKey,
  type CtaThemeMode,
} from './cta-template'

export const CTA_DEFAULT_HEADING = 'Pilih Jadwal yang Tersedia'
export const CTA_DEFAULT_BUTTON_TEXT = 'Daftar Sekarang'
export const CTA_DEFAULT_ACCENT_COLOR = '#16a34a'
export const CTA_MAX_SESSIONS_PER_BATCH = 50

export type CtaBatchStatus = 'active' | 'archived'
export type CtaSessionStatus = 'open' | 'sold_out' | 'hidden'

export type CtaGlobalDefaults = {
  template_key: CtaTemplateKey
  theme_mode: CtaThemeMode
}

export type CtaSessionItem = {
  id: string
  batch_id: string
  sort_order: number
  title: string
  event_date_label: string | null
  event_time_label: string | null
  event_location: string | null
  subtitle: string | null
  price_label: string | null
  original_price_label: string | null
  badge_text: string | null
  button_text: string | null
  checkout_url: string
  is_orderonline?: boolean
  status: CtaSessionStatus
  source_event_id: string | null
  created_at: string
  updated_at: string
}

export type CtaBatchSummary = {
  id: string
  batch_key: string
  advertiser_code: string
  advertiser_name: string | null
  product_code: string | null
  product_name: string | null
  name: string
  heading: string
  subheading: string | null
  default_button_text: string
  accent_color: string
  template_key: CtaTemplateKey
  theme_mode: CtaThemeMode
  status: CtaBatchStatus
  archived_at: string | null
  embed_code: string
  json_url: string
  open_count: number
  sold_out_count: number
  hidden_count: number
  total_sessions: number
  sessions: CtaSessionItem[]
  created_by: string | null
  creator_name: string | null
  updated_at: string
  can_edit: boolean
}

export type CtaPublicSession = {
  id: string
  title: string
  date_label: string | null
  time_label: string | null
  location: string | null
  subtitle: string | null
  badge_text: string | null
  button_text: string
  checkout_url: string
  is_orderonline: boolean
  status: 'open' | 'sold_out'
}

export type CtaPublicPayload = {
  version: 2
  batch_key: string
  status: CtaBatchStatus
  template_key: CtaTemplateKey
  theme_mode: CtaThemeMode
  heading: string
  subheading: string | null
  accent_color: string
  updated_at: string
  sessions: CtaPublicSession[]
}

export type CalendarEventCandidate = {
  id: string
  product_code: string
  product_name: string
  category: string
  event_date: string
  start_time: string
  location: string
  city: string | null
  suggested_title: string
  suggested_date_label: string
  suggested_time_label: string
  suggested_location: string
  suggested_subtitle: string
}

const BATCH_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const CTA_HEX_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const RESERVED_BATCH_KEYS = new Set(['embed', 'data', 'index', '404', 'api'])

export function normalizeCtaBatchKey(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
}

export function validateCtaBatchKey(raw: string): string | null {
  const key = raw.trim().toLowerCase()
  if (key.length < 2 || key.length > 60) return null
  if (!BATCH_KEY_PATTERN.test(key)) return null
  if (RESERVED_BATCH_KEYS.has(key)) return null
  return key
}

export function normalizeCtaAccentColor(input: string | null | undefined, fallback = CTA_DEFAULT_ACCENT_COLOR): string {
  const trimmed = (input ?? '').trim()
  return CTA_HEX_PATTERN.test(trimmed) ? trimmed.toLowerCase() : fallback
}

export function validateCtaCheckoutUrl(raw: string): string | null {
  const value = raw.trim()
  if (value === '' || value.length > 1000) return null
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  return parsed.toString()
}

export function buildCtaR2Key(batchKey: string): string {
  return `cta/${batchKey}.json`
}

export function buildCtaJsonUrl(mediaBaseUrl: string, batchKey: string): string {
  return `${mediaBaseUrl.replace(/\/+$/, '')}/${buildCtaR2Key(batchKey)}`
}

export function buildCtaEmbedScriptUrl(publicBaseUrl: string): string {
  return `${publicBaseUrl.replace(/\/+$/, '')}/cta/embed.js`
}

export function buildCtaEmbedSnippet(
  publicBaseUrl: string,
  batchKey: string,
  options: { sticky?: boolean } = {},
): string {
  const stickyAttr = options.sticky ? ' data-dv-sticky="true"' : ''
  return `<div data-dv-cta="${batchKey}"${stickyAttr}></div>\n<script src="${buildCtaEmbedScriptUrl(publicBaseUrl)}" async></script>`
}

export function composeCtaSessionSubtitle(parts: {
  event_date_label?: string | null
  event_time_label?: string | null
  event_location?: string | null
}): string | null {
  const joined = [parts.event_date_label, parts.event_time_label, parts.event_location]
    .map((v) => (v ?? '').trim())
    .filter((v) => v !== '')
    .join(' • ')
  return joined !== '' ? joined.slice(0, 240) : null
}

export function buildCtaPublicPayload(
  batch: {
    batch_key: string
    status: CtaBatchStatus
    heading: string
    subheading: string | null
    default_button_text: string
    accent_color: string
    template_key?: CtaTemplateKey | null
    theme_mode?: CtaThemeMode | null
  },
  sessions: Array<{
    id: string
    sort_order: number
    title: string
    event_date_label?: string | null
    event_time_label?: string | null
    event_location?: string | null
    subtitle: string | null
    badge_text: string | null
    button_text: string | null
    checkout_url: string
    is_orderonline?: boolean
    status: CtaSessionStatus
  }>,
  updatedAtIso: string,
): CtaPublicPayload {
  const sorted = [...sessions].sort((a, b) => a.sort_order - b.sort_order)
  const visibleSessions: CtaPublicSession[] =
    batch.status === 'archived'
      ? []
      : sorted
          .filter((s) => s.status !== 'hidden')
          .map((s) => ({
            id: s.id,
            title: s.title,
            date_label: (s.event_date_label ?? '').trim() || null,
            time_label: (s.event_time_label ?? '').trim() || null,
            location: (s.event_location ?? '').trim() || null,
            subtitle: s.subtitle,
            badge_text: s.badge_text,
            button_text: (s.button_text ?? '').trim() || batch.default_button_text,
            checkout_url: s.checkout_url,
            is_orderonline: s.is_orderonline === true,
            status: s.status === 'sold_out' ? 'sold_out' : 'open',
          }))

  return {
    version: 2,
    batch_key: batch.batch_key,
    status: batch.status,
    template_key: normalizeCtaTemplateKey(batch.template_key, CTA_DEFAULT_TEMPLATE_KEY),
    theme_mode: normalizeCtaThemeMode(batch.theme_mode, CTA_DEFAULT_THEME_MODE),
    heading: batch.heading,
    subheading: batch.subheading,
    accent_color: normalizeCtaAccentColor(batch.accent_color),
    updated_at: updatedAtIso,
    sessions: visibleSessions,
  }
}

const ID_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const
const ID_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const

/** Format tanggal YYYY-MM-DD menjadi label Indonesia singkat (mis. `Sabtu, 20 Des 2026`). */
export function formatIndonesianDate(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim())
  if (!match) return ymd
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  const dayName = ID_DAYS[date.getUTCDay()] ?? ''
  const monthName = ID_MONTHS[month - 1] ?? ''
  return `${dayName}, ${day} ${monthName} ${year}`
}

const TZ_OFFSETS_MS: Record<'WIB' | 'WITA' | 'WIT', number> = {
  WIB: 7 * 60 * 60 * 1000,
  WITA: 8 * 60 * 60 * 1000,
  WIT: 9 * 60 * 60 * 1000,
}

function normalizeEventTimeZone(raw?: string | null): 'WIB' | 'WITA' | 'WIT' {
  const upper = (raw ?? '').trim().toUpperCase()
  if (upper === 'WITA' || upper === 'WIT') return upper
  return 'WIB'
}

/**
 * Pastikan jadwal kalender event masih di masa depan (belum lewat) berdasarkan zona waktu acara (WIB/WITA/WIT).
 */
export function isUpcomingCalendarEventWib(
  eventDate: string,
  startTime: string,
  now: Date,
  timeZone?: string | null,
): boolean {
  const dateStr = eventDate.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false

  const offsetMs = TZ_OFFSETS_MS[normalizeEventTimeZone(timeZone)]
  const local = new Date(now.getTime() + offsetMs)
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const nowYmd = `${local.getUTCFullYear()}-${pad2(local.getUTCMonth() + 1)}-${pad2(local.getUTCDate())}`
  const nowHms = `${pad2(local.getUTCHours())}:${pad2(local.getUTCMinutes())}:${pad2(local.getUTCSeconds())}`

  if (dateStr > nowYmd) return true
  if (dateStr < nowYmd) return false

  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(startTime.trim())
  if (!timeMatch) return false
  const eventHms = `${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3] ?? '00'}`
  return eventHms > nowHms
}

/** Konversi baris `event_calendar` menjadi draf terstruktur (Judul, Tanggal, Jam, Lokasi). */
export function formatCalendarEventToCtaDraft(event: {
  category: string
  event_date: string
  start_time: string
  time_zone?: string | null
  location: string
  city: string | null
  product_name?: string
}): {
  suggested_title: string
  suggested_date_label: string
  suggested_time_label: string
  suggested_location: string
  suggested_subtitle: string
} {
  const dateLabel = formatIndonesianDate(event.event_date)
  const tz = normalizeEventTimeZone(event.time_zone)
  const timeLabel = `${event.start_time.slice(0, 5)} ${tz}`
  const cityClean = event.city?.trim() ?? ''
  const locClean = event.location.trim()
  const locationParts = [locClean, cityClean].filter((part) => part !== '')
  const locationLabel = locationParts.join(', ')
  const title = cityClean ? `${event.category} ${cityClean}` : event.category
  return {
    suggested_title: title,
    suggested_date_label: dateLabel,
    suggested_time_label: timeLabel,
    suggested_location: locationLabel,
    suggested_subtitle: [dateLabel, timeLabel, locationLabel].filter(Boolean).join(' • '),
  }
}
