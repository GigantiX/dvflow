import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FOLLOW_UP_TEMPLATE_MAX_LENGTH,
  buildFollowUpSampleValues,
  formatFollowUpBankAccounts,
  renderFollowUpTemplate,
  type FollowUpTemplateValues,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import {
  fetchFollowUpQueue,
  sendFollowUpBroadcast,
  type BroadcastCommitResult,
  type BroadcastDryRunResult,
  type BroadcastPaymentStatus,
  type FollowUpQueueOverview,
} from '../../lib/follow-up'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card, CardHeader } from '../../ui/Card'
import { ErrorState, SkeletonRows } from '../../ui/Feedback'
import { FieldLabel, Select, Textarea, TextInput } from '../../ui/Field'
import { useToast } from '../../ui/Toast'
import { FollowUpPlaceholderPicker } from './FollowUpPlaceholderPicker'
import { computeInsertAtCursor } from './insertAtCursor'
import { cn } from '../../ui/cn'

const PAYMENT_OPTIONS: Array<{ value: BroadcastPaymentStatus; label: string; hint: string }> = [
  { value: 'paid', label: 'Sudah Paid', hint: 'Hanya peserta lunas' },
  { value: 'unpaid', label: 'Belum Paid (Pending)', hint: 'Hanya peserta belum bayar' },
  { value: 'both', label: 'Keduanya (Paid & Pending)', hint: 'Semua aktif, kecuali Cancelled/Refund' },
]

export function BroadcastPanel({
  productCode,
  isProductLocked = false,
  productOptions = [],
  onChangeProduct,
  onOpenQueue,
}: {
  productCode: string
  isProductLocked?: boolean
  productOptions?: Array<{ value: string; label: string }>
  onChangeProduct?: (code: string) => void
  onOpenQueue?: () => void
}) {
  const toast = useToast()
  const [selectedProduct, setSelectedProduct] = useState(productCode)
  const [overview, setOverview] = useState<FollowUpQueueOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Target filter (Produk ikut scope; Batch & Sesi bisa multi-pilih atau Semua)
  const [allBatches, setAllBatches] = useState(true)
  const [selectedBatches, setSelectedBatches] = useState<string[]>([])
  const [manualBatches, setManualBatches] = useState('')
  const [allEventTypes, setAllEventTypes] = useState(true)
  const [selectedEventTypes, setSelectedEventTypes] = useState<string[]>([])
  const [allSessions, setAllSessions] = useState(true)
  const [selectedSessions, setSelectedSessions] = useState<string[]>([])
  const [showMoreSessions, setShowMoreSessions] = useState(false)
  const [paymentStatus, setPaymentStatus] = useState<BroadcastPaymentStatus>('paid')
  const [city, setCity] = useState('')
  const [dedupeByPhone, setDedupeByPhone] = useState(true)

  // Konten pesan
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')

  // Dry-run & eksekusi
  const [busy, setBusy] = useState(false)
  const [dryRunResult, setDryRunResult] = useState<BroadcastDryRunResult | null>(null)
  const [lastSubmitted, setLastSubmitted] = useState<BroadcastCommitResult | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const cursorRef = useRef<{ start: number; end: number } | null>(null)

  useEffect(() => {
    if (productCode !== '') setSelectedProduct(productCode)
  }, [productCode])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchFollowUpQueue({ product: selectedProduct || undefined })
      .then((res) => {
        if (cancelled) return
        setOverview(res)
        if (!selectedProduct && res.products[0]) {
          setSelectedProduct(res.products[0].code)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Gagal memuat data batch & sesi.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedProduct, reloadTick])

  const effectiveProductOptions = useMemo(() => {
    if (productOptions.length > 0) return productOptions
    return (overview?.products ?? []).map((p) => ({ value: p.code, label: `${p.code} — ${p.name}` }))
  }, [productOptions, overview?.products])

  const availableBatches = overview?.batches ?? []
  const availableEventTypes = overview?.event_types ?? []
  const sessions = overview?.sessions ?? []

  const productDelaySummary = useMemo(
    () =>
      (overview?.summary_by_product ?? []).find(
        (s) => s.product_code.toUpperCase() === selectedProduct.toUpperCase(),
      ) ?? null,
    [overview?.summary_by_product, selectedProduct],
  )

  const resolvedBatches = useMemo(() => {
    const manualList = manualBatches
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    if (allBatches && manualList.length === 0) return []
    return [...new Set([...(allBatches ? [] : selectedBatches), ...manualList])]
  }, [allBatches, selectedBatches, manualBatches])

  const selectedProductObj = useMemo(
    () => overview?.products.find((p) => p.code.toUpperCase() === selectedProduct.toUpperCase()) ?? null,
    [overview?.products, selectedProduct],
  )
  const selectedProductName = selectedProductObj?.name ?? (selectedProduct || 'Nama Produk')
  const selectedProductBankAccounts = useMemo(
    () => formatFollowUpBankAccounts(selectedProductObj?.bank_accounts),
    [selectedProductObj?.bank_accounts],
  )

  const isWebinarPreview = !allEventTypes && selectedEventTypes.length === 1 && selectedEventTypes[0] === 'Webinar Online'
  const sampleValues = useMemo<FollowUpTemplateValues>(
    () =>
      buildFollowUpSampleValues({
        order_id: `${selectedProduct || 'DV03'}-283818331`,
        produk: selectedProductName,
        batch: resolvedBatches[0] || availableBatches[0] || '60',
        sesi: !allSessions && selectedSessions[0] ? selectedSessions[0] : 'Sesi - 1',
        jenis: !allEventTypes && selectedEventTypes[0] ? selectedEventTypes[0] : 'Seminar Offline',
        kota: isWebinarPreview ? '-' : city.trim() || 'Jakarta',
        venue: isWebinarPreview ? 'Zoom Meeting' : `Hotel Aston ${city.trim() || 'Jakarta'}`,
        jadwal: isWebinarPreview
          ? 'Sabtu, 20 Des 2026, 19:00 WIB — Zoom Meeting'
          : `Sabtu, 20 Des 2026, 10:00 WIB — Hotel Aston ${city.trim() || 'Jakarta'}`,
        'e-ticket': `${window.location.origin}/access/${selectedProduct || 'DV03'}-283818331`,
        ...(selectedProductBankAccounts ? { bank_accounts: selectedProductBankAccounts } : {}),
      }),
    [selectedProduct, selectedProductName, selectedProductBankAccounts, resolvedBatches, availableBatches, allSessions, selectedSessions, allEventTypes, selectedEventTypes, isWebinarPreview, city],
  )

  const livePreview = useMemo(
    () => renderFollowUpTemplate(message, sampleValues),
    [message, sampleValues],
  )

  function invalidatePreview() {
    setDryRunResult(null)
    setLastSubmitted(null)
  }

  function handleChangeProduct(code: string) {
    invalidatePreview()
    setSelectedProduct(code)
    setAllBatches(true)
    setSelectedBatches([])
    setManualBatches('')
    setAllEventTypes(true)
    setSelectedEventTypes([])
    onChangeProduct?.(code)
  }

  function toggleEventType(name: string) {
    invalidatePreview()
    setAllEventTypes(false)
    setSelectedEventTypes((prev) => {
      const next = prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
      if (next.length === 0) setAllEventTypes(true)
      return next
    })
  }

  function toggleBatch(batchCode: string) {
    invalidatePreview()
    setAllBatches(false)
    setSelectedBatches((prev) => {
      const next = prev.includes(batchCode)
        ? prev.filter((item) => item !== batchCode)
        : [...prev, batchCode]
      if (next.length === 0 && manualBatches.trim() === '') setAllBatches(true)
      return next
    })
  }

  function toggleSession(code: string) {
    invalidatePreview()
    setAllSessions(false)
    setSelectedSessions((prev) => {
      const next = prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
      if (next.length === 0) setAllSessions(true)
      return next
    })
  }

  function insertPlaceholder(name: string) {
    invalidatePreview()
    const el = textareaRef.current
    const liveSel =
      el && typeof document !== 'undefined' && document.activeElement === el
        ? { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 }
        : cursorRef.current

    let targetCaret: number | null = null
    setMessage((current) => {
      const { nextValue, nextCaret } = computeInsertAtCursor(
        current,
        `{{${name}}}`,
        liveSel,
        FOLLOW_UP_TEMPLATE_MAX_LENGTH,
      )
      targetCaret = nextCaret
      return nextValue
    })

    if (targetCaret !== null) {
      const caret = targetCaret
      cursorRef.current = { start: caret, end: caret }
      if (el && typeof window !== 'undefined') {
        const schedule = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame : (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 0)
        schedule(() => {
          el.focus()
          el.setSelectionRange(caret, caret)
        })
      }
    }
  }

  async function submitBroadcast(dryRun: boolean) {
    if (busy) return
    if (!selectedProduct) {
      toast.show('Pilih produk terlebih dahulu.', 'danger')
      return
    }
    if (!allBatches && resolvedBatches.length === 0) {
      toast.show('Pilih minimal satu batch atau aktifkan "Semua Batch".', 'danger')
      return
    }
    if (!allSessions && selectedSessions.length === 0) {
      toast.show('Pilih minimal satu sesi atau aktifkan "Semua Sesi".', 'danger')
      return
    }
    if (message.trim() === '') {
      toast.show('Isi pesan broadcast terlebih dahulu.', 'danger')
      return
    }

    setBusy(true)
    try {
      const res = await sendFollowUpBroadcast({
        product_code: selectedProduct,
        batches: resolvedBatches,
        sessions: allSessions ? [] : selectedSessions,
        ...(!allEventTypes && selectedEventTypes.length > 0 ? { event_types: selectedEventTypes } : {}),
        payment_status: paymentStatus,
        city: city.trim() || undefined,
        dedupe_by_phone: dedupeByPhone,
        title: title.trim() || undefined,
        message: message.trim(),
        dry_run: dryRun,
      })

      if (res.dry_run) {
        setDryRunResult(res)
        setLastSubmitted(null)
      } else {
        setDryRunResult(null)
        setLastSubmitted(res)
        toast.show(
          `${res.enqueued_count} pesan broadcast masuk ke antrean ${selectedProduct} (dikirim 1-per-1 mengikuti aturan random-delay).`,
          'success',
        )
      }
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal memproses broadcast.', 'danger')
    } finally {
      setBusy(false)
    }
  }

  if (loading && !overview) {
    return (
      <Card>
        <SkeletonRows rows={5} />
      </Card>
    )
  }

  if (error || !overview) {
    return (
      <ErrorState
        message={error ?? 'Gagal memuat halaman Broadcast Manual.'}
        action={
          <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
            Coba lagi
          </Button>
        }
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {lastSubmitted ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/40 bg-success-soft/60 px-3.5 py-2.5 text-[12px] text-ink">
          <div>
            <p className="font-semibold text-success">
              {lastSubmitted.enqueued_count} pesan broadcast berhasil masuk antrean {lastSubmitted.product_code}!
            </p>
            <p className="mt-0.5 text-ink-soft">
              Pesan dikirim otomatis 1-per-1 dengan jeda acak manusiawi dan tidak mengubah status F1–F6.
            </p>
          </div>
          {onOpenQueue ? (
            <Button variant="primary" size="sm" onClick={onOpenQueue}>
              Pantau di Antrean →
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* 1. Target Penerima Broadcast */}
      <Card className="flex flex-col gap-4">
        <CardHeader title="Broadcast Manual WhatsApp" />

        {/* Produk (mengikuti Product Scope) */}
        <div className="grid gap-3 sm:grid-cols-2 lg:items-end">
          <Select
            id="bc-product"
            label="1. Produk"
            value={selectedProduct}
            placeholder="Pilih produk"
            disabled={busy || isProductLocked}
            className={isProductLocked ? 'disabled:cursor-not-allowed disabled:!text-ink' : undefined}
            options={effectiveProductOptions}
            onChange={handleChangeProduct}
          />
          {productDelaySummary ? (
            <div className="flex h-9 flex-wrap items-center gap-2 rounded-sm border border-line bg-soft/50 px-3 text-[12px] text-ink-soft">
              <span>
                Jeda random-delay aktif:{' '}
                <strong className="text-ink">
                  {productDelaySummary.min_delay_seconds}–{productDelaySummary.max_delay_seconds} detik
                </strong>
              </span>
              {productDelaySummary.is_paused ? <Badge tone="warning">Antrean Dijeda</Badge> : null}
            </div>
          ) : null}
        </div>

        {/* Pilih Batch (Semua Batch atau Banyak Batch sekaligus) */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <FieldLabel htmlFor="bc-batches">
              2. Pilih Batch ({allBatches && resolvedBatches.length === 0 ? 'Semua Batch' : `${resolvedBatches.length} batch dipilih`})
            </FieldLabel>
            {availableBatches.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    invalidatePreview()
                    setAllBatches(false)
                    setSelectedBatches(availableBatches.slice(0, 20))
                  }}
                >
                  Pilih Semua ({Math.min(availableBatches.length, 20)})
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || (allBatches && manualBatches.trim() === '')}
                  onClick={() => {
                    invalidatePreview()
                    setAllBatches(true)
                    setSelectedBatches([])
                    setManualBatches('')
                  }}
                >
                  Reset ke Semua Batch
                </Button>
              </div>
            ) : null}
          </div>

          <div id="bc-batches" className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={allBatches && manualBatches.trim() === ''}
              disabled={busy}
              onClick={() => {
                invalidatePreview()
                setAllBatches(true)
                setSelectedBatches([])
                setManualBatches('')
              }}
              className={cn(
                'rounded-md border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                allBatches && manualBatches.trim() === ''
                  ? 'border-primary bg-primary text-white'
                  : 'border-line bg-card text-ink-soft hover:bg-soft hover:text-ink',
              )}
            >
              Semua Batch
            </button>
            {availableBatches.slice(0, 20).map((batchCode) => {
              const active = !allBatches && selectedBatches.includes(batchCode)
              return (
                <button
                  key={batchCode}
                  type="button"
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => toggleBatch(batchCode)}
                  className={cn(
                    'flex items-center gap-1 rounded-md border px-3 py-1.5 text-[12px] font-medium transition-colors',
                    active
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-line bg-card text-ink-soft hover:bg-soft hover:text-ink',
                  )}
                >
                  <span>{active ? '✓' : '+'}</span>
                  <span>Batch {batchCode}</span>
                </button>
              )
            })}
          </div>

          <div className="mt-2 max-w-md">
            <TextInput
              id="bc-batches-manual"
              label="Tambah nomor batch manual (opsional, pisahkan koma)"
              value={manualBatches}
              placeholder="mis. 58, 59, 60"
              disabled={busy}
              onChange={(val) => {
                invalidatePreview()
                setManualBatches(val)
                if (val.trim() !== '') setAllBatches(false)
              }}
            />
          </div>
        </div>

        {availableEventTypes.length > 0 ? (
          <div>
            <FieldLabel htmlFor="bc-event-types">Jenis Acara (opsional)</FieldLabel>
            <div id="bc-event-types" className="mt-1.5 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={allEventTypes}
                disabled={busy}
                onClick={() => {
                  invalidatePreview()
                  setAllEventTypes(true)
                  setSelectedEventTypes([])
                }}
                className={cn(
                  'rounded-md border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                  allEventTypes
                    ? 'border-primary bg-primary text-white'
                    : 'border-line bg-card text-ink-soft hover:bg-soft hover:text-ink',
                )}
              >
                Semua Jenis
              </button>
              {availableEventTypes.map((eventTypeName) => {
                const active = !allEventTypes && selectedEventTypes.includes(eventTypeName)
                return (
                  <button
                    key={eventTypeName}
                    type="button"
                    aria-pressed={active}
                    disabled={busy}
                    onClick={() => toggleEventType(eventTypeName)}
                    className={cn(
                      'flex items-center gap-1 rounded-md border px-3 py-1.5 text-[12px] font-medium transition-colors',
                      active
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-line bg-card text-ink-soft hover:bg-soft hover:text-ink',
                    )}
                  >
                    <span>{active ? '✓' : '+'}</span>
                    <span>{eventTypeName}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* Pilih Sesi (Semua Sesi atau pilih sesi tertentu — tampil 2 utama dulu agar ringkas) */}
        <div>
          <FieldLabel htmlFor="bc-sessions">3. Pilih Sesi</FieldLabel>
          <div id="bc-sessions" className="mt-1.5 flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={allSessions}
              disabled={busy}
              onClick={() => {
                invalidatePreview()
                setAllSessions(true)
                setSelectedSessions([])
              }}
              className={cn(
                'rounded-md border px-3 py-1.5 text-[12px] font-semibold transition-colors',
                allSessions
                  ? 'border-primary bg-primary text-white'
                  : 'border-line bg-card text-ink-soft hover:bg-soft hover:text-ink',
              )}
            >
              Semua Sesi
            </button>
            {(showMoreSessions ? sessions : sessions.slice(0, 2)).map((s) => {
              const active = !allSessions && selectedSessions.includes(s.code)
              return (
                <button
                  key={s.code}
                  type="button"
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => toggleSession(s.code)}
                  className={cn(
                    'flex items-center gap-1 rounded-md border px-3 py-1.5 text-[12px] font-medium transition-colors',
                    active
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-line bg-card text-ink-soft hover:bg-soft hover:text-ink',
                  )}
                >
                  <span>{active ? '✓' : '+'}</span>
                  <span>{s.name || s.code}</span>
                </button>
              )
            })}
            {sessions.length > 2 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowMoreSessions((v) => !v)}
                className="rounded-md border border-dashed border-line bg-soft/40 px-2.5 py-1.5 text-[12px] font-medium text-ink-soft hover:text-ink"
              >
                {showMoreSessions ? 'Ringkas' : `+${sessions.length - 2} Lainnya`}
              </button>
            ) : null}
          </div>
        </div>

        {/* Status Pembayaran */}
        <div>
          <FieldLabel htmlFor="bc-payment-status">4. Status Pembayaran</FieldLabel>
          <div id="bc-payment-status" className="mt-1.5 grid gap-2 sm:grid-cols-3">
            {PAYMENT_OPTIONS.map((opt) => {
              const active = paymentStatus === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => {
                    invalidatePreview()
                    setPaymentStatus(opt.value)
                  }}
                  className={cn(
                    'flex flex-col items-start rounded-md border px-3 py-2 text-left transition-colors',
                    active
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-line bg-card text-ink hover:bg-soft',
                  )}
                >
                  <span className="text-[13px] font-semibold">{opt.label}</span>
                  <span className="text-[11px] text-ink-soft">{opt.hint}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Filter Opsional */}
        <div className="grid gap-3 sm:grid-cols-2 lg:items-end">
          <TextInput
            id="bc-city"
            label="Kota (opsional)"
            value={city}
            placeholder="Kosongkan untuk semua kota"
            disabled={busy}
            onChange={(val) => {
              invalidatePreview()
              setCity(val)
            }}
          />
          <label className="flex h-9 cursor-pointer items-center gap-2 text-[12px] text-ink">
            <input
              type="checkbox"
              checked={dedupeByPhone}
              disabled={busy}
              onChange={(e) => {
                invalidatePreview()
                setDedupeByPhone(e.target.checked)
              }}
              className="h-4 w-4 accent-primary"
            />
            <span>1 nomor WA hanya terima 1 pesan (anti-dobel)</span>
          </label>
        </div>
      </Card>

      {/* 2. Isi Pesan Broadcast */}
      <Card className="flex flex-col gap-3">
        <CardHeader title="5. Isi Pesan Broadcast" />

        <TextInput
          id="bc-title"
          label="Judul / Catatan Broadcast (opsional — tampil di Monitor Antrean)"
          value={title}
          maxLength={120}
          placeholder="mis. Info Perubahan Jam Sesi 1 Batch 58-60"
          disabled={busy}
          onChange={setTitle}
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Textarea
              id="bc-message"
              label="Isi Pesan Broadcast"
              rows={8}
              maxLength={FOLLOW_UP_TEMPLATE_MAX_LENGTH}
              value={message}
              placeholder="Halo {{nama}}, kami menginformasikan bahwa..."
              disabled={busy}
              textareaRef={textareaRef}
              onSelectionChange={(el) => {
                cursorRef.current = { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 }
              }}
              onChange={(val) => {
                invalidatePreview()
                setMessage(val)
              }}
            />
            <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-ink-soft">
              <span className="tabular-nums">
                {message.length} / {FOLLOW_UP_TEMPLATE_MAX_LENGTH}
              </span>
            </div>
            <FollowUpPlaceholderPicker onPick={insertPlaceholder} disabled={busy} tone="pill" />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-ink-soft">Preview Pesan (contoh)</span>
            <div className="min-h-[196px] flex-1 rounded-md border border-line bg-page p-3">
              {message.trim() === '' ? (
                <p className="text-[12px] text-ink-soft">
                  Ketik isi pesan broadcast di samping untuk melihat pratinjau pesan WhatsApp.
                </p>
              ) : (
                <pre className="whitespace-pre-wrap break-words font-sans text-[13px] text-ink">
                  {livePreview}
                </pre>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="text-[11px] text-ink-soft">
            Broadcast masuk antrean <strong>Prioritas #3</strong> dengan aturan <strong>random-delay</strong> produk (order Paid baru tetap langsung menyalip di depan).
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" loading={busy} onClick={() => void submitBroadcast(true)}>
              Cek Jumlah Penerima
            </Button>
            {dryRunResult && dryRunResult.eligible_count > 0 ? (
              <Button variant="primary" size="sm" loading={busy} onClick={() => void submitBroadcast(false)}>
                Masukkan {dryRunResult.eligible_count} Penerima ke Antrean
              </Button>
            ) : null}
          </div>
        </div>

        {dryRunResult ? (
          <div className="rounded-lg border border-line bg-soft/40 p-3 text-[12px]">
            <p className="font-semibold text-ink">
              Cocok filter: {dryRunResult.matched_count} order → Siap masuk antrean:{' '}
              <span className="text-primary">{dryRunResult.eligible_count} penerima</span>
            </p>
            <p className="mt-0.5 text-ink-soft">
              Dilewati: {dryRunResult.skipped_duplicate_phone_count} nomor duplikat,{' '}
              {dryRunResult.invalid_phone_count} nomor WA tidak valid.
            </p>

            {dryRunResult.by_batch.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {dryRunResult.by_batch.map((row) => (
                  <Badge key={row.batch} tone="primary">
                    Batch {row.batch}: {row.count} penerima
                  </Badge>
                ))}
              </div>
            ) : null}

            {dryRunResult.sample.length > 0 ? (
              <div className="mt-2">
                <p className="mb-1 text-[11px] font-semibold text-ink-soft">Contoh penerima:</p>
                <div className="flex flex-wrap gap-1.5">
                  {dryRunResult.sample.map((s) => (
                    <Badge key={s.order_id} tone="neutral">
                      {s.name ?? s.order_id} (Batch {s.batch || '-'} · {s.session || '-'} · {s.app_status ?? '-'})
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            {dryRunResult.preview_message ? (
              <div className="mt-2.5 rounded-md border border-line bg-card p-2.5">
                <p className="mb-1 text-[11px] font-semibold text-ink-soft">
                  Contoh pesan untuk penerima pertama:
                </p>
                <pre className="whitespace-pre-wrap break-words font-sans text-[12px] text-ink">
                  {dryRunResult.preview_message}
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>
    </div>
  )
}
