import type { OrderCheckoutCustomField, OrderOnlineBankAccount } from '../types'

/**
 * Aturan murni Follow Up WhatsApp (F1-F6 — Manual & Fonnte Gateway).
 *
 * Mendukung:
 *   - 6 slot template (`F1`–`F6`) per Produk × Jenis Acara × Advertiser (dengan fallback Default Produk);
 *   - Placeholder dinamis penuh dari data Order, Checkout OrderOnline, Profil Toko, & Kalender Event (`{{var}}`);
 *   - Format `{{sesi}}` yang selalu jelas untuk peserta (`Sesi - 1`, `Sesi - 2`, dst.).
 */
export const FOLLOW_UP_TEMPLATE_PLACEHOLDERS = [
  // Grup 1: Peserta & Order
  'nama',
  'email',
  'order_id',
  'order_id_asli',
  'tanggal_order',
  'qty',
  'produk',
  'harga_produk',
  'pengiklan',
  'jenis',
  'bump',
  'bump_nama',
  'bump_harga',
  'variasi',
  'catatan',
  'alamat',
  'provinsi',
  'kota_peserta',
  'kecamatan',
  'kode_pos',
  'custom_field',
  // Grup 2: Acara & Jadwal
  'batch',
  'sesi',
  'kota',
  'tanggal',
  'jam',
  'venue',
  'jadwal',
  'e-ticket',
  // Grup 3: Pembayaran & Link
  'nominal',
  'kode_unik',
  'kupon',
  'diskon_kupon',
  'metode_bayar',
  'channel_bayar',
  'e_payment_link',
  'payment_link',
  'bank_accounts',
] as const

export type FollowUpPlaceholderGroupKey = 'peserta_order' | 'acara_jadwal' | 'pembayaran_link'

export type FollowUpPlaceholderGroup = {
  key: FollowUpPlaceholderGroupKey
  label: string
  placeholders: readonly FollowUpPlaceholder[]
}

export const FOLLOW_UP_PLACEHOLDER_GROUPS: readonly FollowUpPlaceholderGroup[] = [
  {
    key: 'peserta_order',
    label: 'Peserta & Order',
    placeholders: [
      'nama',
      'email',
      'order_id',
      'order_id_asli',
      'tanggal_order',
      'qty',
      'produk',
      'harga_produk',
      'pengiklan',
      'jenis',
      'bump',
      'bump_nama',
      'bump_harga',
      'variasi',
      'catatan',
      'alamat',
      'provinsi',
      'kota_peserta',
      'kecamatan',
      'kode_pos',
      'custom_field',
    ],
  },
  {
    key: 'acara_jadwal',
    label: 'Acara & Jadwal',
    placeholders: ['batch', 'sesi', 'kota', 'tanggal', 'jam', 'venue', 'jadwal', 'e-ticket'],
  },
  {
    key: 'pembayaran_link',
    label: 'Pembayaran & Link',
    placeholders: [
      'nominal',
      'kode_unik',
      'kupon',
      'diskon_kupon',
      'metode_bayar',
      'channel_bayar',
      'e_payment_link',
      'payment_link',
      'bank_accounts',
    ],
  },
] as const

export const FOLLOW_UP_SCHEDULE_PLACEHOLDERS = ['tanggal', 'jam', 'venue', 'jadwal'] as const

export const FOLLOW_UP_SLOTS = [1, 2, 3, 4, 5, 6] as const
export const FOLLOW_UP_AUTO_SLOTS = [1, 2] as const
export const FOLLOW_UP_SCHEDULED_SLOTS = [3, 4, 5, 6] as const
export const FOLLOW_UP_TEMPLATE_MAX_LENGTH = 2000
export const FOLLOW_UP_LABEL_MAX_LENGTH = 60
export const FOLLOW_UP_DEFAULT_SEND_TIME = '09:00'

/** WhatsApp membuka tautan ini sebagai chat baru; pesan belum terkirim. */
export const WHATSAPP_SEND_BASE = 'https://api.whatsapp.com/send'

export type FollowUpSlot = (typeof FOLLOW_UP_SLOTS)[number]
export type FollowUpScheduleMode = 'instant' | 'hours' | 'days'
export type FollowUpTriggerStatus = 'Pending' | 'Paid'
export type FollowUpPlaceholder = (typeof FOLLOW_UP_TEMPLATE_PLACEHOLDERS)[number]
export type FollowUpTemplateValues = Partial<Record<FollowUpPlaceholder, string | null | undefined>>

export type FollowUpSlotMeta = {
  slot: FollowUpSlot
  label: string
  shortBadge: string
  type: 'auto' | 'scheduled'
  fixedStatus?: FollowUpTriggerStatus
}

export const FOLLOW_UP_SLOT_META: Record<FollowUpSlot, FollowUpSlotMeta> = {
  1: { slot: 1, label: 'Welcome', shortBadge: 'W', type: 'auto', fixedStatus: 'Pending' },
  2: { slot: 2, label: 'Paid', shortBadge: 'P', type: 'auto', fixedStatus: 'Paid' },
  3: { slot: 3, label: 'FU-1', shortBadge: 'FU1', type: 'scheduled' },
  4: { slot: 4, label: 'FU-2', shortBadge: 'FU2', type: 'scheduled' },
  5: { slot: 5, label: 'FU-3', shortBadge: 'FU3', type: 'scheduled' },
  6: { slot: 6, label: 'FU-4', shortBadge: 'FU4', type: 'scheduled' },
}

export function isFollowUpSlot(value: unknown): value is FollowUpSlot {
  return typeof value === 'number' && (FOLLOW_UP_SLOTS as readonly number[]).includes(value)
}

export function formatFollowUpSlotLabel(slot: number): string {
  if (slot === 0) return 'Broadcast'
  if (isFollowUpSlot(slot)) return FOLLOW_UP_SLOT_META[slot].label
  return `F${slot}`
}

export function formatFollowUpSlotShortBadge(slot: number): string {
  if (slot === 0) return 'BC'
  if (isFollowUpSlot(slot)) return FOLLOW_UP_SLOT_META[slot].shortBadge
  return `F${slot}`
}

const SEND_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/

export function normalizeFollowUpSendTime(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '') return null
  const match = SEND_TIME_PATTERN.exec(trimmed)
  if (!match) return null
  return `${match[1]}:${match[2]}`
}

export type ValidatedFollowUpRule = {
  slot: FollowUpSlot
  trigger_status: FollowUpTriggerStatus
  schedule_mode: FollowUpScheduleMode
  schedule_value: number
  send_time: string | null
  delay_minutes: number
}

export function validateFollowUpRuleConfig(input: {
  slot: unknown
  trigger_status?: unknown
  schedule_mode?: unknown
  schedule_value?: unknown
  send_time?: unknown
}): { ok: true; value: ValidatedFollowUpRule } | { ok: false; message: string } {
  const slot = Number(input.slot)
  if (!isFollowUpSlot(slot)) {
    return { ok: false, message: 'Slot Follow-Up harus antara 1 sampai 6.' }
  }

  // Tipe 1: Otomatis Instan (Slot 1 = Welcome/Pending, Slot 2 = Paid/Paid)
  if (slot === 1) {
    return {
      ok: true,
      value: {
        slot: 1,
        trigger_status: 'Pending',
        schedule_mode: 'instant',
        schedule_value: 0,
        send_time: null,
        delay_minutes: 0,
      },
    }
  }
  if (slot === 2) {
    return {
      ok: true,
      value: {
        slot: 2,
        trigger_status: 'Paid',
        schedule_mode: 'instant',
        schedule_value: 0,
        send_time: null,
        delay_minutes: 0,
      },
    }
  }

  // Tipe 2: Terjadwal (Slot 3-6 = FU-1..FU-4)
  const triggerStatus = String(input.trigger_status ?? '').trim()
  if (triggerStatus !== 'Pending' && triggerStatus !== 'Paid') {
    return { ok: false, message: 'Status target harus Pending atau Paid.' }
  }

  const mode = String(input.schedule_mode ?? '').trim().toLowerCase()
  const val = Number(input.schedule_value)
  if (mode === 'hours') {
    if (!Number.isInteger(val) || val < 1 || val > 48) {
      return { ok: false, message: 'Mode Jam wajib dipilih antara 1 sampai 48 jam.' }
    }
    return {
      ok: true,
      value: {
        slot,
        trigger_status: triggerStatus,
        schedule_mode: 'hours',
        schedule_value: val,
        send_time: null,
        delay_minutes: val * 60,
      },
    }
  }

  if (mode === 'days') {
    if (!Number.isInteger(val) || val < 1 || val > 14) {
      return { ok: false, message: 'Mode Hari wajib dipilih antara 1 sampai 14 hari (H+1 s.d. H+14).' }
    }
    const rawTime = typeof input.send_time === 'string' && input.send_time.trim() !== ''
      ? input.send_time
      : FOLLOW_UP_DEFAULT_SEND_TIME
    const normalizedTime = normalizeFollowUpSendTime(rawTime)
    if (!normalizedTime) {
      return { ok: false, message: 'Jam kirim harus format HH:MM (WIB), mis. 09:00.' }
    }
    return {
      ok: true,
      value: {
        slot,
        trigger_status: triggerStatus,
        schedule_mode: 'days',
        schedule_value: val,
        send_time: normalizedTime,
        delay_minutes: val * 1440,
      },
    }
  }

  return { ok: false, message: 'Mode waktu untuk FU-1 s.d. FU-4 harus Jam (1–48) atau Hari (1–14).' }
}

export function formatFollowUpRuleSchedule(rule: {
  schedule_mode?: string | null
  schedule_value?: number | null
  send_time?: string | null
  delay_minutes?: number | null
}): string {
  if (rule.schedule_mode === 'instant' || (!rule.schedule_mode && (rule.delay_minutes ?? 0) === 0)) {
    return 'Kirim segera'
  }
  if (rule.schedule_mode === 'hours') {
    return `+${rule.schedule_value ?? 1} jam`
  }
  if (rule.schedule_mode === 'days') {
    const hhmm = normalizeFollowUpSendTime(rule.send_time) ?? FOLLOW_UP_DEFAULT_SEND_TIME
    return `H+${rule.schedule_value ?? 2} · ${hhmm} WIB`
  }
  const mins = rule.delay_minutes ?? 0
  if (mins >= 2880) return `H+${Math.round(mins / 1440)}`
  if (mins >= 60) return `+${Math.round(mins / 60)} jam`
  return `+${mins} menit`
}

/**
 * Format kode/label sesi menjadi teks yang jelas bagi peserta:
 *   - `S1`, `s1`, `1`, `01`, `Sesi 1`, `Sesi - 1` -> `Sesi - 1`
 *   - `S2`, `2`, `Sesi 2` -> `Sesi - 2`
 *   - `Pagi`, `Sesi Pagi` -> `Sesi - Pagi`
 * Idempotent: `Sesi - 1` tetap `Sesi - 1`.
 */
export function formatFollowUpSessionLabel(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '') return ''

  const numericMatch = /^(?:sesi[\s\-:]*|s[\s\-:]*)?0*(\d+)$/i.exec(trimmed)
  if (numericMatch) {
    return `Sesi - ${numericMatch[1]}`
  }

  const namedMatch = /^sesi[\s\-:]*(.+)$/i.exec(trimmed)
  if (namedMatch && namedMatch[1]) {
    return `Sesi - ${namedMatch[1].trim()}`
  }

  return `Sesi - ${trimmed}`
}

/** Format nominal tagihan order menjadi Rupiah Indonesia (mis. `Rp 149.000`). */
export function formatFollowUpNominal(amount: number | string | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return ''
  const num = typeof amount === 'number' ? amount : Number(amount)
  if (!Number.isFinite(num) || num <= 0) return ''
  const rounded = Math.round(num)
  const formatted = String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `Rp ${formatted}`
}

/** Gabungkan tanggal, jam, dan lokasi acara menjadi satu ringkasan `{jadwal}` siap baca. */
export function formatFollowUpScheduleSummary(parts: {
  dateLabel?: string | null
  timeLabel?: string | null
  location?: string | null
}): string {
  const datePart = (parts.dateLabel ?? '').trim()
  const timePart = (parts.timeLabel ?? '').trim()
  const locPart = (parts.location ?? '').trim()
  const dateTime = [datePart, timePart].filter(Boolean).join(', ')
  return [dateTime, locPart].filter(Boolean).join(' — ')
}

const ID_SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'] as const

/** Format timestamp ISO order ke tanggal-jam WIB siap baca untuk `{tanggal_order}`. */
export function formatFollowUpOrderDateWib(iso: string | null | undefined): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const wib = new Date(ms + 7 * 60 * 60 * 1000)
  const day = wib.getUTCDate()
  const month = ID_SHORT_MONTHS[wib.getUTCMonth()] ?? ''
  const year = wib.getUTCFullYear()
  const hh = String(wib.getUTCHours()).padStart(2, '0')
  const mm = String(wib.getUTCMinutes()).padStart(2, '0')
  return `${day} ${month} ${year}, ${hh}:${mm} WIB`
}

export const FOLLOW_UP_MAX_BANK_ACCOUNTS = 10

/** Format daftar rekening bank baris per baris untuk `{bank_accounts}`. */
export function formatFollowUpBankAccounts(
  accounts: readonly OrderOnlineBankAccount[] | null | undefined,
): string {
  if (!Array.isArray(accounts) || accounts.length === 0) return ''
  const lines: string[] = []
  for (const acc of accounts) {
    const bank = (acc.bank ?? '').trim()
    const num = (acc.account_number ?? '').trim()
    const holder = (acc.account_name ?? '').trim()
    if (!bank && !num) continue
    const main = [bank, num].filter(Boolean).join(' — ')
    lines.push(holder ? `${main} a.n. ${holder}` : main)
  }
  return lines.join('\n')
}

/**
 * Validasi daftar rekening bank level produk (`bank`, `account_number`, `account_name`).
 * Baris kosong seluruhnya diabaikan; baris setengah terisi ditolak agar data rapi.
 */
export function validateProductBankAccounts(
  input: unknown,
): { ok: true; value: OrderOnlineBankAccount[] } | { ok: false; message: string } {
  if (input === null || input === undefined) {
    return { ok: true, value: [] }
  }
  if (!Array.isArray(input)) {
    return { ok: false, message: 'Daftar rekening bank harus berupa array.' }
  }
  if (input.length > FOLLOW_UP_MAX_BANK_ACCOUNTS) {
    return { ok: false, message: `Maksimal ${FOLLOW_UP_MAX_BANK_ACCOUNTS} rekening bank per produk.` }
  }

  const normalized: OrderOnlineBankAccount[] = []
  for (let i = 0; i < input.length; i += 1) {
    const raw = input[i]
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return { ok: false, message: `Baris rekening ke-${i + 1} tidak valid.` }
    }
    const row = raw as Record<string, unknown>
    const bank = typeof row['bank'] === 'string' ? row['bank'].trim() : ''
    const accountNumber = typeof row['account_number'] === 'string' ? row['account_number'].trim() : ''
    const accountName = typeof row['account_name'] === 'string' ? row['account_name'].trim() : ''

    if (!bank && !accountNumber && !accountName) continue
    if (!bank) {
      return { ok: false, message: `Nama bank pada baris ke-${i + 1} wajib diisi.` }
    }
    if (!accountNumber) {
      return { ok: false, message: `Nomor rekening pada baris ke-${i + 1} wajib diisi.` }
    }
    if (bank.length > 80) {
      return { ok: false, message: `Nama bank pada baris ke-${i + 1} maksimal 80 karakter.` }
    }
    if (accountNumber.length > 80) {
      return { ok: false, message: `Nomor rekening pada baris ke-${i + 1} maksimal 80 karakter.` }
    }
    if (accountName.length > 120) {
      return { ok: false, message: `Nama pemilik rekening pada baris ke-${i + 1} maksimal 120 karakter.` }
    }
    normalized.push({
      bank,
      account_number: accountNumber,
      account_name: accountName,
    })
  }

  return { ok: true, value: normalized }
}

/**
 * Resolusi prioritas rekening bank untuk `{bank_accounts}`:
 *   1. Rekening level produk (`products.bank_accounts`) jika tersedia & tidak kosong;
 *   2. Fallback ke cache profil toko OrderOnline (`orderonline_connections.oo_bank_accounts`).
 */
export function resolveProductBankAccounts(
  productAccounts: readonly OrderOnlineBankAccount[] | null | undefined,
  connectionAccounts: readonly OrderOnlineBankAccount[] | null | undefined,
): OrderOnlineBankAccount[] {
  if (Array.isArray(productAccounts) && productAccounts.length > 0) {
    return [...productAccounts]
  }
  if (Array.isArray(connectionAccounts) && connectionAccounts.length > 0) {
    return [...connectionAccounts]
  }
  return []
}

/** Format order bump untuk `{bump}` (`Nama — Rp Harga`). */
export function formatFollowUpBump(
  name: string | null | undefined,
  price: number | null | undefined,
): string {
  const cleanName = (name ?? '').trim()
  const formattedPrice = formatFollowUpNominal(price)
  if (!cleanName && !formattedPrice) return ''
  if (cleanName && formattedPrice) return `${cleanName} — ${formattedPrice}`
  return cleanName || formattedPrice
}

/** Format custom field OrderOnline (`Label: Isi`) baris per baris untuk `{custom_field}`. */
export function formatFollowUpCustomFields(
  fields: readonly OrderCheckoutCustomField[] | null | undefined,
): string {
  if (!Array.isArray(fields) || fields.length === 0) return ''
  const lines: string[] = []
  for (const field of fields) {
    const label = (field.label ?? '').trim()
    const value = (field.value ?? '').trim()
    if (!label || !value) continue
    lines.push(`${label}: ${value}`)
  }
  return lines.join('\n')
}

/** Format metode bayar untuk `{metode_bayar}`. */
export function formatFollowUpPaymentMethod(method: string | null | undefined): string {
  const raw = (method ?? '').trim()
  if (!raw) return ''
  const lower = raw.toLowerCase()
  if (lower === 'bank_transfer') return 'Transfer Bank'
  if (lower === 'instant' || lower === 'instant_payment') return 'E-Payment'
  if (lower === 'cod') return 'COD'
  return raw
}

const PAYMENT_CHANNEL_LABELS: Readonly<Record<string, string>> = {
  bca_va: 'BCA VA',
  bni_va: 'BNI VA',
  bri_va: 'BRI VA',
  mandiri_va: 'Mandiri VA',
  echannel: 'Mandiri VA',
  permata_va: 'Permata VA',
  cimb_va: 'CIMB Niaga VA',
  bsi_va: 'BSI VA',
  gopay: 'GoPay',
  shopeepay: 'ShopeePay',
  qris: 'QRIS',
  other_qris: 'QRIS',
  ovo: 'OVO',
  dana: 'DANA',
  linkaja: 'LinkAja',
  alfamart: 'Alfamart',
  indomaret: 'Indomaret',
  bank_transfer: 'Transfer Bank',
  instant: 'E-Payment',
  instant_payment: 'E-Payment',
}

/** Format channel pembayaran untuk `{channel_bayar}`. */
export function formatFollowUpPaymentChannel(channel: string | null | undefined): string {
  const raw = (channel ?? '').trim()
  if (!raw) return ''
  return PAYMENT_CHANNEL_LABELS[raw.toLowerCase()] ?? raw
}

/** Rakit URL konfirmasi pembayaran OrderOnline untuk `{payment_link}`. */
export function buildOrderOnlinePaymentConfirmationUrl(
  ooUsername: string | null | undefined,
  rawOrderId: string | null | undefined,
): string {
  const user = (ooUsername ?? '').trim().toLowerCase()
  const orderId = (rawOrderId ?? '').trim()
  if (!user || !orderId) return ''
  return `https://${user}.orderonline.id/payment-confirmation?order_id=${encodeURIComponent(orderId)}`
}

/** Nilai contoh lengkap untuk Live Preview template & broadcast (seluruh 38 placeholder). */
export function buildFollowUpSampleValues(
  overrides: Partial<FollowUpTemplateValues> = {},
): FollowUpTemplateValues {
  return {
    nama: 'Budi Santoso',
    email: 'budi.santoso@example.com',
    order_id: 'MTIX-283818331',
    order_id_asli: '283818331',
    tanggal_order: '18 Des 2026, 14:30 WIB',
    qty: '1',
    produk: 'Master Tiktok Indonesia',
    harga_produk: 'Rp 149.000',
    pengiklan: 'Tim CS',
    jenis: 'Seminar Offline',
    bump: 'Modul Eksklusif — Rp 49.000',
    bump_nama: 'Modul Eksklusif',
    bump_harga: 'Rp 49.000',
    variasi: 'Reguler',
    catatan: 'Hadir bersama istri',
    alamat: 'Jl. Merdeka No. 12',
    provinsi: 'Jawa Tengah',
    kota_peserta: 'Kota Tegal',
    kecamatan: 'Tegal Barat',
    kode_pos: '52111',
    custom_field: 'Profesi: Pengusaha\nSumber Info: Instagram',
    batch: '60',
    sesi: 'S1',
    kota: 'Tegal',
    tanggal: 'Sabtu, 20 Des 2026',
    jam: '10:00 WIB',
    venue: 'Hotel Aston Tegal',
    jadwal: 'Sabtu, 20 Des 2026, 10:00 WIB — Hotel Aston Tegal',
    'e-ticket': 'https://divination.my.id/access/MTIX/283818331',
    nominal: 'Rp 198.123',
    kode_unik: '123',
    kupon: 'PROMO50',
    diskon_kupon: 'Rp 50.000',
    metode_bayar: 'E-Payment',
    channel_bayar: 'BCA VA',
    e_payment_link: 'https://payments.orderonline.id/?uid=5b18dd61&sub=6aa8ae05',
    payment_link: 'https://toko.orderonline.id/payment-confirmation?order_id=283818331',
    bank_accounts: 'BCA — 1234567890 a.n. PT Divination\nMandiri — 9876543210 a.n. PT Divination',
    ...overrides,
  }
}

export type FollowUpPlaceholderInfo = {
  description: string
  example: string
}

/** Glosarium penjelasan seluruh 38 placeholder untuk hover tooltip & modal "Lihat Penjelasan". */
export const FOLLOW_UP_PLACEHOLDER_GLOSSARY: Readonly<Record<FollowUpPlaceholder, FollowUpPlaceholderInfo>> = {
  nama: { description: 'Nama lengkap peserta dari form order.', example: 'Budi Santoso' },
  email: { description: 'Alamat email peserta.', example: 'budi@example.com' },
  order_id: { description: 'Kode Order ID sistem (termasuk prefix toko).', example: 'DV02-283818331' },
  order_id_asli: { description: 'ID order asli dari OrderOnline tanpa prefix toko.', example: '283818331' },
  tanggal_order: { description: 'Tanggal & jam order dibuat (WIB).', example: '18 Des 2026, 14:30 WIB' },
  qty: { description: 'Jumlah tiket/peserta pada order.', example: '2' },
  produk: { description: 'Nama lengkap produk (tanpa kode singkatan).', example: 'Master Tiktok Indonesia' },
  harga_produk: { description: 'Harga produk utama sebelum bump/diskon.', example: 'Rp 149.000' },
  pengiklan: { description: 'Nama pengiklan / CS pemilik order.', example: 'Tim CS' },
  jenis: { description: 'Jenis acara order (Seminar Offline / Webinar Online).', example: 'Seminar Offline' },
  bump: { description: 'Nama & harga order bump sekaligus.', example: 'Modul Eksklusif — Rp 49.000' },
  bump_nama: { description: 'Nama produk order bump saja.', example: 'Modul Eksklusif' },
  bump_harga: { description: 'Harga order bump saja.', example: 'Rp 49.000' },
  variasi: { description: 'Pilihan variasi produk saat checkout.', example: 'Reguler' },
  catatan: { description: 'Catatan pembeli dari form checkout.', example: 'Hadir bersama istri' },
  alamat: { description: 'Alamat jalan peserta dari form checkout.', example: 'Jl. Merdeka No. 12' },
  provinsi: { description: 'Provinsi alamat peserta.', example: 'Jawa Tengah' },
  kota_peserta: { description: 'Kota/kabupaten alamat domisili peserta.', example: 'Kota Tegal' },
  kecamatan: { description: 'Kecamatan alamat peserta.', example: 'Tegal Barat' },
  kode_pos: { description: 'Kode pos alamat peserta.', example: '52111' },
  custom_field: { description: 'Semua pertanyaan tambahan dari form checkout.', example: 'Profesi: Pengusaha' },
  batch: { description: 'Nomor batch acara efektif (mengikuti Reschedule bila ada).', example: '60' },
  sesi: { description: 'Nomor sesi acara efektif dalam format jelas.', example: 'Sesi - 1' },
  kota: { description: 'Kota lokasi seminar (kosong untuk Webinar Online).', example: 'Tegal' },
  tanggal: { description: 'Hari & tanggal acara otomatis dari Kalender Event.', example: 'Sabtu, 20 Des 2026' },
  jam: { description: 'Jam mulai acara + zona waktu (WIB/WITA/WIT) dari Kalender Event.', example: '10:00 WIB' },
  venue: { description: 'Tempat acara dari Kalender Event (nama Hotel untuk seminar / Zoom untuk webinar).', example: 'Hotel Aston Tegal' },
  jadwal: { description: 'Gabungan otomatis tanggal, jam, dan venue acara.', example: 'Sabtu, 20 Des 2026, 10:00 WIB — Hotel Aston Tegal' },
  'e-ticket': { description: 'Link otomatis E-Ticket QR (Seminar) atau akses Zoom (Webinar); kosong untuk OTS.', example: 'https://divination.my.id/access/DV02-283818331' },
  nominal: { description: 'Total tagihan order dalam format Rupiah.', example: 'Rp 198.123' },
  kode_unik: { description: 'Angka kode unik transfer bank.', example: '123' },
  kupon: { description: 'Kode kupon diskon yang dipakai peserta.', example: 'PROMO50' },
  diskon_kupon: { description: 'Nominal potongan dari kupon.', example: 'Rp 50.000' },
  metode_bayar: { description: 'Metode pembayaran (Transfer Bank / E-Payment / COD).', example: 'E-Payment' },
  channel_bayar: { description: 'Channel spesifik pembayaran (BCA VA / QRIS / GoPay).', example: 'BCA VA' },
  e_payment_link: { description: 'Link pembayaran instan (VA/QRIS/e-wallet) dari OrderOnline.', example: 'https://payments.orderonline.id/...' },
  payment_link: { description: 'Link halaman konfirmasi transfer bank toko OrderOnline.', example: 'https://toko.orderonline.id/payment-confirmation?...' },
  bank_accounts: { description: 'Daftar rekening bank transfer produk (fallback profil toko OrderOnline).', example: 'BCA — 1234567890 a.n. PT ...' },
}

const FOLLOW_UP_PLACEHOLDER_PATTERN = /\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}|\{\s*([a-zA-Z0-9_-]+)\s*\}/g
const FOLLOW_UP_LEGACY_ALIASES: Readonly<Record<string, FollowUpPlaceholder>> = {
  lokasi: 'venue',
}

function canonicalPlaceholderName(raw: string): string {
  return FOLLOW_UP_LEGACY_ALIASES[raw] ?? raw
}

/** Placeholder yang muncul di teks (mendukung `{{var}}` maupun `{var}`), termasuk yang tidak dikenal. */
export function listFollowUpPlaceholders(content: string): string[] {
  const found = new Set<string>()
  for (const match of content.matchAll(FOLLOW_UP_PLACEHOLDER_PATTERN)) {
    const raw = match[1] ?? match[2]
    if (raw !== undefined) found.add(canonicalPlaceholderName(raw))
  }
  return [...found]
}

/** Apakah template membutuhkan data jadwal dari `event_calendar` (`{{tanggal}}`, `{{jam}}`, `{{venue}}`, `{{jadwal}}`). */
export function templateUsesSchedulePlaceholders(content: string): boolean {
  const scheduleSet = new Set<string>(FOLLOW_UP_SCHEDULE_PLACEHOLDERS)
  return listFollowUpPlaceholders(content).some((name) => scheduleSet.has(name))
}

export type FollowUpTemplateValidation =
  | { ok: true; placeholders: FollowUpPlaceholder[] }
  | { ok: false; message: string; unknown?: string[] }

export function validateFollowUpTemplate(content: string): FollowUpTemplateValidation {
  const text = content.trim()
  if (text === '') return { ok: false, message: 'Isi template wajib diisi.' }
  if (text.length > FOLLOW_UP_TEMPLATE_MAX_LENGTH) {
    return { ok: false, message: `Isi template maksimal ${FOLLOW_UP_TEMPLATE_MAX_LENGTH} karakter.` }
  }

  const known = new Set<string>(FOLLOW_UP_TEMPLATE_PLACEHOLDERS)
  const used = listFollowUpPlaceholders(text)
  const unknown = used.filter((name) => !known.has(name))
  if (unknown.length > 0) {
    return {
      ok: false,
      message: `Placeholder tidak dikenal: ${unknown.map((name) => `{{${name}}}`).join(', ')}.`,
      unknown,
    }
  }

  const withoutPlaceholders = text.replace(FOLLOW_UP_PLACEHOLDER_PATTERN, '')
  if (withoutPlaceholders.includes('{') || withoutPlaceholders.includes('}')) {
    return { ok: false, message: 'Ada kurung kurawal yang tidak membentuk placeholder yang sah.' }
  }

  return { ok: true, placeholders: used as FollowUpPlaceholder[] }
}

/**
 * Ganti seluruh placeholder yang dikenal (`{{var}}` maupun `{var}`). `{{sesi}}` selalu dinormalisasi ke format
 * jelas `Sesi - 1` / `Sesi - 2`. Nilai kosong/hilang menjadi string kosong.
 */
export function renderFollowUpTemplate(content: string, values: FollowUpTemplateValues): string {
  const known = new Set<string>(FOLLOW_UP_TEMPLATE_PLACEHOLDERS)
  return content.replace(FOLLOW_UP_PLACEHOLDER_PATTERN, (whole, doubleName?: string, singleName?: string) => {
    const rawName = doubleName ?? singleName
    if (!rawName) return whole
    const name = canonicalPlaceholderName(rawName)
    if (!known.has(name)) return whole
    const value = values[name as FollowUpPlaceholder]
    if (value === undefined || value === null) return ''
    if (name === 'sesi') return formatFollowUpSessionLabel(String(value))
    return String(value)
  })
}

/**
 * Nomor WhatsApp Indonesia ke format internasional tanpa `+`.
 */
export function toWhatsAppNumber(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  let digits = value.replace(/\D/g, '')
  if (digits === '') return null

  if (digits.startsWith('00')) digits = digits.slice(2)

  if (digits.startsWith('62')) {
    // sudah internasional
  } else if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`
  } else if (digits.startsWith('8')) {
    digits = `62${digits}`
  } else {
    return null
  }

  return /^62\d{8,13}$/.test(digits) ? digits : null
}

/** URL chat baru WhatsApp; pesan belum terkirim dan masih bisa diedit di WhatsApp. */
export function whatsAppSendUrl(phone: string, message: string): string {
  const base = `${WHATSAPP_SEND_BASE}?phone=${encodeURIComponent(phone)}`
  return message.trim() === '' ? base : `${base}&text=${encodeURIComponent(message)}`
}
