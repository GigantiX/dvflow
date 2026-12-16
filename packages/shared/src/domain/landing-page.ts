/**
 * Aturan bisnis murni untuk fitur Landing Page (`lp.divination.my.id/<kodepengiklan>/<slug>`)
 * & Galeri Media R2 (`cdn.divination.my.id`).
 *
 * Tanpa dependensi runtime / I/O agar dapat dipakai identik di backend API, frontend preview,
 * dan unit test.
 */

import { buildCtaEmbedSnippet } from './cta-batch'

export const LP_MAX_IMAGE_BYTES = 10 * 1024 * 1024 // 10 MB
export const LP_MAX_HTML_BYTES = 1024 * 1024 // 1 MB
export const LP_MAX_PIXEL_BYTES = 32 * 1024 // 32 KB
export const LP_MAX_IMAGE_ITEMS = 60
export const LP_DEFAULT_MAX_WIDTH = 640
export const LP_DEFAULT_BG_COLOR = '#ffffff'

export const LP_ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
] as const

export type LpImageContentType = (typeof LP_ALLOWED_IMAGE_TYPES)[number]
export type LpMode = 'html' | 'image'
export type LpStatus = 'draft' | 'published' | 'archived'

export const LP_META_PIXEL_EVENTS = [
  { key: 'PageView', label: 'PageView' },
  { key: 'AddToCart', label: 'Add to Cart' },
  { key: 'InitiateCheckout', label: 'Initiate Checkout' },
  { key: 'AddPaymentInfo', label: 'Add Payment Info' },
  { key: 'Purchase', label: 'Purchase' },
] as const

export type LpMetaPixelEvent = (typeof LP_META_PIXEL_EVENTS)[number]['key']

export type LpMetaPixelConfig = {
  provider: 'meta'
  pixel_ids: string[]
  /** Event yang langsung dipicu saat halaman LP dibuka (mis. PageView). */
  page_events: LpMetaPixelEvent[]
  /** Event yang dipicu saat tombol CTA di LP diklik (mis. InitiateCheckout / AddToCart). */
  cta_events: LpMetaPixelEvent[]
}

const META_PIXEL_ID_PATTERN = /^\d{5,25}$/
const VALID_META_EVENTS = new Set<string>(LP_META_PIXEL_EVENTS.map((e) => e.key))

/**
 * Parsing input Meta Pixel ID (mendukung 1 ID atau beberapa ID dipisah koma/spasi/baris).
 * Hanya menerima angka 5–25 digit agar aman dari XSS / salah tempel kode.
 */
export function parseMetaPixelIdsInput(raw: string): { ids: string[]; invalid: string[] } {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter((t) => t !== '')
  const ids: string[] = []
  const seen = new Set<string>()
  const invalid: string[] = []
  for (const token of tokens) {
    if (!META_PIXEL_ID_PATTERN.test(token)) {
      invalid.push(token)
      continue
    }
    if (!seen.has(token)) {
      seen.add(token)
      ids.push(token)
    }
  }
  return { ids, invalid }
}

function sanitizeMetaEvents(raw: unknown): LpMetaPixelEvent[] {
  if (!Array.isArray(raw)) return []
  return Array.from(
    new Set(
      raw.filter((ev): ev is LpMetaPixelEvent => typeof ev === 'string' && VALID_META_EVENTS.has(ev)),
    ),
  )
}

/** Parsing string `pixel_code` tersimpan menjadi konfigurasi Meta Pixel terstruktur (jika cocok). */
export function parseLpMetaPixelConfig(raw: string | null | undefined): LpMetaPixelConfig | null {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '') return null

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      if (parsed && parsed['provider'] === 'meta' && Array.isArray(parsed['pixel_ids'])) {
        const ids = parsed['pixel_ids']
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter((id) => META_PIXEL_ID_PATTERN.test(id))
        const uniqueIds = Array.from(new Set(ids))
        if (uniqueIds.length === 0) return null
        // Kompatibel mundur dengan format lama yang memakai key `events`
        const pageEvents = sanitizeMetaEvents(parsed['page_events'] ?? parsed['events'])
        const ctaEvents = sanitizeMetaEvents(parsed['cta_events'])
        return { provider: 'meta', pixel_ids: uniqueIds, page_events: pageEvents, cta_events: ctaEvents }
      }
    } catch {
      return null
    }
  }

  // Dukungan bila tersimpan langsung sebagai ID angka (mis. "123456789012345")
  const { ids, invalid } = parseMetaPixelIdsInput(trimmed)
  if (ids.length > 0 && invalid.length === 0) {
    return { provider: 'meta', pixel_ids: ids, page_events: [], cta_events: [] }
  }
  return null
}

/** Serialisasi konfigurasi Meta Pixel ke string JSON untuk kolom `landing_pages.pixel_code`. */
export function serializeLpMetaPixelConfig(
  pixelIds: string[],
  pageEvents: LpMetaPixelEvent[],
  ctaEvents: LpMetaPixelEvent[] = [],
): string | null {
  const cleanIds = Array.from(new Set(pixelIds.map((id) => id.trim()).filter((id) => META_PIXEL_ID_PATTERN.test(id))))
  if (cleanIds.length === 0) return null
  return JSON.stringify({
    provider: 'meta',
    pixel_ids: cleanIds,
    page_events: sanitizeMetaEvents(pageEvents),
    cta_events: sanitizeMetaEvents(ctaEvents),
  } satisfies LpMetaPixelConfig)
}

/** Merakit base code resmi Meta (Facebook) Pixel dari daftar Pixel ID, event halaman, & event klik tombol CTA. */
export function buildMetaPixelHeadSnippet(config: LpMetaPixelConfig): string {
  const ids = Array.from(new Set(config.pixel_ids.filter((id) => META_PIXEL_ID_PATTERN.test(id))))
  if (ids.length === 0) return ''
  const pageEvents = sanitizeMetaEvents(config.page_events)
  const ctaEvents = sanitizeMetaEvents(config.cta_events)

  const initLines = ids.map((id) => `fbq('init', '${id}');`).join('\n')
  const pageTrackLines = pageEvents.map((ev) => `fbq('track', '${ev}');`).join('\n')
  const noscriptBlock = pageEvents.includes('PageView')
    ? '\n' +
      ids
        .map(
          (id) =>
            `<noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1" /></noscript>`,
        )
        .join('\n')
    : ''

  const ctaListenerLines =
    ctaEvents.length > 0
      ? [
          `(function(){`,
          `  var evs=${JSON.stringify(ctaEvents)};`,
          `  function fireCta(){if(typeof window.fbq!=='function')return;for(var i=0;i<evs.length;i++)window.fbq('track',evs[i]);}`,
          `  window.addEventListener('dv-cta-click',fireCta);`,
          `  document.addEventListener('click',function(e){`,
          `    var t=e.target&&e.target.closest?e.target.closest('a[href],button,[data-dv-cta-btn]'):null;`,
          `    if(!t||t.hasAttribute('data-dv-no-pixel'))return;`,
          `    if(t.hasAttribute('data-dv-cta-btn')){fireCta();return;}`,
          `    if(t.tagName==='A'){`,
          `      var h=(t.getAttribute('href')||'').trim();`,
          `      if(/^https?:\\/\\//i.test(h))fireCta();`,
          `    }`,
          `  });`,
          `})();`,
        ]
      : []

  return [
    '<!-- Meta Pixel Code -->',
    '<script>',
    "!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?",
    "n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;",
    "n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;",
    "t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,",
    "document,'script','https://connect.facebook.net/en_US/fbevents.js');",
    initLines,
    ...(pageTrackLines ? [pageTrackLines] : []),
    ...ctaListenerLines,
    '</script>' + noscriptBlock,
    '<!-- End Meta Pixel Code -->',
  ].join('\n')
}

/** Mengubah nilai `pixel_code` (JSON Meta Pixel ID atau script legacy) menjadi HTML head snippet siap sisip. */
export function resolveLpPixelHeadSnippet(pixelCode: string | null | undefined): string {
  const trimmed = (pixelCode ?? '').trim()
  if (trimmed === '') return ''
  const metaConfig = parseLpMetaPixelConfig(trimmed)
  if (metaConfig) return buildMetaPixelHeadSnippet(metaConfig)
  return trimmed
}

export type LpImageItem = {
  media_id: string
  r2_key: string
  alt?: string | null
}

export type LpImageConfig = {
  items: LpImageItem[]
  max_width?: number
  bg_color?: string
  meta_description?: string | null
}

export type LpMediaUsageRef = {
  id: string
  title: string
  advertiser_code: string
  slug: string
  status: LpStatus
}

export type LpMediaAsset = {
  id: string
  r2_key: string
  url: string
  sha256: string
  title: string
  original_filename: string
  content_type: LpImageContentType
  size_bytes: number
  width: number | null
  height: number | null
  uploaded_by: string | null
  uploader_name: string | null
  uploader_username: string | null
  usage_count: number
  used_by?: LpMediaUsageRef[]
  created_at: string
}

export type LandingPageSummary = {
  id: string
  advertiser_code: string
  advertiser_name: string | null
  product_code: string | null
  product_name: string | null
  slug: string
  public_url: string
  title: string
  category: string | null
  mode: LpMode
  status: LpStatus
  has_pixel: boolean
  image_count: number
  cta_batch_id: string | null
  cta_batch_key: string | null
  cta_batch_name: string | null
  cta_sticky_enabled: boolean
  last_commit_sha: string | null
  created_by: string | null
  creator_name: string | null
  updated_by: string | null
  published_at: string | null
  archived_at: string | null
  created_at: string
  updated_at: string
  can_edit: boolean
}

export type LandingPageDetail = LandingPageSummary & {
  pixel_code: string | null
  html_content: string | null
  image_config: LpImageConfig | null
  referenced_media_ids: string[]
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const LP_RESERVED_SLUGS = new Set([
  'index',
  '404',
  'api',
  'assets',
  'public',
  'robots',
  'favicon',
  'sitemap',
  'cdn-cgi',
])

export function normalizeLpSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')
}

export function validateLpSlug(raw: string): string | null {
  const slug = raw.trim().toLowerCase()
  if (slug.length < 2 || slug.length > 80) return null
  if (!SLUG_PATTERN.test(slug)) return null
  if (LP_RESERVED_SLUGS.has(slug)) return null
  return slug
}

export function normalizeLpCategory(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null
  const cleaned = raw.trim().replace(/\s+/g, ' ')
  if (cleaned === '') return null
  return cleaned
}

export function isValidLpCategory(category: string | null): boolean {
  return category === null || (category.length >= 1 && category.length <= 60)
}

export function normalizeLpHexColor(input: string | null | undefined, fallback = LP_DEFAULT_BG_COLOR): string {
  const trimmed = (input ?? '').trim()
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed.toLowerCase() : fallback
}

export function normalizeLpMaxWidth(input: unknown, fallback = LP_DEFAULT_MAX_WIDTH): number {
  const numeric = typeof input === 'number' ? input : Number(input)
  if (!Number.isFinite(numeric)) return fallback
  const rounded = Math.round(numeric)
  if (rounded < 360) return 360
  if (rounded > 1440) return 1440
  return rounded
}

export function buildLpPublicUrl(publicBaseUrl: string, advertiserCode: string, slug: string): string {
  const base = publicBaseUrl.replace(/\/+$/, '')
  return `${base}/${advertiserCode}/${slug}`
}

export function buildLpMediaUrl(mediaBaseUrl: string, r2Key: string): string {
  const base = mediaBaseUrl.replace(/\/+$/, '')
  const key = r2Key.replace(/^\/+/, '')
  return `${base}/${key}`
}

export function buildLpRepoFilePath(advertiserCode: string, slug: string): string {
  return `public/${advertiserCode}/${slug}/index.html`
}

export function detectImageType(
  bytes: Uint8Array,
): { contentType: LpImageContentType; extension: string } | null {
  if (bytes.length < 12) return null

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { contentType: 'image/png', extension: 'png' }
  }

  // GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { contentType: 'image/gif', extension: 'gif' }
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { contentType: 'image/webp', extension: 'webp' }
  }

  // AVIF: ....ftyp + brand avif/avis/mif1
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const headerSlice = bytes.subarray(8, Math.min(bytes.length, 32))
    let ascii = ''
    for (let i = 0; i < headerSlice.length; i += 1) {
      ascii += String.fromCharCode(headerSlice[i] as number)
    }
    if (ascii.includes('avif') || ascii.includes('avis')) {
      return { contentType: 'image/avif', extension: 'avif' }
    }
  }

  return null
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * Sisipkan kode tracking pixel (Meta Pixel, TikTok Pixel, GTM, dll.) ke dalam dokumen HTML.
 * Dipakai untuk semua jenis LP (baik mode HTML Code maupun mode LP Gambar).
 */
export function injectPixelIntoHtml(html: string, pixelCode: string | null | undefined): string {
  const snippet = resolveLpPixelHeadSnippet(pixelCode)
  if (snippet === '') return html

  const wrapped = `<!-- lp:pixel:start -->\n${snippet}\n<!-- lp:pixel:end -->`
  const headClose = /<\/head>/i
  if (headClose.test(html)) {
    return html.replace(headClose, `${wrapped}\n</head>`)
  }

  const bodyOpen = /<body\b[^>]*>/i
  if (bodyOpen.test(html)) {
    return html.replace(bodyOpen, (match) => `<head>\n${wrapped}\n</head>\n${match}`)
  }

  const htmlOpen = /<html\b[^>]*>/i
  if (htmlOpen.test(html)) {
    return html.replace(htmlOpen, (match) => `${match}\n<head>\n${wrapped}\n</head>`)
  }

  return `${wrapped}\n${html}`
}

export function injectCtaIntoHtml(
  html: string,
  ctaBatchKey: string | null | undefined,
  publicBaseUrl: string,
  options: { sticky?: boolean } = {},
): string {
  const key = (ctaBatchKey ?? '').trim()
  if (key === '') return html
  // Jika user sudah menempel manual tag data-dv-cta di kode HTML-nya, jangan duplikasi.
  if (/data-dv-cta\s*=/i.test(html)) return html

  const snippet = `<!-- lp:cta:start -->\n${buildCtaEmbedSnippet(publicBaseUrl, key, options)}\n<!-- lp:cta:end -->`
  const bodyClose = /<\/body>/i
  if (bodyClose.test(html)) {
    return html.replace(bodyClose, `${snippet}\n</body>`)
  }
  return `${html}\n${snippet}`
}

/**
 * Merakit kode HTML statis mobile-first dari daftar gambar R2 terpilih.
 * Urutan gambar mengikuti `imageConfig.items` dan link CDN R2 diambil otomatis dari `mediaBaseUrl`.
 */
export function renderImageLandingPageHtml(
  input: {
    title: string
    imageConfig: LpImageConfig
    pixelCode?: string | null
    ctaBatchKey?: string | null
    ctaStickyEnabled?: boolean
    publicBaseUrl?: string
  },
  mediaBaseUrl: string,
): string {
  const maxWidth = normalizeLpMaxWidth(input.imageConfig.max_width)
  const bgColor = normalizeLpHexColor(input.imageConfig.bg_color)
  const title = escapeHtml(input.title.trim() || 'Landing Page')
  const description = (input.imageConfig.meta_description ?? '').trim()
  const metaDescriptionTag =
    description !== '' ? `\n  <meta name="description" content="${escapeHtml(description)}" />` : ''

  const imageTags = input.imageConfig.items
    .map((item, index) => {
      const src = escapeHtml(buildLpMediaUrl(mediaBaseUrl, item.r2_key))
      const alt = escapeHtml((item.alt ?? '').trim())
      const loading = index === 0 ? 'eager' : 'lazy'
      const priority = index === 0 ? ' fetchpriority="high"' : ''
      return `    <img src="${src}" alt="${alt}" loading="${loading}"${priority} decoding="async" />`
    })
    .join('\n')

  const ctaKey = (input.ctaBatchKey ?? '').trim()
  const ctaBlock =
    ctaKey !== ''
      ? `\n    <!-- lp:cta:start -->\n    ${buildCtaEmbedSnippet(input.publicBaseUrl ?? 'https://lp.divination.my.id', ctaKey, { sticky: input.ctaStickyEnabled }).replace('\n', '\n    ')}\n    <!-- lp:cta:end -->`
      : ''

  const baseHtml = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>${metaDescriptionTag}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: ${bgColor}; }
    .lp-stack { width: 100%; max-width: ${maxWidth}px; margin: 0 auto; line-height: 0; }
    .lp-stack img { display: block; width: 100%; height: auto; border: 0; }
  </style>
</head>
<body>
  <main class="lp-stack">
${imageTags}${ctaBlock}
  </main>
</body>
</html>`

  return injectPixelIntoHtml(baseHtml, input.pixelCode)
}

export function buildFinalLandingPageHtml(
  input: {
    mode: LpMode
    title: string
    htmlContent?: string | null
    imageConfig?: LpImageConfig | null
    pixelCode?: string | null
    ctaBatchKey?: string | null
    ctaStickyEnabled?: boolean
    publicBaseUrl?: string
  },
  mediaBaseUrl: string,
): string {
  if (input.mode === 'image') {
    const config = input.imageConfig ?? { items: [] }
    return renderImageLandingPageHtml(
      {
        title: input.title,
        imageConfig: config,
        pixelCode: input.pixelCode,
        ctaBatchKey: input.ctaBatchKey,
        ctaStickyEnabled: input.ctaStickyEnabled,
        publicBaseUrl: input.publicBaseUrl,
      },
      mediaBaseUrl,
    )
  }
  const withPixel = injectPixelIntoHtml(input.htmlContent ?? '', input.pixelCode)
  return injectCtaIntoHtml(withPixel, input.ctaBatchKey, input.publicBaseUrl ?? 'https://lp.divination.my.id', {
    sticky: input.ctaStickyEnabled,
  })
}
