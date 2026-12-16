import { describe, expect, it } from 'vitest'
import {
  buildFinalLandingPageHtml,
  buildLpMediaUrl,
  buildLpPublicUrl,
  buildLpRepoFilePath,
  buildMetaPixelHeadSnippet,
  detectImageType,
  injectPixelIntoHtml,
  normalizeLpCategory,
  normalizeLpHexColor,
  normalizeLpMaxWidth,
  normalizeLpSlug,
  parseLpMetaPixelConfig,
  parseMetaPixelIdsInput,
  renderImageLandingPageHtml,
  serializeLpMetaPixelConfig,
  validateLpSlug,
} from '../src/domain/landing-page'

describe('landing-page domain helpers', () => {
  it('menormalisasi dan memvalidasi slug dengan reserved guard', () => {
    expect(normalizeLpSlug('  Kelas Shopee Jakarta! #1  ')).toBe('kelas-shopee-jakarta-1')
    expect(validateLpSlug('shopee-jakarta')).toBe('shopee-jakarta')
    expect(validateLpSlug('SHOPEE-01')).toBe('shopee-01')
    expect(validateLpSlug('a')).toBeNull()
    expect(validateLpSlug('shopee_jakarta')).toBeNull()
    expect(validateLpSlug('index')).toBeNull()
    expect(validateLpSlug('404')).toBeNull()
    expect(validateLpSlug('cdn-cgi')).toBeNull()
  })

  it('membangun URL publik, URL media, dan path repo dengan format kodepengiklan/slug', () => {
    expect(buildLpPublicUrl('https://lp.divination.my.id/', '01', 'shopee-jakarta')).toBe(
      'https://lp.divination.my.id/01/shopee-jakarta',
    )
    expect(buildLpMediaUrl('https://media.divination.my.id/', '/media/abc.webp')).toBe(
      'https://media.divination.my.id/media/abc.webp',
    )
    expect(buildLpRepoFilePath('01', 'shopee-jakarta')).toBe('public/01/shopee-jakarta/index.html')
  })

  it('menormalisasi kategori bebas, warna hex, dan max width', () => {
    expect(normalizeLpCategory('   Shopee   Jakarta  ')).toBe('Shopee Jakarta')
    expect(normalizeLpCategory('   ')).toBeNull()
    expect(normalizeLpHexColor('#0F172A')).toBe('#0f172a')
    expect(normalizeLpHexColor('red; background:url(x)')).toBe('#ffffff')
    expect(normalizeLpMaxWidth(200)).toBe(360)
    expect(normalizeLpMaxWidth(2000)).toBe(1440)
    expect(normalizeLpMaxWidth(720)).toBe(720)
  })

  it('mendeteksi magic bytes gambar raster dan menolak file non-gambar/SVG', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0])
    const avif = new Uint8Array([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66])
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')

    expect(detectImageType(jpeg)).toEqual({ contentType: 'image/jpeg', extension: 'jpg' })
    expect(detectImageType(png)).toEqual({ contentType: 'image/png', extension: 'png' })
    expect(detectImageType(webp)).toEqual({ contentType: 'image/webp', extension: 'webp' })
    expect(detectImageType(gif)).toEqual({ contentType: 'image/gif', extension: 'gif' })
    expect(detectImageType(avif)).toEqual({ contentType: 'image/avif', extension: 'avif' })
    expect(detectImageType(svg)).toBeNull()
  })

  it('menyisipkan tracking pixel ke dokumen HTML Code sebelum </head>', () => {
    const html = '<!doctype html><html><head><title>Promo</title></head><body><h1>Hi</h1></body></html>'
    const pixel = '<script>fbq("track","PageView")</script>'
    const result = injectPixelIntoHtml(html, pixel)
    expect(result).toContain('<!-- lp:pixel:start -->')
    expect(result).toContain(pixel)
    expect(result.indexOf(pixel)).toBeLessThan(result.indexOf('</head>'))
  })

  it('merakit HTML LP Gambar sesuai urutan R2 + menyisipkan pixel di <head>', () => {
    const html = renderImageLandingPageHtml(
      {
        title: 'Kelas Shopee <Jakarta>',
        pixelCode: '<script>fbq("init","123")</script>',
        imageConfig: {
          max_width: 600,
          bg_color: '#111111',
          meta_description: 'Belajar jualan di Shopee',
          items: [
            { media_id: 'm1', r2_key: 'media/first.webp', alt: 'Hero Banner' },
            { media_id: 'm2', r2_key: 'media/second.png', alt: 'Testimoni' },
          ],
        },
      },
      'https://media.divination.my.id',
    )

    expect(html).toContain('<title>Kelas Shopee &lt;Jakarta&gt;</title>')
    expect(html).toContain('max-width: 600px;')
    expect(html).toContain('background: #111111;')
    expect(html).toContain('fbq("init","123")')
    expect(html).toContain(
      '<img src="https://media.divination.my.id/media/first.webp" alt="Hero Banner" loading="eager" fetchpriority="high" decoding="async" />',
    )
    expect(html).toContain(
      '<img src="https://media.divination.my.id/media/second.png" alt="Testimoni" loading="lazy" decoding="async" />',
    )
    expect(html.indexOf('media/first.webp')).toBeLessThan(html.indexOf('media/second.png'))
  })

  it('buildFinalLandingPageHtml mendukung kedua mode (html & image) dengan pixel', () => {
    const htmlOut = buildFinalLandingPageHtml(
      {
        mode: 'html',
        title: 'Test HTML',
        htmlContent: '<html><head></head><body>OK</body></html>',
        pixelCode: '<script>ttq.page()</script>',
      },
      'https://media.divination.my.id',
    )
    expect(htmlOut).toContain('ttq.page()')
    expect(htmlOut).toContain('<body>OK</body>')
  })

  it('merakit base code Meta Facebook Pixel otomatis dari ID saja + 2 grup event terpisah (Page & Button CTA)', () => {
    expect(parseMetaPixelIdsInput('123456789012345, 987654321098765, abc')).toEqual({
      ids: ['123456789012345', '987654321098765'],
      invalid: ['abc'],
    })

    const serializedWithEvents = serializeLpMetaPixelConfig(
      ['123456789012345', '987654321098765'],
      ['PageView'],
      ['InitiateCheckout', 'AddToCart'],
    )
    expect(serializedWithEvents).toBeTruthy()
    const parsed = parseLpMetaPixelConfig(serializedWithEvents)
    expect(parsed).toEqual({
      provider: 'meta',
      pixel_ids: ['123456789012345', '987654321098765'],
      page_events: ['PageView'],
      cta_events: ['InitiateCheckout', 'AddToCart'],
    })

    const snippet = buildMetaPixelHeadSnippet(parsed!)
    expect(snippet).toContain('https://connect.facebook.net/en_US/fbevents.js')
    expect(snippet).toContain("fbq('init', '123456789012345');")
    expect(snippet).toContain("fbq('init', '987654321098765');")
    expect(snippet).toContain("fbq('track', 'PageView');")
    expect(snippet).toContain('ev=PageView&noscript=1')
    expect(snippet).toContain('dv-cta-click')
    expect(snippet).toContain('["InitiateCheckout","AddToCart"]')

    // Kedua grup event dikosongi -> tetap init base code tanpa fbq('track', ...) dan tanpa listener CTA
    const serializedNoEvents = serializeLpMetaPixelConfig(['123456789012345'], [], [])
    const htmlNoEvents = buildFinalLandingPageHtml(
      {
        mode: 'html',
        title: 'Test Meta Init Only',
        htmlContent: '<html><head></head><body><button>Custom CTA</button></body></html>',
        pixelCode: serializedNoEvents,
      },
      'https://media.divination.my.id',
    )
    expect(htmlNoEvents).toContain("fbq('init', '123456789012345');")
    expect(htmlNoEvents).not.toContain("fbq('track'")
    expect(htmlNoEvents).not.toContain('dv-cta-click')
    expect(htmlNoEvents).not.toContain('data-dv-cta')
    expect(htmlNoEvents).toContain('<button>Custom CTA</button>')
  })
})
