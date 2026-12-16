import { describe, expect, it } from 'vitest'
import {
  FOLLOW_UP_SLOTS,
  formatFollowUpNominal,
  formatFollowUpRuleSchedule,
  formatFollowUpScheduleSummary,
  formatFollowUpSessionLabel,
  formatFollowUpSlotLabel,
  formatFollowUpSlotShortBadge,
  isFollowUpSlot,
  renderFollowUpTemplate,
  templateUsesSchedulePlaceholders,
  toWhatsAppNumber,
  validateFollowUpRuleConfig,
  validateFollowUpTemplate,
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

  it('hanya menerima placeholder yang dikenal termasuk tanggal, jam, lokasi, jadwal, nominal', () => {
    const ok = validateFollowUpTemplate(
      'Halo {nama}, acara {produk} Batch {batch} ({sesi}) pada {tanggal} jam {jam} di {lokasi} ({kota}). Tagihan: {nominal}. {link}',
    )
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.placeholders).toEqual(
        expect.arrayContaining(['nama', 'produk', 'batch', 'sesi', 'tanggal', 'jam', 'lokasi', 'kota', 'nominal', 'link']),
      )
    }
    expect(templateUsesSchedulePlaceholders('Jadwal: {tanggal} {jam}')).toBe(true)
    expect(templateUsesSchedulePlaceholders('Halo {nama}, klik {link}')).toBe(false)

    const unknown = validateFollowUpTemplate('Halo {nama} {lead}')
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.unknown).toEqual(['lead'])
  })

  it('menolak teks kosong, terlalu panjang, dan kurung kurawal rusak', () => {
    expect(validateFollowUpTemplate('   ').ok).toBe(false)
    expect(validateFollowUpTemplate('x'.repeat(2001)).ok).toBe(false)
    expect(validateFollowUpTemplate('Halo {nama').ok).toBe(false)
    expect(validateFollowUpTemplate('Halo {{nama}}').ok).toBe(false)
  })

  it('merender nilai termasuk Sesi - 1 dan mengosongkan placeholder yang kosong', () => {
    const text = renderFollowUpTemplate('Halo {nama}, {jenis} {sesi} di {kota} ({tanggal}). Link: {link}', {
      nama: 'Budi',
      jenis: 'Workshop',
      sesi: 'S1',
      kota: 'Solo',
      tanggal: 'Sabtu, 20 Des 2026',
      link: null,
    })

    expect(text).toBe('Halo Budi, Workshop Sesi - 1 di Solo (Sabtu, 20 Des 2026). Link: ')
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
