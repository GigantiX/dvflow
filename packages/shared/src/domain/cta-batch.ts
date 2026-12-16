/**
 * Aturan bisnis murni untuk fitur CTA Jadwal Batch (`lp_cta_batches` & `lp_cta_sessions`).
 *
 * Output publik:
 *   1. JSON ringan per batch di R2 (`cta/<batch_key>.json`), diperbarui instan saat toggle Open / Sold Out / Hide;
 *   2. Potongan embed 2 baris (`<div data-dv-cta="..."></div>` + `embed.js`) untuk LP internal maupun eksternal.
 */

export const CTA_DEFAULT_HEADING = 'Pilih Jadwal yang Tersedia'
export const CTA_DEFAULT_BUTTON_TEXT = 'Daftar Sekarang'
export const CTA_DEFAULT_ACCENT_COLOR = '#2563eb'
export const CTA_MAX_SESSIONS_PER_BATCH = 50

export type CtaBatchStatus = 'active' | 'archived'
export type CtaSessionStatus = 'open' | 'sold_out' | 'hidden'

export type CtaSessionItem = {
  id: string
  batch_id: string
  sort_order: number
  title: string
  subtitle: string | null
  price_label: string | null
  original_price_label: string | null
  badge_text: string | null
  button_text: string | null
  checkout_url: string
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
  name: string
  heading: string
  subheading: string | null
  default_button_text: string
  accent_color: string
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
  subtitle: string | null
  price_label: string | null
  original_price_label: string | null
  badge_text: string | null
  button_text: string
  checkout_url: string
  status: 'open' | 'sold_out'
}

export type CtaPublicPayload = {
  version: 1
  batch_key: string
  status: CtaBatchStatus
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

export function buildCtaPublicPayload(
  batch: {
    batch_key: string
    status: CtaBatchStatus
    heading: string
    subheading: string | null
    default_button_text: string
    accent_color: string
  },
  sessions: Array<{
    id: string
    sort_order: number
    title: string
    subtitle: string | null
    price_label: string | null
    original_price_label: string | null
    badge_text: string | null
    button_text: string | null
    checkout_url: string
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
            subtitle: s.subtitle,
            price_label: s.price_label,
            original_price_label: s.original_price_label,
            badge_text: s.badge_text,
            button_text: (s.button_text ?? '').trim() || batch.default_button_text,
            checkout_url: s.checkout_url,
            status: s.status === 'sold_out' ? 'sold_out' : 'open',
          }))

  return {
    version: 1,
    batch_key: batch.batch_key,
    status: batch.status,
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

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

/**
 * Pastikan jadwal kalender event masih di masa depan (belum lewat) berdasarkan waktu WIB (UTC+7).
 * - Tanggal setelah hari ini (WIB) -> valid.
 * - Tanggal hari ini (WIB) -> valid hanya bila jam mulai masih lebih besar dari jam sekarang (WIB).
 * - Tanggal sebelum hari ini (WIB) -> sudah lewat (false).
 */
export function isUpcomingCalendarEventWib(eventDate: string, startTime: string, now: Date): boolean {
  const dateStr = eventDate.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false

  const wib = new Date(now.getTime() + WIB_OFFSET_MS)
  const pad2 = (n: number) => String(n).padStart(2, '0')
  const nowYmd = `${wib.getUTCFullYear()}-${pad2(wib.getUTCMonth() + 1)}-${pad2(wib.getUTCDate())}`
  const nowHms = `${pad2(wib.getUTCHours())}:${pad2(wib.getUTCMinutes())}:${pad2(wib.getUTCSeconds())}`

  if (dateStr > nowYmd) return true
  if (dateStr < nowYmd) return false

  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(startTime.trim())
  if (!timeMatch) return false
  const eventHms = `${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3] ?? '00'}`
  return eventHms > nowHms
}

/** Konversi baris `event_calendar` menjadi draf judul & sub-info jadwal CTA. */
export function formatCalendarEventToCtaDraft(event: {
  category: string
  event_date: string
  start_time: string
  location: string
  city: string | null
  product_name?: string
}): { suggested_title: string; suggested_subtitle: string } {
  const dateLabel = formatIndonesianDate(event.event_date)
  const timeShort = event.start_time.slice(0, 5)
  const placeParts = [event.city?.trim(), event.location.trim()].filter((part): part is string => !!part)
  const place = placeParts.join(' — ')
  const titlePrefix = event.city?.trim() ? `${event.category} ${event.city.trim()}` : event.category
  return {
    suggested_title: `${titlePrefix} — ${dateLabel}`,
    suggested_subtitle: `${timeShort} WIB${place ? ` • ${place}` : ''}`,
  }
}

/**
 * Menghasilkan skrip statis `cta/embed.js` (~3.5 KB, 0 dependency, Shadow DOM terisolasi)
 * yang di-deploy ke `https://lp.divination.my.id/cta/embed.js`.
 */
export function buildCtaEmbedScriptSource(mediaBaseUrl = 'https://media.divination.my.id'): string {
  const base = mediaBaseUrl.replace(/\/+$/, '')
  return `(() => {
  const MEDIA_BASE = ${JSON.stringify(base)};
  const TRACK_PREFIXES = ['utm_', 'fbclid', 'ttclid', 'gclid', 'msclkid'];

  function forwardParams(targetUrl) {
    try {
      const pageParams = new URLSearchParams(window.location.search);
      if (!pageParams.toString()) return targetUrl;
      const dest = new URL(targetUrl);
      pageParams.forEach((val, key) => {
        const low = key.toLowerCase();
        const shouldPass = TRACK_PREFIXES.some((p) => (p.endsWith('_') ? low.startsWith(p) : low === p));
        if (shouldPass && !dest.searchParams.has(key)) dest.searchParams.set(key, val);
      });
      return dest.toString();
    } catch {
      return targetUrl;
    }
  }

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function renderWidget(host, data) {
    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    shadow.textContent = '';
    const accent = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(data.accent_color || '') ? data.accent_color : '#2563eb';
    const style = el('style', null, \`
      :host { display: block; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; }
      .wrap { padding: 20px 16px 28px; max-width: 640px; margin: 0 auto; box-sizing: border-box; }
      .head { text-align: center; margin-bottom: 16px; }
      .head h2 { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 800; color: #0f172a; }
      .head p { margin: 6px 0 0; font-size: 13px; color: #475569; line-height: 1.45; }
      .list { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 14px; padding: 14px 16px; box-shadow: 0 2px 10px rgba(15,23,42,0.04); }
      .card.sold { opacity: 0.68; background: #f8fafc; border-style: dashed; }
      .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
      .title { margin: 0; font-size: 15px; font-weight: 700; color: #0f172a; line-height: 1.35; }
      .badge { flex-shrink: 0; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 999px; background: #eff6ff; color: \${accent}; }
      .badge.sold { background: #fee2e2; color: #b91c1c; }
      .sub { margin: 4px 0 0; font-size: 13px; color: #475569; line-height: 1.4; }
      .price-row { display: flex; align-items: baseline; gap: 8px; margin-top: 8px; }
      .price { font-size: 16px; font-weight: 800; color: #0f172a; }
      .orig { font-size: 12px; color: #94a3b8; text-decoration: line-through; }
      .btn { display: block; width: 100%; margin-top: 12px; padding: 12px 16px; border-radius: 10px; text-align: center; text-decoration: none; font-size: 14px; font-weight: 700; color: #ffffff; background: \${accent}; box-sizing: border-box; transition: opacity .15s ease; }
      .btn:hover { opacity: 0.92; }
      .btn.sold { background: #cbd5e1; color: #475569; cursor: not-allowed; pointer-events: none; }
      .empty { text-align: center; padding: 20px; border-radius: 12px; background: #f8fafc; border: 1px solid #e2e8f0; color: #64748b; font-size: 13px; }
    \`);
    shadow.appendChild(style);

    const wrap = el('section', { class: 'wrap' });
    const head = el('div', { class: 'head' });
    head.appendChild(el('h2', null, data.heading || 'Pilih Jadwal yang Tersedia'));
    if (data.subheading) head.appendChild(el('p', null, data.subheading));
    wrap.appendChild(head);

    const sessions = Array.isArray(data.sessions) ? data.sessions : [];
    if (sessions.length === 0) {
      wrap.appendChild(el('div', { class: 'empty' }, 'Saat ini belum ada jadwal yang dibuka.'));
    } else {
      const list = el('div', { class: 'list' });
      for (const s of sessions) {
        const isSold = s.status === 'sold_out';
        const card = el('article', { class: isSold ? 'card sold' : 'card' });
        const top = el('div', { class: 'top' });
        top.appendChild(el('h3', { class: 'title' }, s.title));
        if (isSold) {
          top.appendChild(el('span', { class: 'badge sold' }, 'SOLD OUT'));
        } else if (s.badge_text) {
          top.appendChild(el('span', { class: 'badge' }, s.badge_text));
        }
        card.appendChild(top);
        if (s.subtitle) card.appendChild(el('p', { class: 'sub' }, s.subtitle));
        if (s.price_label || s.original_price_label) {
          const pr = el('div', { class: 'price-row' });
          if (s.price_label) pr.appendChild(el('span', { class: 'price' }, s.price_label));
          if (s.original_price_label) pr.appendChild(el('span', { class: 'orig' }, s.original_price_label));
          card.appendChild(pr);
        }
        if (isSold) {
          card.appendChild(el('span', { class: 'btn sold', 'aria-disabled': 'true' }, 'Kuota Penuh (Sold Out)'));
        } else {
          card.appendChild(el('a', { class: 'btn', href: forwardParams(s.checkout_url) }, s.button_text || 'Daftar Sekarang'));
        }
        list.appendChild(card);
      }
      wrap.appendChild(list);
    }
    shadow.appendChild(wrap);

    if (host.getAttribute('data-dv-sticky') === 'true' && sessions.some((s) => s.status === 'open')) {
      mountSticky(host, accent);
    }
  }

  function mountSticky(targetHost, accent) {
    if (document.getElementById('dv-cta-sticky-bar')) return;
    const bar = el('div', { id: 'dv-cta-sticky-bar' });
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));background:rgba(255,255,255,0.96);border-top:1px solid #e2e8f0;box-shadow:0 -4px 16px rgba(15,23,42,0.08);display:flex;justify-content:center;';
    const btn = el('button', { type: 'button' }, 'Pilih Jadwal Sekarang');
    btn.style.cssText = 'width:100%;max-width:480px;padding:12px 18px;border:0;border-radius:10px;font-family:system-ui,sans-serif;font-size:15px;font-weight:700;color:#fff;cursor:pointer;background:' + accent + ';';
    btn.addEventListener('click', () => targetHost.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    bar.appendChild(btn);
    document.body.appendChild(bar);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        bar.style.display = visible ? 'none' : 'flex';
      }, { threshold: 0.15 });
      io.observe(targetHost);
    }
  }

  function boot() {
    const nodes = document.querySelectorAll('[data-dv-cta]');
    nodes.forEach((host) => {
      if (host.getAttribute('data-dv-cta-mounted') === '1') return;
      const key = (host.getAttribute('data-dv-cta') || '').trim();
      if (!key) return;
      host.setAttribute('data-dv-cta-mounted', '1');
      const src = host.getAttribute('data-dv-src') || (MEDIA_BASE + '/cta/' + encodeURIComponent(key) + '.json');
      fetch(src)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => { if (data) renderWidget(host, data); })
        .catch(() => {});
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
`
}
