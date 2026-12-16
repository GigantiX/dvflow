/**
 * Aturan murni Follow Up WhatsApp (F1-F6 — Manual & Fonnte Gateway).
 *
 * Mendukung:
 *   - 6 slot template (`F1`–`F6`) per Produk × Jenis Acara × Advertiser (dengan fallback Default Produk);
 *   - Placeholder dinamis dari data Order (jadwal efektif A58) + Kalender Event (`tanggal`, `jam`, `lokasi`, `jadwal`);
 *   - Format `{sesi}` yang selalu jelas untuk peserta (`Sesi - 1`, `Sesi - 2`, dst.).
 */
export const FOLLOW_UP_TEMPLATE_PLACEHOLDERS = [
  'nama',
  'order_id',
  'produk',
  'pengiklan',
  'jenis',
  'batch',
  'sesi',
  'kota',
  'tanggal',
  'jam',
  'lokasi',
  'jadwal',
  'nominal',
  'link',
] as const

export const FOLLOW_UP_SCHEDULE_PLACEHOLDERS = ['tanggal', 'jam', 'lokasi', 'jadwal'] as const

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
    if (!Number.isInteger(val) || val < 1 || val > 47) {
      return { ok: false, message: 'Mode Jam wajib diisi antara 1 sampai 47 jam (kurang dari 48 jam).' }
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
    if (!Number.isInteger(val) || val < 2 || val > 30) {
      return { ok: false, message: 'Mode Hari wajib diisi antara 2 sampai 30 hari (H+2 s.d. H+30).' }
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

  return { ok: false, message: 'Mode waktu untuk FU-1 s.d. FU-4 harus Jam (< 48 jam) atau Hari (≥ 2 hari).' }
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

/** Placeholder yang muncul di teks, termasuk yang tidak dikenal. */
export function listFollowUpPlaceholders(content: string): string[] {
  const found = new Set<string>()
  for (const match of content.matchAll(/\{\s*([a-zA-Z0-9_]+)\s*\}/g)) {
    const name = match[1]
    if (name !== undefined) found.add(name)
  }
  return [...found]
}

/** Apakah template membutuhkan data jadwal dari `event_calendar` (`{tanggal}`, `{jam}`, `{lokasi}`, `{jadwal}`). */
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
      message: `Placeholder tidak dikenal: ${unknown.map((name) => `{${name}}`).join(', ')}.`,
      unknown,
    }
  }

  const withoutPlaceholders = text.replace(/\{\s*[a-zA-Z0-9_]+\s*\}/g, '')
  if (withoutPlaceholders.includes('{') || withoutPlaceholders.includes('}')) {
    return { ok: false, message: 'Ada kurung kurawal yang tidak membentuk placeholder yang sah.' }
  }

  return { ok: true, placeholders: used as FollowUpPlaceholder[] }
}

/**
 * Ganti seluruh placeholder yang dikenal. `{sesi}` selalu dinormalisasi ke format
 * jelas `Sesi - 1` / `Sesi - 2`. Nilai kosong/hilang menjadi string kosong.
 */
export function renderFollowUpTemplate(content: string, values: FollowUpTemplateValues): string {
  const known = new Set<string>(FOLLOW_UP_TEMPLATE_PLACEHOLDERS)
  return content.replace(/\{\s*([a-zA-Z0-9_]+)\s*\}/g, (whole, name: string) => {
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
