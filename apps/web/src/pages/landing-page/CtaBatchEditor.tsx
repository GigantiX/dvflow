import { useState } from 'react'
import {
  CTA_DEFAULT_ACCENT_COLOR,
  CTA_DEFAULT_BUTTON_TEXT,
  CTA_DEFAULT_HEADING,
  CTA_TEMPLATES,
  buildCtaEmbedSnippet,
  normalizeCtaBatchKey,
  validateCtaBatchKey,
  validateCtaCheckoutUrl,
  type CalendarEventCandidate,
  type CtaBatchSummary,
  type CtaGlobalDefaults,
  type CtaSessionStatus,
  type CtaTemplateKey,
  type CtaThemeMode,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { FieldLabel, Select, TextInput } from '../../ui/Field'
import { useToast } from '../../ui/Toast'
import {
  createCtaBatch,
  updateCtaBatch,
  type CtaSessionDraftInput,
  type LpAdvertiserOption,
  type LpProductOption,
} from './api'
import { CtaCalendarModal } from './CtaCalendarModal'
import { CtaLivePreview } from './CtaLivePreview'

type EditableSession = CtaSessionDraftInput & { _uid: string; _ooTouched?: boolean }

function isOrderOnlineHost(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase()
    return host === 'orderonline.id' || host.endsWith('.orderonline.id')
  } catch {
    return false
  }
}

const CTA_COLOR_PRESETS = [
  { hex: '#16a34a', label: 'Hijau' },
  { hex: '#ea580c', label: 'Oranye' },
  { hex: '#2563eb', label: 'Biru' },
  { hex: '#dc2626', label: 'Merah' },
  { hex: '#eab308', label: 'Kuning' },
]

function makeUid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function emptySession(): EditableSession {
  return {
    _uid: makeUid(),
    title: '',
    event_date_label: '',
    event_time_label: '',
    event_location: '',
    badge_text: '',
    button_text: '',
    checkout_url: '',
    is_orderonline: false,
    status: 'open',
    source_event_id: null,
  }
}

function fromCalendarEvent(ev: CalendarEventCandidate): EditableSession {
  return {
    _uid: makeUid(),
    title: ev.suggested_title,
    event_date_label: ev.suggested_date_label,
    event_time_label: ev.suggested_time_label,
    event_location: ev.suggested_location,
    badge_text: '',
    button_text: '',
    checkout_url: '',
    is_orderonline: false,
    status: 'open',
    source_event_id: ev.id,
  }
}

export type CtaBatchPrefill = {
  name: string
  advertiserCode: string
  productCode?: string
  calendarEvents: CalendarEventCandidate[]
}

export function CtaBatchEditor({
  initialBatch,
  prefill,
  defaults,
  advertisers,
  products = [],
  scopedProductCode = '',
  lockedAdvertiserCode,
  publicBaseUrl,
  onSaved,
  onCancel,
}: {
  initialBatch: CtaBatchSummary | null
  prefill?: CtaBatchPrefill | null
  defaults: CtaGlobalDefaults
  advertisers: LpAdvertiserOption[]
  products?: LpProductOption[]
  scopedProductCode?: string
  lockedAdvertiserCode: string | null
  publicBaseUrl: string
  onSaved: (batch: CtaBatchSummary) => void
  onCancel: () => void
}) {
  const toast = useToast()
  const isEditing = initialBatch !== null
  // Saat buat CTA Section baru di scope 1 produk spesifik, produk otomatis terisi & terkunci.
  // Saat Edit CTA Section yang sudah jadi (atau di "Semua Produk"), produk tetap bisa diganti.
  const isProductLocked = !isEditing && scopedProductCode !== ''
  const defaultAdv =
    initialBatch?.advertiser_code ?? prefill?.advertiserCode ?? lockedAdvertiserCode ?? advertisers[0]?.code ?? ''
  const defaultProduct = isEditing
    ? (initialBatch?.product_code ?? '')
    : isProductLocked
      ? scopedProductCode
      : (prefill?.productCode ?? '')
  const defaultName = initialBatch?.name ?? prefill?.name ?? ''
  const defaultKey = initialBatch?.batch_key ?? (prefill?.name ? normalizeCtaBatchKey(prefill.name) : '')

  const [advertiserCode, setAdvertiserCode] = useState(defaultAdv)
  const [productCode, setProductCode] = useState(defaultProduct)
  const [name, setName] = useState(defaultName)
  const [batchKey, setBatchKey] = useState(defaultKey)
  const [keyTouched, setKeyTouched] = useState(isEditing)
  const [heading, setHeading] = useState(initialBatch?.heading ?? CTA_DEFAULT_HEADING)
  const [subheading, setSubheading] = useState(initialBatch?.subheading ?? '')
  const [defaultButtonText, setDefaultButtonText] = useState(
    initialBatch?.default_button_text ?? CTA_DEFAULT_BUTTON_TEXT,
  )
  const [accentColor, setAccentColor] = useState(initialBatch?.accent_color ?? CTA_DEFAULT_ACCENT_COLOR)
  const [templateKey, setTemplateKey] = useState<CtaTemplateKey>(initialBatch?.template_key ?? defaults.template_key)
  const [themeMode, setThemeMode] = useState<CtaThemeMode>(initialBatch?.theme_mode ?? defaults.theme_mode)

  const [sessions, setSessions] = useState<EditableSession[]>(() => {
    if (initialBatch) {
      return initialBatch.sessions.map((s) => ({
        _uid: s.id,
        title: s.title,
        event_date_label: s.event_date_label ?? '',
        event_time_label: s.event_time_label ?? '',
        event_location: s.event_location ?? '',
        subtitle: s.subtitle ?? '',
        badge_text: s.badge_text ?? '',
        button_text: s.button_text ?? '',
        checkout_url: s.checkout_url,
        is_orderonline: s.is_orderonline === true,
        _ooTouched: true,
        status: s.status,
        source_event_id: s.source_event_id,
      }))
    }
    if (prefill && prefill.calendarEvents.length > 0) {
      return prefill.calendarEvents.map(fromCalendarEvent)
    }
    return [emptySession()]
  })

  const [calendarOpen, setCalendarOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const validKey = validateCtaBatchKey(batchKey)
  const previewSnippet = buildCtaEmbedSnippet(publicBaseUrl, validKey ?? 'kode-batch-anda')

  function handleNameChange(next: string) {
    setName(next)
    if (!keyTouched) setBatchKey(normalizeCtaBatchKey(next))
  }

  function addManualSession() {
    setSessions((prev) => [...prev, emptySession()])
  }

  function importCalendarEvents(picked: CalendarEventCandidate[]) {
    setSessions((prev) => [...prev, ...picked.map(fromCalendarEvent)])
    toast.show(`${picked.length} jadwal dari Kalender Event ditambahkan. Lengkapi link Checkout tiap sesi.`, 'success')
  }

  function updateSession(index: number, patch: Partial<EditableSession>) {
    setSessions((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  }

  function moveSession(from: number, to: number) {
    if (to < 0 || to >= sessions.length || from === to) return
    setSessions((prev) => {
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      if (!moved) return prev
      next.splice(to, 0, moved)
      return next
    })
  }

  function removeSession(index: number) {
    setSessions((prev) => prev.filter((_, idx) => idx !== index))
  }

  const productOptions = (() => {
    const mapped = products.map((p) => ({ value: p.code, label: `${p.code} — ${p.name}` }))
    if (productCode !== '' && !mapped.some((opt) => opt.value.toUpperCase() === productCode.toUpperCase())) {
      const fallbackName = initialBatch?.product_name
      return [
        {
          value: productCode,
          label: fallbackName && fallbackName !== productCode ? `${productCode} — ${fallbackName}` : productCode,
        },
        ...mapped,
      ]
    }
    return mapped
  })()

  const lockedProductLabel =
    productOptions.find((opt) => opt.value.toUpperCase() === productCode.toUpperCase())?.label ?? productCode

  async function submit() {
    if (saving) return
    setFormError(null)
    if (!advertiserCode) return setFormError('Kode pengiklan wajib dipilih.')
    if (productOptions.length > 0 && !productCode) return setFormError('Produk wajib dipilih.')
    if (!name.trim()) return setFormError('Nama CTA Section wajib diisi.')
    if (!validKey) return setFormError('Kode Embed CTA Section harus 2–60 karakter (huruf kecil, angka, tanda hubung).')

    for (let i = 0; i < sessions.length; i += 1) {
      const s = sessions[i]!
      if (!s.title.trim()) return setFormError(`Judul jadwal ke-${i + 1} wajib diisi.`)
      if (!validateCtaCheckoutUrl(s.checkout_url)) {
        return setFormError(`Link CO jadwal ke-${i + 1} ("${s.title}") harus berupa URL https:// yang valid.`)
      }
    }

    setSaving(true)
    try {
      const payload = {
        advertiser_code: advertiserCode,
        product_code: productCode || null,
        name: name.trim(),
        batch_key: validKey,
        heading: heading.trim() || CTA_DEFAULT_HEADING,
        subheading: subheading.trim() || null,
        default_button_text: defaultButtonText.trim() || CTA_DEFAULT_BUTTON_TEXT,
        accent_color: accentColor,
        template_key: templateKey,
        theme_mode: themeMode,
        sessions: sessions.map((s) => ({
          title: s.title.trim(),
          event_date_label: (s.event_date_label ?? '').trim() || null,
          event_time_label: (s.event_time_label ?? '').trim() || null,
          event_location: (s.event_location ?? '').trim() || null,
          badge_text: (s.badge_text ?? '').trim() || null,
          button_text: (s.button_text ?? '').trim() || null,
          checkout_url: s.checkout_url.trim(),
          is_orderonline: s.is_orderonline === true,
          status: s.status,
          source_event_id: s.source_event_id ?? null,
        })),
      }
      const res = isEditing ? await updateCtaBatch(initialBatch.id, payload) : await createCtaBatch(payload)
      toast.show(
        res.synced_to_r2
          ? 'CTA Section disimpan & langsung disinkronkan ke R2.'
          : 'CTA Section disimpan di database (sinkronisasi R2 aktif otomatis setelah R2 terhubung).',
        'success',
      )
      onSaved(res.batch)
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan CTA Section.'
      setFormError(msg)
      toast.show(msg, 'danger')
    } finally {
      setSaving(false)
    }
  }

  const existingEventIds = new Set(
    sessions.map((s) => s.source_event_id).filter((id): id is string => typeof id === 'string' && id !== ''),
  )

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div>
          <h2 className="text-[16px] font-bold text-ink">
            {isEditing ? `Edit CTA Section: ${initialBatch.name}` : `Susun CTA Section: ${name || 'Baru'}`}
          </h2>
          <p className="text-[12px] text-ink-soft">
            Atur template, Light/Dark mode, warna tombol CTA, dan daftar sesi jadwal. Pratinjau di samping memperlihatkan hasil asli di LP.
          </p>
        </div>
        <Button variant="secondary" size="sm" disabled={saving} onClick={onCancel}>
          Kembali
        </Button>
      </div>

      {formError ? (
        <div className="rounded-sm border border-danger/40 bg-danger/10 px-3 py-2 text-[12px] font-medium text-danger">
          {formError}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Kolom Kiri: Form Pengaturan & Sesi */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* Template & Tema Khusus CTA Section Ini */}
          <div className="flex flex-col gap-3 rounded-lg border border-line bg-soft/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-bold text-ink">Tampilan Template CTA Section</p>
                <p className="text-[11px] text-ink-soft">
                  Otomatis mengikuti default, namun bebas diubah khusus untuk CTA Section ini (Pure Static CSS — aman di semua platform LP).
                </p>
              </div>
              <div className="inline-flex rounded-sm border border-line bg-card p-0.5 text-[12px]">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setThemeMode('light')}
                  className={`rounded-xs px-3 py-1 font-semibold transition-colors ${
                    themeMode === 'light' ? 'bg-primary text-white' : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  Light Mode
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setThemeMode('dark')}
                  className={`rounded-xs px-3 py-1 font-semibold transition-colors ${
                    themeMode === 'dark' ? 'bg-primary text-white' : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  Dark Mode
                </button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              {CTA_TEMPLATES.map((tpl) => {
                const active = templateKey === tpl.key
                return (
                  <button
                    key={tpl.key}
                    type="button"
                    disabled={saving}
                    onClick={() => setTemplateKey(tpl.key)}
                    className={`flex flex-col gap-0.5 rounded-lg border p-2.5 text-left transition-colors ${
                      active
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                        : 'border-line bg-card hover:border-ink-muted'
                    }`}
                  >
                    <span className="text-[13px] font-bold text-ink">{tpl.name}</span>
                    <span className="text-[11px] text-ink-soft">{tpl.tagline}</span>
                  </button>
                )
              })}
            </div>

            {/* Warna Tombol CTA */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[12px] font-semibold text-ink-soft">Warna Tombol CTA:</span>
              {CTA_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.hex}
                  type="button"
                  disabled={saving}
                  title={preset.label}
                  onClick={() => setAccentColor(preset.hex)}
                  className={`h-6 w-6 rounded-full border-2 border-white shadow-xs transition-transform ${
                    accentColor.toLowerCase() === preset.hex ? 'scale-110 ring-2 ring-primary' : ''
                  }`}
                  style={{ backgroundColor: preset.hex }}
                />
              ))}
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-soft">
                <span>Custom:</span>
                <input
                  id="cta-accent"
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : CTA_DEFAULT_ACCENT_COLOR}
                  disabled={saving}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-7 w-9 cursor-pointer rounded-sm border border-line bg-card p-0.5"
                />
              </label>
            </div>
          </div>

          {/* Informasi Grup CTA Section */}
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {lockedAdvertiserCode ? (
              <div>
                <FieldLabel htmlFor="cta-adv-locked">Kode Pengiklan</FieldLabel>
                <div
                  id="cta-adv-locked"
                  className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
                >
                  {lockedAdvertiserCode}
                </div>
              </div>
            ) : (
              <Select
                id="cta-adv-code"
                label="Kode Pengiklan"
                value={advertiserCode}
                options={advertisers.map((a) => ({ value: a.code, label: `${a.code} — ${a.name}` }))}
                placeholder="Pilih pengiklan"
                disabled={saving}
                onChange={setAdvertiserCode}
              />
            )}

            {isProductLocked ? (
              <div>
                <FieldLabel htmlFor="cta-product-locked">Produk</FieldLabel>
                <div
                  id="cta-product-locked"
                  className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
                >
                  {lockedProductLabel}
                </div>
              </div>
            ) : productOptions.length > 0 ? (
              <Select
                id="cta-product-code"
                label="Produk"
                value={productCode}
                options={productOptions}
                placeholder="Pilih produk"
                disabled={saving}
                onChange={setProductCode}
              />
            ) : null}

            <TextInput
              id="cta-name"
              label="Nama CTA Section (Grup)"
              value={name}
              placeholder="mis. Batch 15 — Kelas Shopee"
              maxLength={160}
              disabled={saving}
              onChange={handleNameChange}
            />

            <TextInput
              id="cta-key"
              label="Kode Embed CTA Section"
              value={batchKey}
              placeholder="mis. shopee-b15"
              maxLength={60}
              disabled={saving}
              error={batchKey !== '' && !validKey ? 'Huruf kecil, angka, dan tanda hubung (2–60 karakter).' : null}
              onChange={(raw) => {
                setKeyTouched(true)
                setBatchKey(raw.toLowerCase().replace(/[^a-z0-9-]/g, '-'))
              }}
            />

            <TextInput
              id="cta-heading"
              label="Judul Blok Jadwal di LP"
              value={heading}
              maxLength={160}
              disabled={saving}
              onChange={setHeading}
            />

            <TextInput
              id="cta-subheading"
              label="Subjudul / Catatan (opsional)"
              value={subheading}
              placeholder="mis. Pastikan tanggal, jam, dan lokasi sesuai"
              maxLength={300}
              disabled={saving}
              onChange={setSubheading}
            />

            <TextInput
              id="cta-default-btn"
              label="Teks Tombol Default"
              value={defaultButtonText}
              maxLength={60}
              disabled={saving}
              onChange={setDefaultButtonText}
            />
          </div>

          {/* Daftar Sesi Jadwal */}
          <div className="flex flex-col gap-3 rounded-lg border border-line bg-soft/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-bold text-ink">Daftar Sesi Jadwal ({sessions.length})</p>
                <p className="text-[12px] text-ink-soft">
                  Susun info vertikal (Judul, Tanggal, Jam, Lokasi), badge di atas tombol, dan link Checkout tiap sesi.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={saving || !advertiserCode}
                  onClick={() => setCalendarOpen(true)}
                >
                  Cek Kalender Event
                </Button>
                <Button variant="primary" size="sm" disabled={saving} onClick={addManualSession}>
                  + Tambah Jadwal Manual
                </Button>
              </div>
            </div>

            {sessions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line bg-card p-6 text-center text-[12px] text-ink-soft">
                Belum ada jadwal di CTA Section ini. Klik <strong>Cek Kalender Event</strong> atau{' '}
                <strong>+ Tambah Jadwal Manual</strong>.
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {sessions.map((session, index) => (
                  <div key={session._uid} className="flex flex-col gap-2.5 rounded-lg border border-line bg-card p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="grid h-6 w-6 place-items-center rounded-full bg-soft text-[12px] font-bold text-ink">
                          {index + 1}
                        </span>
                        {session.source_event_id ? (
                          <Badge tone="primary">Dari Kalender Event</Badge>
                        ) : (
                          <Badge tone="neutral">Manual</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={saving || index === 0}
                          onClick={() => moveSession(index, index - 1)}
                        >
                          ↑
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={saving || index === sessions.length - 1}
                          onClick={() => moveSession(index, index + 1)}
                        >
                          ↓
                        </Button>
                        <Button variant="ghost" size="sm" disabled={saving} onClick={() => removeSession(index)}>
                          Hapus
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-2.5 md:grid-cols-2">
                      <TextInput
                        id={`cta-s-title-${index}`}
                        label="Judul Jadwal"
                        value={session.title}
                        placeholder="mis. Seminar Jakarta"
                        disabled={saving}
                        onChange={(val) => updateSession(index, { title: val })}
                      />
                      <TextInput
                        id={`cta-s-date-${index}`}
                        label="Tanggal"
                        value={session.event_date_label ?? ''}
                        placeholder="mis. Sabtu, 20 Des 2026"
                        disabled={saving}
                        onChange={(val) => updateSession(index, { event_date_label: val })}
                      />
                      <TextInput
                        id={`cta-s-time-${index}`}
                        label="Jam"
                        value={session.event_time_label ?? ''}
                        placeholder="mis. 10:00 WIB"
                        disabled={saving}
                        onChange={(val) => updateSession(index, { event_time_label: val })}
                      />
                      <TextInput
                        id={`cta-s-loc-${index}`}
                        label="Lokasi"
                        value={session.event_location ?? ''}
                        placeholder="mis. Hotel Aston Rasuna, Jakarta Selatan"
                        disabled={saving}
                        onChange={(val) => updateSession(index, { event_location: val })}
                      />
                      <div>
                        <TextInput
                          id={`cta-s-url-${index}`}
                          label="Link Checkout"
                          value={session.checkout_url}
                          placeholder="https://orderonline.id/..."
                          disabled={saving}
                          error={
                            session.checkout_url.trim() !== '' && !validateCtaCheckoutUrl(session.checkout_url)
                              ? 'Wajib diawali https://'
                              : null
                          }
                          onChange={(val) => {
                            const patch: Partial<EditableSession> = { checkout_url: val }
                            if (!session._ooTouched && isOrderOnlineHost(val)) {
                              patch.is_orderonline = true
                            }
                            updateSession(index, patch)
                          }}
                        />
                        <label className="mt-1.5 inline-flex cursor-pointer items-center gap-2 text-[12px] font-medium text-ink">
                          <input
                            id={`cta-s-oo-${index}`}
                            type="checkbox"
                            checked={session.is_orderonline === true}
                            disabled={saving}
                            onChange={(e) =>
                              updateSession(index, { is_orderonline: e.target.checked, _ooTouched: true })
                            }
                            className="h-4 w-4 accent-primary"
                          />
                          <span>
                            Link OrderOnline{' '}
                            <span className="font-normal text-ink-soft">
                              (class <code className="font-mono text-[11px]">oo-link</code> + tracking UTM, fbp, fbc, fbclid)
                            </span>
                          </span>
                        </label>
                      </div>
                      <Select
                        id={`cta-s-status-${index}`}
                        label="Status Jadwal"
                        value={session.status}
                        disabled={saving}
                        options={[
                          { value: 'open', label: 'Buka (Open — Tombol Aktif)' },
                          { value: 'sold_out', label: 'Sold Out (Tampil Penuh)' },
                          { value: 'hidden', label: 'Sembunyikan (Hide di LP)' },
                        ]}
                        onChange={(val) => updateSession(index, { status: val as CtaSessionStatus })}
                      />
                      <TextInput
                        id={`cta-s-badge-${index}`}
                        label="Badge / Bump di Atas CTA (opsional)"
                        value={session.badge_text ?? ''}
                        placeholder="mis. Sisa 6 Kursi atau Favorit"
                        maxLength={60}
                        disabled={saving}
                        onChange={(val) => updateSession(index, { badge_text: val })}
                      />
                      <TextInput
                        id={`cta-s-btn-${index}`}
                        label="Teks Tombol Khusus (opsional)"
                        value={session.button_text ?? ''}
                        placeholder={defaultButtonText || CTA_DEFAULT_BUTTON_TEXT}
                        maxLength={60}
                        disabled={saving}
                        onChange={(val) => updateSession(index, { button_text: val })}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Preview Embed Code Singkat */}
          <div className="rounded-lg border border-line bg-soft/40 p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-ink-soft">
                Embed Code Singkat (Scalev, OrderOnline, Berdu, WordPress, Wix, HTML)
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(previewSnippet)
                  toast.show('Embed code disalin.', 'success')
                }}
              >
                Salin Embed Code
              </Button>
            </div>
            <pre className="overflow-x-auto rounded bg-card p-2.5 font-mono text-[11px] text-ink">{previewSnippet}</pre>
          </div>
        </div>

        {/* Kolom Kanan: Live Preview WYSIWYG */}
        <div className="xl:sticky xl:top-4 xl:self-start">
          <CtaLivePreview
            heading={heading}
            subheading={subheading}
            defaultButtonText={defaultButtonText}
            accentColor={accentColor}
            templateKey={templateKey}
            themeMode={themeMode}
            sessions={sessions.map((s) => ({
              title: s.title,
              date_label: s.event_date_label,
              time_label: s.event_time_label,
              location: s.event_location,
              subtitle: s.subtitle,
              badge_text: s.badge_text,
              button_text: s.button_text,
              status: s.status,
            }))}
            defaultViewport="mobile"
          />
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
        <Button variant="secondary" disabled={saving} onClick={onCancel}>
          Batal
        </Button>
        <Button variant="primary" disabled={saving} onClick={() => void submit()}>
          {saving ? 'Menyimpan…' : isEditing ? 'Simpan Perubahan CTA Section' : 'Simpan CTA Section'}
        </Button>
      </div>

      <CtaCalendarModal
        open={calendarOpen}
        advertiserCode={advertiserCode}
        productCode={productCode || scopedProductCode || undefined}
        existingEventIds={existingEventIds}
        onClose={() => setCalendarOpen(false)}
        onImport={importCalendarEvents}
      />
    </Card>
  )
}
