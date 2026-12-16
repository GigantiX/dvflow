import { describe, expect, it } from 'vitest'
import {
  buildCtaEmbedScriptSource,
  buildCtaEmbedSnippet,
  buildCtaPublicPayload,
  formatCalendarEventToCtaDraft,
  formatIndonesianDate,
  isUpcomingCalendarEventWib,
  normalizeCtaBatchKey,
  validateCtaBatchKey,
  validateCtaCheckoutUrl,
} from '../src/domain/cta-batch'
import { buildFinalLandingPageHtml } from '../src/domain/landing-page'

describe('CTA Jadwal Batch domain helpers', () => {
  it('validasi batch_key dan checkout_url (hanya https)', () => {
    expect(normalizeCtaBatchKey('Batch 15 — Kelas Shopee!')).toBe('batch-15-kelas-shopee')
    expect(validateCtaBatchKey('shopee-b15')).toBe('shopee-b15')
    expect(validateCtaBatchKey('embed')).toBeNull()
    expect(validateCtaBatchKey('a')).toBeNull()

    expect(validateCtaCheckoutUrl('https://orderonline.id/shopee-jkt')).toBe('https://orderonline.id/shopee-jkt')
    expect(validateCtaCheckoutUrl('http://insecure.com/co')).toBeNull()
    expect(validateCtaCheckoutUrl('javascript:alert(1)')).toBeNull()
  })

  it('menghasilkan payload JSON publik yang menyembunyikan sesi hidden & menjaga sold_out', () => {
    const payload = buildCtaPublicPayload(
      {
        batch_key: 'shopee-b15',
        status: 'active',
        heading: 'Pilih Jadwal',
        subheading: 'Kuota terbatas',
        default_button_text: 'Daftar Sekarang',
        accent_color: '#2563eb',
      },
      [
        {
          id: 's2',
          sort_order: 2,
          title: 'Sesi 2',
          subtitle: null,
          price_label: null,
          original_price_label: null,
          badge_text: null,
          button_text: null,
          checkout_url: 'https://orderonline.id/s2',
          status: 'sold_out',
        },
        {
          id: 's3',
          sort_order: 3,
          title: 'Sesi Hidden',
          subtitle: null,
          price_label: null,
          original_price_label: null,
          badge_text: null,
          button_text: null,
          checkout_url: 'https://orderonline.id/s3',
          status: 'hidden',
        },
        {
          id: 's1',
          sort_order: 1,
          title: 'Sesi 1',
          subtitle: '10:00 WIB',
          price_label: 'Rp 149.000',
          original_price_label: null,
          badge_text: 'Sisa 5',
          button_text: 'Ambil Kursi',
          checkout_url: 'https://orderonline.id/s1',
          status: 'open',
        },
      ],
      '2026-12-16T00:00:00Z',
    )

    expect(payload.sessions.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(payload.sessions[0]?.button_text).toBe('Ambil Kursi')
    expect(payload.sessions[1]?.button_text).toBe('Daftar Sekarang')
    expect(payload.sessions[1]?.status).toBe('sold_out')
  })

  it('format kalender event ke draf jadwal CTA Indonesia', () => {
    expect(formatIndonesianDate('2026-12-20')).toBe('Minggu, 20 Des 2026')
    const draft = formatCalendarEventToCtaDraft({
      category: 'Seminar',
      event_date: '2026-12-20',
      start_time: '10:00:00',
      location: 'Hotel Aston',
      city: 'Solo',
    })
    expect(draft.suggested_title).toBe('Seminar Solo — Minggu, 20 Des 2026')
    expect(draft.suggested_subtitle).toBe('10:00 WIB • Solo — Hotel Aston')
  })

  it('isUpcomingCalendarEventWib hanya meloloskan jadwal masa depan (WIB UTC+7)', () => {
    // 2026-12-16 14:30:00 WIB == 2026-12-16 07:30:00 UTC
    const nowAfternoonWib = new Date('2026-12-16T07:30:00.000Z')
    expect(isUpcomingCalendarEventWib('2026-12-15', '20:00:00', nowAfternoonWib)).toBe(false)
    expect(isUpcomingCalendarEventWib('2026-12-16', '10:00:00', nowAfternoonWib)).toBe(false)
    expect(isUpcomingCalendarEventWib('2026-12-16', '14:30:00', nowAfternoonWib)).toBe(false)
    expect(isUpcomingCalendarEventWib('2026-12-16', '19:00:00', nowAfternoonWib)).toBe(true)
    expect(isUpcomingCalendarEventWib('2026-12-17', '08:00:00', nowAfternoonWib)).toBe(true)

    // Pagi hari 2026-12-16 01:00 WIB == 2026-12-15 18:00 UTC (UTC masih tgl 15, tapi WIB sudah tgl 16!)
    const nowEarlyMorningWib = new Date('2026-12-15T18:00:00.000Z')
    expect(isUpcomingCalendarEventWib('2026-12-15', '23:00:00', nowEarlyMorningWib)).toBe(false)
    expect(isUpcomingCalendarEventWib('2026-12-16', '09:00:00', nowEarlyMorningWib)).toBe(true)
  })

  it('menyisipkan embed CTA otomatis ke LP Gambar dan LP HTML tanpa duplikasi', () => {
    const snippet = buildCtaEmbedSnippet('https://lp.divination.my.id', 'shopee-b15', { sticky: true })
    expect(snippet).toContain('data-dv-cta="shopee-b15"')
    expect(snippet).toContain('data-dv-sticky="true"')

    const imgHtml = buildFinalLandingPageHtml(
      {
        mode: 'image',
        title: 'Promo Shopee',
        imageConfig: { items: [{ media_id: 'm1', r2_key: 'media/a.webp' }] },
        ctaBatchKey: 'shopee-b15',
        ctaStickyEnabled: true,
        publicBaseUrl: 'https://lp.divination.my.id',
      },
      'https://media.divination.my.id',
    )
    expect(imgHtml).toContain('data-dv-cta="shopee-b15"')
    expect(imgHtml).toContain('https://lp.divination.my.id/cta/embed.js')

    const customHtmlWithManualEmbed = '<html><body><div data-dv-cta="shopee-b15"></div></body></html>'
    const out = buildFinalLandingPageHtml(
      {
        mode: 'html',
        title: 'Custom',
        htmlContent: customHtmlWithManualEmbed,
        ctaBatchKey: 'shopee-b15',
        publicBaseUrl: 'https://lp.divination.my.id',
      },
      'https://media.divination.my.id',
    )
    expect(out.match(/data-dv-cta/g)?.length).toBe(1)

    const script = buildCtaEmbedScriptSource('https://media.divination.my.id')
    expect(script).toContain('https://media.divination.my.id')
    expect(script).toContain('SOLD OUT')
  })
})
