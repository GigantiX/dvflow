import { describe, expect, it } from 'vitest'
import {
  FOLLOW_UP_PLACEHOLDER_GROUPS,
  FOLLOW_UP_SLOTS,
  FOLLOW_UP_TEMPLATE_PLACEHOLDERS,
  buildFollowUpSampleValues,
  buildOrderOnlinePaymentConfirmationUrl,
  formatFollowUpBankAccounts,
  formatFollowUpBump,
  formatFollowUpCustomFields,
  formatFollowUpNominal,
  formatFollowUpOrderDateWib,
  formatFollowUpPaymentChannel,
  formatFollowUpPaymentMethod,
  formatFollowUpRuleSchedule,
  formatFollowUpScheduleSummary,
  formatFollowUpSessionLabel,
  formatFollowUpSlotLabel,
  formatFollowUpSlotShortBadge,
  isFollowUpSlot,
  renderFollowUpTemplate,
  resolveProductBankAccounts,
  templateUsesSchedulePlaceholders,
  toWhatsAppNumber,
  validateFollowUpRuleConfig,
  validateFollowUpTemplate,
  validateProductBankAccounts,
  whatsAppSendUrl,
} from '../src/domain/follow-up'

describe('Follow Up: nomor WhatsApp & 6 slot (F1-F6)', () => {
  it('menerima format Indonesia yang lazim', () => {
    expect(toWhatsAppNumber('0812-3456-7890')).toBe('6281234567890')
    expect(toWhatsAppNumber('0812 3456 7890')).toBe('6281234567890')
    expect(toWhatsAppNumber('81234567890')).toBe('6281234567890')
    expect(toWhatsAppNumber('+62 812-3456-7890')).toBe('6281234567890')
    expect(toWhatsAppNumber('6281234567890')).toBe('6281234567890')
    expect(toWhatsAppNumber('0062 812 3456 7890')).toBe('6281234567890')
  })

  it('menolak nomor yang tidak wajar atau bukan Indonesia', () => {
    expect(toWhatsAppNumber(null)).toBeNull()
    expect(toWhatsAppNumber('')).toBeNull()
    expect(toWhatsAppNumber('abc')).toBeNull()
    expect(toWhatsAppNumber('0812')).toBeNull()
    expect(toWhatsAppNumber('+1 415 555 0100')).toBeNull()
    expect(toWhatsAppNumber('12345678901234567890')).toBeNull()
  })

  it('mendukung 6 slot Follow Up (1..6)', () => {
    expect(FOLLOW_UP_SLOTS).toEqual([1, 2, 3, 4, 5, 6])
    expect(isFollowUpSlot(1)).toBe(true)
    expect(isFollowUpSlot(6)).toBe(true)
    expect(isFollowUpSlot(0)).toBe(false)
    expect(isFollowUpSlot(7)).toBe(false)
  })
})

describe('Follow Up: format Sesi - N, jadwal, & template', () => {
  it('memformat {sesi} menjadi Sesi - 1, Sesi - 2 secara konsisten & idempotent', () => {
    expect(formatFollowUpSessionLabel('S1')).toBe('Sesi - 1')
    expect(formatFollowUpSessionLabel('s2')).toBe('Sesi - 2')
    expect(formatFollowUpSessionLabel('03')).toBe('Sesi - 3')
    expect(formatFollowUpSessionLabel('Sesi 1')).toBe('Sesi - 1')
    expect(formatFollowUpSessionLabel('Sesi - 2')).toBe('Sesi - 2')
    expect(formatFollowUpSessionLabel('Pagi')).toBe('Sesi - Pagi')
    expect(formatFollowUpSessionLabel('')).toBe('')
    expect(formatFollowUpSessionLabel(null)).toBe('')
  })

  it('memformat nominal Rupiah dan ringkasan jadwal', () => {
    expect(formatFollowUpNominal(149000)).toBe('Rp 149.000')
    expect(formatFollowUpNominal('299000')).toBe('Rp 299.000')
    expect(formatFollowUpNominal(0)).toBe('')
    expect(
      formatFollowUpScheduleSummary({
        dateLabel: 'Sabtu, 20 Des 2026',
        timeLabel: '10:00 WIB',
        location: 'Hotel Aston',
      }),
    ).toBe('Sabtu, 20 Des 2026, 10:00 WIB — Hotel Aston')
  })

  it('hanya menerima placeholder yang dikenal (baik {{var}} maupun {var} lama)', () => {
    const ok = validateFollowUpTemplate(
      'Halo {{nama}}, acara {{produk}} Batch {{batch}} ({{sesi}}) pada {{tanggal}} jam {{jam}} di {{venue}} ({{kota}}). Tagihan: {{nominal}}. {{e-ticket}}',
    )
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.placeholders).toEqual(
        expect.arrayContaining(['nama', 'produk', 'batch', 'sesi', 'tanggal', 'jam', 'venue', 'kota', 'nominal', 'e-ticket']),
      )
    }
    expect(validateFollowUpTemplate('Halo {nama}, klik {e-ticket}').ok).toBe(true)
    expect(validateFollowUpTemplate('Halo {{nama}} di {{lokasi}}').ok).toBe(true)
    expect(templateUsesSchedulePlaceholders('Jadwal: {{tanggal}} {{jam}}')).toBe(true)
    expect(templateUsesSchedulePlaceholders('Venue: {{lokasi}}')).toBe(true)
    expect(templateUsesSchedulePlaceholders('Halo {{nama}}, klik {{e-ticket}}')).toBe(false)

    const unknown = validateFollowUpTemplate('Halo {{nama}} {{lead}}')
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.unknown).toEqual(['lead'])
  })

  it('menolak teks kosong, terlalu panjang, dan kurung kurawal rusak', () => {
    expect(validateFollowUpTemplate('   ').ok).toBe(false)
    expect(validateFollowUpTemplate('x'.repeat(2001)).ok).toBe(false)
    expect(validateFollowUpTemplate('Halo {{nama').ok).toBe(false)
    expect(validateFollowUpTemplate('Halo {{nama}').ok).toBe(false)
    expect(validateFollowUpTemplate('Halo {{{nama}}}').ok).toBe(false)
  })

  it('merender nilai {{var}} maupun {var} termasuk Sesi - 1 dan mengosongkan placeholder yang kosong', () => {
    const text = renderFollowUpTemplate(
      'Halo {{nama}}, {{jenis}} {{sesi}} di {{venue}} ({{kota}}, {{tanggal}}). Link: {{e-ticket}} | ID: {{order_id_asli}}',
      {
        nama: 'Budi',
        jenis: 'Workshop',
        sesi: 'S1',
        venue: 'Hotel Aston',
        kota: 'Solo',
        tanggal: 'Sabtu, 20 Des 2026',
        'e-ticket': null,
        order_id_asli: '283818331',
      },
    )

    expect(text).toBe('Halo Budi, Workshop Sesi - 1 di Hotel Aston (Solo, Sabtu, 20 Des 2026). Link:  | ID: 283818331')
    expect(renderFollowUpTemplate('Tempat: {{lokasi}}', { venue: 'Zoom' })).toBe('Tempat: Zoom')
  })

  it('URL memakai api.whatsapp.com, bukan wa.me', () => {
    const url = whatsAppSendUrl('6281234567890', 'Halo Budi & rekan')
    expect(url.startsWith('https://api.whatsapp.com/send?phone=6281234567890&text=')).toBe(true)
    expect(url).toContain(encodeURIComponent('Halo Budi & rekan'))
    expect(url.includes('wa.me')).toBe(false)
  })

  it('slot tanpa template membuka chat kosong', () => {
    expect(whatsAppSendUrl('6281234567890', '')).toBe('https://api.whatsapp.com/send?phone=6281234567890')
    expect(whatsAppSendUrl('6281234567890', '   ')).toBe('https://api.whatsapp.com/send?phone=6281234567890')
  })
})

describe('Follow Up: 2 Tipe (Welcome/Paid Otomatis vs FU-1..FU-4 Terjadwal)', () => {
  it('memformat label 6 slot baku dan badge ringkas', () => {
    expect(formatFollowUpSlotLabel(0)).toBe('Broadcast')
    expect(formatFollowUpSlotLabel(1)).toBe('Welcome')
    expect(formatFollowUpSlotLabel(2)).toBe('Paid')
    expect(formatFollowUpSlotLabel(3)).toBe('FU-1')
    expect(formatFollowUpSlotLabel(4)).toBe('FU-2')
    expect(formatFollowUpSlotLabel(5)).toBe('FU-3')
    expect(formatFollowUpSlotLabel(6)).toBe('FU-4')

    expect(formatFollowUpSlotShortBadge(1)).toBe('W')
    expect(formatFollowUpSlotShortBadge(2)).toBe('P')
    expect(formatFollowUpSlotShortBadge(3)).toBe('FU1')
    expect(formatFollowUpSlotShortBadge(6)).toBe('FU4')
  })

  it('memvalidasi aturan Tipe 1 (Welcome/Paid instant) & Tipe 2 (Jam 1-47 / Hari 2-30 WIB)', () => {
    const welcome = validateFollowUpRuleConfig({ slot: 1 })
    expect(welcome).toEqual({
      ok: true,
      value: { slot: 1, trigger_status: 'Pending', schedule_mode: 'instant', schedule_value: 0, send_time: null, delay_minutes: 0 },
    })

    const paid = validateFollowUpRuleConfig({ slot: 2 })
    expect(paid).toEqual({
      ok: true,
      value: { slot: 2, trigger_status: 'Paid', schedule_mode: 'instant', schedule_value: 0, send_time: null, delay_minutes: 0 },
    })

    const fu1 = validateFollowUpRuleConfig({ slot: 3, trigger_status: 'Pending', schedule_mode: 'hours', schedule_value: 6 })
    expect(fu1).toEqual({
      ok: true,
      value: { slot: 3, trigger_status: 'Pending', schedule_mode: 'hours', schedule_value: 6, send_time: null, delay_minutes: 360 },
    })

    const fu2 = validateFollowUpRuleConfig({ slot: 4, trigger_status: 'Paid', schedule_mode: 'days', schedule_value: 2, send_time: '19:30' })
    expect(fu2).toEqual({
      ok: true,
      value: { slot: 4, trigger_status: 'Paid', schedule_mode: 'days', schedule_value: 2, send_time: '19:30', delay_minutes: 2880 },
    })

    expect(formatFollowUpRuleSchedule(fu1.ok ? fu1.value : {})).toBe('+6 jam')
    expect(formatFollowUpRuleSchedule(fu2.ok ? fu2.value : {})).toBe('H+2 · 19:30 WIB')

    // Terima batas atas 48 jam & batas bawah 1 hari (H+1), tolak 49 jam & 15 hari
    expect(validateFollowUpRuleConfig({ slot: 3, trigger_status: 'Pending', schedule_mode: 'hours', schedule_value: 48 }).ok).toBe(true)
    expect(validateFollowUpRuleConfig({ slot: 4, trigger_status: 'Pending', schedule_mode: 'days', schedule_value: 1, send_time: '09:00' }).ok).toBe(true)
    expect(validateFollowUpRuleConfig({ slot: 3, trigger_status: 'Pending', schedule_mode: 'hours', schedule_value: 49 }).ok).toBe(false)
    expect(validateFollowUpRuleConfig({ slot: 4, trigger_status: 'Pending', schedule_mode: 'days', schedule_value: 15, send_time: '09:00' }).ok).toBe(false)
  })
})

describe('Follow Up: 38 Variabel Dinamis OrderOnline & 3 Grup Placeholder', () => {
  it('mencakup seluruh 38 placeholder tanpa duplikasi di 3 grup', () => {
    expect(FOLLOW_UP_PLACEHOLDER_GROUPS.map((g) => g.label)).toEqual([
      'Peserta & Order',
      'Acara & Jadwal',
      'Pembayaran & Link',
    ])
    const flattened = FOLLOW_UP_PLACEHOLDER_GROUPS.flatMap((g) => g.placeholders)
    expect(flattened).toEqual([...FOLLOW_UP_TEMPLATE_PLACEHOLDERS])
    expect(new Set(flattened).size).toBe(38)
  })

  it('memformat helper variabel OrderOnline & merender template tanpa blok kondisional', () => {
    expect(formatFollowUpOrderDateWib('2026-12-18T07:30:00Z')).toBe('18 Des 2026, 14:30 WIB')
    expect(formatFollowUpBump('Modul VIP', 49000)).toBe('Modul VIP — Rp 49.000')
    expect(formatFollowUpBump('', null)).toBe('')
    expect(formatFollowUpCustomFields([{ label: 'Profesi', value: 'Owner' }])).toBe('Profesi: Owner')
    expect(formatFollowUpPaymentMethod('instant')).toBe('E-Payment')
    expect(formatFollowUpPaymentMethod('bank_transfer')).toBe('Transfer Bank')
    expect(formatFollowUpPaymentChannel('bca_va')).toBe('BCA VA')
    expect(formatFollowUpPaymentChannel('other_qris')).toBe('QRIS')
    expect(buildOrderOnlinePaymentConfirmationUrl('TokoSaya', '283818331')).toBe(
      'https://tokosaya.orderonline.id/payment-confirmation?order_id=283818331',
    )
    expect(
      formatFollowUpBankAccounts([
        { bank: 'BCA', account_number: '123', account_name: 'PT A' },
        { bank: 'Mandiri', account_number: '456', account_name: 'PT A' },
      ]),
    ).toBe('BCA — 123 a.n. PT A\nMandiri — 456 a.n. PT A')

    const template =
      'Halo {nama}, bayar via {e_payment_link} atau transfer:\n{bank_accounts}\nKonfirmasi: {payment_link}\nKupon: {kupon}'
    expect(validateFollowUpTemplate(template).ok).toBe(true)

    const sample = buildFollowUpSampleValues()
    const rendered = renderFollowUpTemplate(template, sample)
    expect(rendered).toContain('https://payments.orderonline.id/')
    expect(rendered).toContain('BCA — 1234567890')
    expect(rendered).toContain('https://toko.orderonline.id/payment-confirmation?order_id=283818331')
    expect(rendered).toContain('PROMO50')

    // Variabel kosong otomatis menjadi "" tanpa error
    const renderedEmpty = renderFollowUpTemplate(template, { nama: 'Siti', e_payment_link: '', bank_accounts: '', payment_link: '', kupon: null })
    expect(renderedEmpty).toBe('Halo Siti, bayar via  atau transfer:\n\nKonfirmasi: \nKupon: ')
  })

  it('memvalidasi dan memprioritaskan rekening bank level produk atas fallback koneksi', () => {
    const valid = validateProductBankAccounts([
      { bank: ' BCA ', account_number: ' 123456 ', account_name: ' PT ABC ' },
      { bank: '', account_number: '', account_name: '' },
    ])
    expect(valid).toEqual({
      ok: true,
      value: [{ bank: 'BCA', account_number: '123456', account_name: 'PT ABC' }],
    })

    expect(validateProductBankAccounts([{ bank: 'BCA', account_number: '' }]).ok).toBe(false)
    expect(validateProductBankAccounts([{ bank: '', account_number: '123' }]).ok).toBe(false)
    expect(validateProductBankAccounts('bukan-array').ok).toBe(false)

    const prodAcc = [{ bank: 'Mandiri', account_number: '999', account_name: 'Produk' }]
    const connAcc = [{ bank: 'BRI', account_number: '111', account_name: 'Toko' }]
    expect(resolveProductBankAccounts(prodAcc, connAcc)).toEqual(prodAcc)
    expect(resolveProductBankAccounts([], connAcc)).toEqual(connAcc)
    expect(resolveProductBankAccounts(null, null)).toEqual([])
  })
})
