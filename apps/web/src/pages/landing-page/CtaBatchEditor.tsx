import { useState } from 'react'
import {
  CTA_DEFAULT_ACCENT_COLOR,
  CTA_DEFAULT_BUTTON_TEXT,
  CTA_DEFAULT_HEADING,
  buildCtaEmbedSnippet,
  normalizeCtaBatchKey,
  validateCtaBatchKey,
  validateCtaCheckoutUrl,
  type CalendarEventCandidate,
  type CtaBatchSummary,
  type CtaSessionStatus,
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
} from './api'
import { CtaCalendarModal } from './CtaCalendarModal'

type EditableSession = CtaSessionDraftInput & { _uid: string }

function makeUid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export type CtaBatchPrefill = {
  name: string
  advertiserCode: string
  calendarEvents: CalendarEventCandidate[]
}

export function CtaBatchEditor({
  initialBatch,
  prefill,
  advertisers,
  lockedAdvertiserCode,
  publicBaseUrl,
  onSaved,
  onCancel,
}: {
  initialBatch: CtaBatchSummary | null
  prefill?: CtaBatchPrefill | null
  advertisers: LpAdvertiserOption[]
  lockedAdvertiserCode: string | null
  publicBaseUrl: string
  onSaved: (batch: CtaBatchSummary) => void
  onCancel: () => void
}) {
  const toast = useToast()
  const isEditing = initialBatch !== null
  const defaultAdv =
    initialBatch?.advertiser_code ?? prefill?.advertiserCode ?? lockedAdvertiserCode ?? advertisers[0]?.code ?? ''
  const defaultName = initialBatch?.name ?? prefill?.name ?? ''
  const defaultKey = initialBatch?.batch_key ?? (prefill?.name ? normalizeCtaBatchKey(prefill.name) : '')

  const [advertiserCode, setAdvertiserCode] = useState(defaultAdv)
  const [name, setName] = useState(defaultName)
  const [batchKey, setBatchKey] = useState(defaultKey)
  const [keyTouched, setKeyTouched] = useState(isEditing)
  const [heading, setHeading] = useState(initialBatch?.heading ?? CTA_DEFAULT_HEADING)
  const [subheading, setSubheading] = useState(initialBatch?.subheading ?? '')
  const [defaultButtonText, setDefaultButtonText] = useState(
    initialBatch?.default_button_text ?? CTA_DEFAULT_BUTTON_TEXT,
  )
  const [accentColor, setAccentColor] = useState(initialBatch?.accent_color ?? CTA_DEFAULT_ACCENT_COLOR)
  const [sessions, setSessions] = useState<EditableSession[]>(() => {
    if (initialBatch) {
      return initialBatch.sessions.map((s) => ({
        _uid: s.id,
        title: s.title,
        subtitle: s.subtitle ?? '',
        price_label: s.price_label ?? '',
        original_price_label: s.original_price_label ?? '',
        badge_text: s.badge_text ?? '',
        button_text: s.button_text ?? '',
        checkout_url: s.checkout_url,
        status: s.status,
        source_event_id: s.source_event_id,
      }))
    }
    if (prefill && prefill.calendarEvents.length > 0) {
      return prefill.calendarEvents.map((ev) => ({
        _uid: makeUid(),
        title: ev.suggested_title,
        subtitle: ev.suggested_subtitle,
        price_label: '',
        original_price_label: '',
        badge_text: ev.category,
        button_text: '',
        checkout_url: '',
        status: 'open' as CtaSessionStatus,
        source_event_id: ev.id,
      }))
    }
    // Mode buat manual (0 jadwal dari kalender): langsung sediakan 1 kontainer jadwal siap isi.
    return [
      {
        _uid: makeUid(),
        title: '',
        subtitle: '',
        price_label: '',
        original_price_label: '',
        badge_text: '',
        button_text: '',
        checkout_url: '',
        status: 'open' as CtaSessionStatus,
        source_event_id: null,
      },
    ]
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
    setSessions((prev) => [
      ...prev,
      {
        _uid: makeUid(),
        title: '',
        subtitle: '',
        price_label: '',
        original_price_label: '',
        badge_text: '',
        button_text: '',
        checkout_url: '',
        status: 'open',
        source_event_id: null,
      },
    ])
  }

  function importCalendarEvents(picked: CalendarEventCandidate[]) {
    setSessions((prev) => [
      ...prev,
      ...picked.map((ev) => ({
        _uid: makeUid(),
        title: ev.suggested_title,
        subtitle: ev.suggested_subtitle,
        price_label: '',
        original_price_label: '',
        badge_text: ev.category,
        button_text: '',
        checkout_url: '',
        status: 'open' as CtaSessionStatus,
        source_event_id: ev.id,
      })),
    ])
    toast.show(`${picked.length} jadwal dari Kalender Event ditambahkan. Lengkapi link Checkout OrderOnline tiap sesi.`, 'success')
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

  async function submit() {
    if (saving) return
    setFormError(null)
    if (!advertiserCode) return setFormError('Kode pengiklan wajib dipilih.')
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
        name: name.trim(),
        batch_key: validKey,
        heading: heading.trim() || CTA_DEFAULT_HEADING,
        subheading: subheading.trim() || null,
        default_button_text: defaultButtonText.trim() || CTA_DEFAULT_BUTTON_TEXT,
        accent_color: accentColor,
        sessions: sessions.map((s) => ({
          title: s.title.trim(),
          subtitle: (s.subtitle ?? '').trim() || null,
          price_label: (s.price_label ?? '').trim() || null,
          original_price_label: (s.original_price_label ?? '').trim() || null,
          badge_text: (s.badge_text ?? '').trim() || null,
          button_text: (s.button_text ?? '').trim() || null,
          checkout_url: s.checkout_url.trim(),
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
            Kelompokkan banyak kontainer sesi jadwal dalam 1 grup CTA Section. Toggle Sold Out / Hide kapan saja tanpa bongkar kode LP.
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

      {/* Informasi Batch */}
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
          placeholder="mis. Pilih kota atau sesi yang paling sesuai"
          maxLength={300}
          disabled={saving}
          onChange={setSubheading}
        />

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <TextInput
            id="cta-default-btn"
            label="Teks Tombol Default"
            value={defaultButtonText}
            maxLength={60}
            disabled={saving}
            onChange={setDefaultButtonText}
          />
          <div>
            <FieldLabel htmlFor="cta-accent">Warna</FieldLabel>
            <input
              id="cta-accent"
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : CTA_DEFAULT_ACCENT_COLOR}
              disabled={saving}
              onChange={(e) => setAccentColor(e.target.value)}
              className="h-9 w-11 cursor-pointer rounded-sm border border-line bg-card p-1"
            />
          </div>
        </div>
      </div>

      {/* Daftar Jadwal / Sesi */}
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-soft/30 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[13px] font-bold text-ink">Daftar Sesi Jadwal dalam CTA Section ({sessions.length})</p>
            <p className="text-[12px] text-ink-soft">
              Susun sesi jadwal dari Kalender Event atau tambah manual, lalu isi link Checkout OrderOnline / custom per sesi.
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
            Belum ada jadwal di batch ini. Klik <strong>Cek Kalender Event</strong> untuk mengambil jadwal otomatis atau{' '}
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
                    {session.source_event_id ? <Badge tone="primary">Dari Kalender Event</Badge> : <Badge tone="neutral">Manual</Badge>}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" disabled={saving || index === 0} onClick={() => moveSession(index, index - 1)}>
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
                    placeholder="mis. Seminar Jakarta — Sabtu, 20 Des 2026"
                    disabled={saving}
                    onChange={(val) => updateSession(index, { title: val })}
                  />
                  <TextInput
                    id={`cta-s-sub-${index}`}
                    label="Waktu / Lokasi / Info (opsional)"
                    value={session.subtitle ?? ''}
                    placeholder="mis. 10:00 WIB • Hotel Aston Jakarta"
                    disabled={saving}
                    onChange={(val) => updateSession(index, { subtitle: val })}
                  />
                  <TextInput
                    id={`cta-s-url-${index}`}
                    label="Link Checkout (OrderOnline / Custom https://)"
                    value={session.checkout_url}
                    placeholder="https://orderonline.id/..."
                    disabled={saving}
                    error={
                      session.checkout_url.trim() !== '' && !validateCtaCheckoutUrl(session.checkout_url)
                        ? 'Wajib diawali https://'
                        : null
                    }
                    onChange={(val) => updateSession(index, { checkout_url: val })}
                  />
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
                </div>

                <div className="grid gap-2.5 sm:grid-cols-4">
                  <TextInput
                    id={`cta-s-price-${index}`}
                    label="Harga (opsional)"
                    value={session.price_label ?? ''}
                    placeholder="mis. Rp 149.000"
                    disabled={saving}
                    onChange={(val) => updateSession(index, { price_label: val })}
                  />
                  <TextInput
                    id={`cta-s-orig-${index}`}
                    label="Harga Coret (opsional)"
                    value={session.original_price_label ?? ''}
                    placeholder="mis. Rp 299.000"
                    disabled={saving}
                    onChange={(val) => updateSession(index, { original_price_label: val })}
                  />
                  <TextInput
                    id={`cta-s-badge-${index}`}
                    label="Badge (opsional)"
                    value={session.badge_text ?? ''}
                    placeholder="mis. Sisa 5 Kursi"
                    disabled={saving}
                    onChange={(val) => updateSession(index, { badge_text: val })}
                  />
                  <TextInput
                    id={`cta-s-btn-${index}`}
                    label="Teks Tombol Khusus"
                    value={session.button_text ?? ''}
                    placeholder={defaultButtonText || CTA_DEFAULT_BUTTON_TEXT}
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
          <span className="text-[12px] font-semibold text-ink-soft">Embed Code Singkat (untuk LP HTML / LP Eksternal)</span>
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
        existingEventIds={existingEventIds}
        onClose={() => setCalendarOpen(false)}
        onImport={importCalendarEvents}
      />
    </Card>
  )
}
