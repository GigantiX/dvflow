import { describe, expect, it } from 'vitest'
import {
  buildCtaEmbedSnippet,
  buildCtaPublicPayload,
  formatCalendarEventToCtaDraft,
  formatIndonesianDate,
  isUpcomingCalendarEventWib,
  normalizeCtaBatchKey,
  validateCtaBatchKey,
  validateCtaCheckoutUrl,
} from '../src/domain/cta-batch'
import {
  CTA_TEMPLATES,
  CTA_WIDGET_STATIC_CSS,
  buildCtaEmbedScriptSource,
  normalizeCtaTemplateKey,
  normalizeCtaThemeMode,
  pickCtaButtonTextColor,
} from '../src/domain/cta-template'
import { buildFinalLandingPageHtml } from '../src/domain/landing-page'

describe('CTA Section domain & template helpers', () => {
  it('validasi batch_key dan checkout_url (hanya https)', () => {
    expect(normalizeCtaBatchKey('Batch 15 — Kelas Shopee!')).toBe('batch-15-kelas-shopee')
    expect(validateCtaBatchKey('shopee-b15')).toBe('shopee-b15')
    expect(validateCtaBatchKey('embed')).toBeNull()
    expect(validateCtaBatchKey('a')).toBeNull()

    expect(validateCtaCheckoutUrl('https://orderonline.id/shopee-jkt')).toBe('https://orderonline.id/shopee-jkt')
    expect(validateCtaCheckoutUrl('http://insecure.com/co')).toBeNull()
    expect(validateCtaCheckoutUrl('javascript:alert(1)')).toBeNull()
  })

  it('menyediakan 3 template (card-clean, ticket-pass, milestone), light/dark, & kontras tombol', () => {
    expect(CTA_TEMPLATES.map((t) => t.key)).toEqual(['card-clean', 'ticket-pass', 'milestone'])
    expect(normalizeCtaTemplateKey('ticket-pass')).toBe('ticket-pass')
    expect(normalizeCtaTemplateKey('milestone')).toBe('milestone')
    expect(normalizeCtaTemplateKey('unknown')).toBe('card-clean')
    expect(normalizeCtaThemeMode('dark')).toBe('dark')
    expect(normalizeCtaThemeMode('invalid')).toBe('light')
    expect(pickCtaButtonTextColor('#16a34a')).toBe('#ffffff')
    expect(pickCtaButtonTextColor('#eab308')).toBe('#0f172a')
    expect(CTA_WIDGET_STATIC_CSS).toContain(':host')
    expect(CTA_WIDGET_STATIC_CSS).toContain('.dv-tpl-ticket')
    expect(CTA_WIDGET_STATIC_CSS).toContain('.dv-tpl-milestone')
  })

  it('menghasilkan payload JSON publik v2 dengan template_key, theme_mode, stack tanggal/jam/lokasi tanpa harga', () => {
    const payload = buildCtaPublicPayload(
      {
        batch_key: 'shopee-b15',
        status: 'active',
        template_key: 'ticket-pass',
        theme_mode: 'dark',
        heading: 'Pilih Jadwal',
        subheading: 'Kuota terbatas',
        default_button_text: 'Daftar Sekarang',
        accent_color: '#16a34a',
      },
      [
        {
          id: 's2',
          sort_order: 2,
          title: 'Seminar Bandung',
          event_date_label: 'Minggu, 21 Des 2026',
          event_time_label: '13:00 WIB',
          event_location: 'Hotel Aryaduta, Bandung',
          subtitle: null,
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
          badge_text: null,
          button_text: null,
          checkout_url: 'https://orderonline.id/s3',
          status: 'hidden',
        },
        {
          id: 's1',
          sort_order: 1,
          title: 'Seminar Jakarta',
          event_date_label: 'Sabtu, 20 Des 2026',
          event_time_label: '10:00 WIB',
          event_location: 'Hotel Aston, Jakarta',
          subtitle: null,
          badge_text: 'Sisa 6 Kursi',
          button_text: 'Ambil Kursi',
          checkout_url: 'https://orderonline.id/s1',
          is_orderonline: true,
          status: 'open',
        },
      ],
      '2026-12-16T00:00:00Z',
    )

    expect(payload.version).toBe(2)
    expect(payload.template_key).toBe('ticket-pass')
    expect(payload.theme_mode).toBe('dark')
    expect(payload.sessions.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(payload.sessions[0]?.date_label).toBe('Sabtu, 20 Des 2026')
    expect(payload.sessions[0]?.time_label).toBe('10:00 WIB')
    expect(payload.sessions[0]?.location).toBe('Hotel Aston, Jakarta')
    expect(payload.sessions[0]?.badge_text).toBe('Sisa 6 Kursi')
    expect(payload.sessions[0]?.button_text).toBe('Ambil Kursi')
    expect(payload.sessions[0]?.is_orderonline).toBe(true)
    expect(payload.sessions[1]?.button_text).toBe('Daftar Sekarang')
    expect(payload.sessions[1]?.is_orderonline).toBe(false)
    expect(payload.sessions[1]?.status).toBe('sold_out')
    expect('price_label' in (payload.sessions[0] as Record<string, unknown>)).toBe(false)
  })

  it('format kalender event ke draf jadwal CTA terpisah (Judul, Tanggal, Jam, Lokasi)', () => {
    expect(formatIndonesianDate('2026-12-20')).toBe('Minggu, 20 Des 2026')
    const draft = formatCalendarEventToCtaDraft({
      category: 'Seminar',
      event_date: '2026-12-20',
      start_time: '10:00:00',
      location: 'Hotel Aston',
      city: 'Solo',
    })
    expect(draft.suggested_title).toBe('Seminar Solo')
    expect(draft.suggested_date_label).toBe('Minggu, 20 Des 2026')
    expect(draft.suggested_time_label).toBe('10:00 WIB')
    expect(draft.suggested_location).toBe('Hotel Aston, Solo')
    expect(draft.suggested_subtitle).toBe('Minggu, 20 Des 2026 • 10:00 WIB • Hotel Aston, Solo')
  })

  it('isUpcomingCalendarEventWib hanya meloloskan jadwal masa depan (WIB UTC+7)', () => {
    const nowAfternoonWib = new Date('2026-12-16T07:30:00.000Z')
    expect(isUpcomingCalendarEventWib('2026-12-15', '20:00:00', nowAfternoonWib)).toBe(false)
    expect(isUpcomingCalendarEventWib('2026-12-16', '10:00:00', nowAfternoonWib)).toBe(false)
    expect(isUpcomingCalendarEventWib('2026-12-16', '14:30:00', nowAfternoonWib)).toBe(false)
    expect(isUpcomingCalendarEventWib('2026-12-16', '19:00:00', nowAfternoonWib)).toBe(true)
    expect(isUpcomingCalendarEventWib('2026-12-17', '08:00:00', nowAfternoonWib)).toBe(true)

    const nowEarlyMorningWib = new Date('2026-12-15T18:00:00.000Z')
    expect(isUpcomingCalendarEventWib('2026-12-15', '23:00:00', nowEarlyMorningWib)).toBe(false)
    expect(isUpcomingCalendarEventWib('2026-12-16', '09:00:00', nowEarlyMorningWib)).toBe(true)
  })

  it('menyisipkan embed CTA otomatis ke LP & embed.js berdiri sendiri tanpa Tailwind', () => {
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
      'https://cdn.divination.my.id',
    )
    expect(imgHtml).toContain('data-dv-cta="shopee-b15"')
    expect(imgHtml).toContain('https://lp.divination.my.id/cta/embed.js')

    const script = buildCtaEmbedScriptSource('https://cdn.divination.my.id')
    expect(script).toContain('https://cdn.divination.my.id')
    expect(script).toContain('SOLD OUT')
    expect(script).toContain('dv-tpl-ticket')
    expect(script).toContain('dv-tpl-milestone')
    expect(script).toContain('dv-btn oo-link')
    expect(script).toContain('collectOrderOnlineParams')
    expect(script).toContain('_fbp')
    expect(script).toContain('_fbc')
    expect(script).toContain('pointerdown')
    expect(script).not.toContain('tailwindcss')
  })
})
