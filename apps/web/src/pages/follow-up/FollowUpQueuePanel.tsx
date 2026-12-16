import { useEffect, useState } from 'react'
import { FOLLOW_UP_SLOTS } from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  bulkEnqueueFollowUp,
  cancelFollowUpQueueItem,
  cancelProductFollowUpQueue,
  fetchFollowUpQueue,
  retryFollowUpQueueItem,
  saveFollowUpAutoRule,
  saveFollowUpQueueSettings,
  type BulkFollowUpDryRunResult,
  type FollowUpQueueOverview,
  type FollowUpQueueProductSummary,
} from '../../lib/follow-up'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card, CardHeader } from '../../ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { Select, TextInput } from '../../ui/Field'
import { useToast } from '../../ui/Toast'

function priorityBadge(priority: number, triggerSource?: string) {
  if (priority <= 10) return <Badge tone="success">Prioritas #1 · Paid</Badge>
  if (priority <= 20) return <Badge tone="warning">Prioritas #2 · Pending</Badge>
  if (triggerSource === 'broadcast') return <Badge tone="neutral">Prioritas #3 · Broadcast</Badge>
  return <Badge tone="neutral">Prioritas #3 · Massal</Badge>
}

function statusBadge(status: string) {
  if (status === 'sent') return <Badge tone="success">Terkirim</Badge>
  if (status === 'processing') return <Badge tone="primary">Mengirim…</Badge>
  if (status === 'queued') return <Badge tone="warning">Menunggu</Badge>
  if (status === 'failed') return <Badge tone="danger">Gagal</Badge>
  return <Badge tone="neutral">Dibatalkan</Badge>
}

export function FollowUpQueuePanel({ defaultProductCode = '' }: { defaultProductCode?: string }) {
  const toast = useToast()
  const [data, setData] = useState<FollowUpQueueOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Filter monitor antrean
  const [productFilter, setProductFilter] = useState(defaultProductCode)
  const [statusFilter, setStatusFilter] = useState('all')
  const [busyKey, setBusyKey] = useState<string | null>(null)

  // Draft delay per produk
  const [delayDrafts, setDelayDrafts] = useState<Record<string, { min: string; max: string }>>({})

  // Form Auto-Rule
  const [ruleProduct, setRuleProduct] = useState(defaultProductCode)
  const [ruleStatus, setRuleStatus] = useState<'Paid' | 'Pending'>('Paid')
  const [ruleSlot, setRuleSlot] = useState('1')
  const [ruleDelayMin, setRuleDelayMin] = useState('0')
  const [savingRule, setSavingRule] = useState(false)

  // Form FU Massal (Bulk Enqueue)
  const [bulkProduct, setBulkProduct] = useState(defaultProductCode)
  const [bulkSlot, setBulkSlot] = useState('1')
  const [bulkStatus, setBulkStatus] = useState('Paid')
  const [bulkBatch, setBulkBatch] = useState('')
  const [bulkSession, setBulkSession] = useState('')
  const [bulkCity, setBulkCity] = useState('')
  const [skipAlreadySent, setSkipAlreadySent] = useState(true)
  const [dryRunResult, setDryRunResult] = useState<BulkFollowUpDryRunResult | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchFollowUpQueue({
      product: productFilter || undefined,
      status: statusFilter === 'all' ? undefined : statusFilter,
    })
      .then((res) => {
        if (cancelled) return
        setData(res)
        const nextDrafts: Record<string, { min: string; max: string }> = {}
        for (const s of res.summary_by_product) {
          nextDrafts[s.product_code] = { min: String(s.min_delay_seconds), max: String(s.max_delay_seconds) }
        }
        setDelayDrafts(nextDrafts)
        const firstProd = res.products[0]?.code ?? ''
        setRuleProduct((prev) => prev || defaultProductCode || firstProd)
        setBulkProduct((prev) => prev || defaultProductCode || firstProd)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Gagal memuat antrean Follow-Up.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [productFilter, statusFilter, reloadTick, defaultProductCode])

  async function saveProductSettings(summary: FollowUpQueueProductSummary, nextPaused?: boolean) {
    const key = `cfg:${summary.product_code}`
    if (busyKey) return
    const draft = delayDrafts[summary.product_code] ?? {
      min: String(summary.min_delay_seconds),
      max: String(summary.max_delay_seconds),
    }
    const minSec = Number(draft.min)
    const maxSec = Number(draft.max)
    if (!Number.isFinite(minSec) || !Number.isFinite(maxSec) || minSec < 3 || maxSec < minSec) {
      toast.show('Jeda acak tidak valid (minimal 3 detik, dan Maks >= Min).', 'danger')
      return
    }
    setBusyKey(key)
    try {
      await saveFollowUpQueueSettings({
        product_code: summary.product_code,
        min_delay_seconds: minSec,
        max_delay_seconds: maxSec,
        is_paused: nextPaused !== undefined ? nextPaused : summary.is_paused,
      })
      toast.show(
        nextPaused === true
          ? `Antrean ${summary.product_code} dijeda.`
          : nextPaused === false
            ? `Antrean ${summary.product_code} dilanjutkan.`
            : `Jeda acak ${summary.product_code} diperbarui (${minSec}–${maxSec} detik).`,
        'success',
      )
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menyimpan setelan antrean.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  async function handleAddOrToggleRule(input: {
    product_code: string
    trigger_status: 'Pending' | 'Paid'
    slot: number
    delay_minutes: number
    is_active: boolean
  }) {
    setSavingRule(true)
    try {
      await saveFollowUpAutoRule(input)
      toast.show(
        `Auto-FU ${input.product_code} (${input.trigger_status} → F${input.slot}) ${input.is_active ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'success',
      )
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menyimpan aturan auto-FU.', 'danger')
    } finally {
      setSavingRule(false)
    }
  }

  async function runBulk(dryRun: boolean) {
    if (!bulkProduct || bulkBusy) return
    setBulkBusy(true)
    try {
      const res = await bulkEnqueueFollowUp({
        product_code: bulkProduct,
        slot: Number(bulkSlot),
        app_status: bulkStatus === 'all' ? undefined : bulkStatus,
        batch: bulkBatch.trim() || undefined,
        session: bulkSession.trim() || undefined,
        city: bulkCity.trim() || undefined,
        skip_already_sent: skipAlreadySent,
        dry_run: dryRun,
      })
      if (res.dry_run) {
        setDryRunResult(res)
      } else {
        setDryRunResult(null)
        toast.show(
          `${res.enqueued_count} peserta masuk ke antrean produk ${bulkProduct} (dikirim 1-per-1 dengan jeda manusiawi).`,
          'success',
        )
        setReloadTick((t) => t + 1)
      }
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal memproses FU massal.', 'danger')
    } finally {
      setBulkBusy(false)
    }
  }

  async function handleCancelItem(id: string) {
    if (busyKey) return
    setBusyKey(id)
    try {
      await cancelFollowUpQueueItem(id)
      toast.show('Antrean dibatalkan.', 'success')
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal membatalkan antrean.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  async function handleRetryItem(id: string) {
    if (busyKey) return
    setBusyKey(id)
    try {
      await retryFollowUpQueueItem(id)
      toast.show('Antrean dijadwalkan ulang.', 'success')
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mencoba ulang antrean.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  async function handleCancelAllProduct(productCode: string) {
    if (busyKey) return
    setBusyKey(`clear:${productCode}`)
    try {
      await cancelProductFollowUpQueue(productCode)
      toast.show(`Seluruh antrean menunggu untuk ${productCode} dibatalkan.`, 'success')
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal membatalkan antrean produk.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  if (loading && !data) {
    return (
      <Card>
        <SkeletonRows rows={5} />
      </Card>
    )
  }
  if (error || !data) {
    return (
      <ErrorState
        message={error ?? 'Gagal memuat antrean Follow-Up.'}
        action={
          <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
            Coba lagi
          </Button>
        }
      />
    )
  }

  const productOptions = data.products.map((p) => ({ value: p.code, label: `${p.code} — ${p.name}` }))
  const slotOptions = FOLLOW_UP_SLOTS.map((s) => ({ value: String(s), label: `F${s}` }))

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Ringkasan & Kontrol Jeda Manusiawi per Produk */}
      <Card className="flex flex-col gap-3">
        <CardHeader
          title="Antrean Spesifik per Produk & Jeda Manusiawi"
          description="Setiap produk memiliki antrean sendiri. Pembayaran Paid (Prioritas #1) otomatis menyalip ke urutan terdepan di atas antrean FU massal."
          action={
            <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
              Refresh
            </Button>
          }
        />

        <div className="grid gap-3 lg:grid-cols-2">
          {data.summary_by_product.map((s) => {
            const draft = delayDrafts[s.product_code] ?? {
              min: String(s.min_delay_seconds),
              max: String(s.max_delay_seconds),
            }
            const busy = busyKey === `cfg:${s.product_code}` || busyKey === `clear:${s.product_code}`
            return (
              <div key={s.product_code} className="flex flex-col gap-2.5 rounded-lg border border-line bg-soft/30 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[14px] font-bold text-ink">
                      {s.product_code} — {s.product_name}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <Badge tone="warning">{s.queued_count} Menunggu</Badge>
                      <Badge tone="success">{s.sent_today_count} Terkirim Hari Ini</Badge>
                      {s.failed_count > 0 ? <Badge tone="danger">{s.failed_count} Gagal</Badge> : null}
                      {s.is_paused ? <Badge tone="neutral">Dijeda</Badge> : <Badge tone="primary">Aktif</Badge>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void saveProductSettings(s, !s.is_paused)}
                    >
                      {s.is_paused ? 'Lanjutkan' : 'Jeda'}
                    </Button>
                    {s.queued_count > 0 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleCancelAllProduct(s.product_code)}
                      >
                        Kosongkan Antrean
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-end gap-2 border-t border-line pt-2.5">
                  <div className="w-24">
                    <TextInput
                      id={`fu-min-${s.product_code}`}
                      label="Min (detik)"
                      value={draft.min}
                      onChange={(val) =>
                        setDelayDrafts((prev) => ({ ...prev, [s.product_code]: { ...draft, min: val } }))
                      }
                    />
                  </div>
                  <div className="w-24">
                    <TextInput
                      id={`fu-max-${s.product_code}`}
                      label="Max (detik)"
                      value={draft.max}
                      onChange={(val) =>
                        setDelayDrafts((prev) => ({ ...prev, [s.product_code]: { ...draft, max: val } }))
                      }
                    />
                  </div>
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => void saveProductSettings(s)}>
                    Simpan Jeda
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      {/* 2. Aturan Auto-Trigger Perubahan Status Order */}
      <Card className="flex flex-col gap-3">
        <CardHeader
          title="Auto-Trigger Perubahan Status Order (Paid & Pending)"
          description="Saat order masuk atau berubah status menjadi Paid, langsung antre di Prioritas #1 (menyalip FU massal). Antrean Pending otomatis batal jika order sudah Paid/Cancelled."
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <Select
            id="fu-rule-prod"
            label="Produk"
            value={ruleProduct}
            options={productOptions}
            onChange={setRuleProduct}
          />
          <Select
            id="fu-rule-status"
            label="Saat Status Order Menjadi"
            value={ruleStatus}
            options={[
              { value: 'Paid', label: 'Paid (Prioritas #1 — VIP)' },
              { value: 'Pending', label: 'Pending (Prioritas #2)' },
            ]}
            onChange={(v) => setRuleStatus(v as 'Paid' | 'Pending')}
          />
          <Select id="fu-rule-slot" label="Kirim Template" value={ruleSlot} options={slotOptions} onChange={setRuleSlot} />
          <TextInput
            id="fu-rule-delay"
            label="Delay (menit, 0 = segera)"
            value={ruleDelayMin}
            onChange={setRuleDelayMin}
          />
          <Button
            variant="primary"
            size="sm"
            loading={savingRule}
            onClick={() =>
              void handleAddOrToggleRule({
                product_code: ruleProduct,
                trigger_status: ruleStatus,
                slot: Number(ruleSlot),
                delay_minutes: Math.max(0, Number(ruleDelayMin) || 0),
                is_active: true,
              })
            }
          >
            + Aktifkan Auto-FU
          </Button>
        </div>

        {data.auto_rules.length === 0 ? (
          <p className="text-[12px] text-ink-soft">
            Belum ada aturan Auto-Trigger aktif. Aktifkan di atas saat Anda siap menyalakan pengiriman otomatis dari Apps.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {data.auto_rules.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-soft/20 px-3 py-2 text-[12px]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="primary">{rule.product_code}</Badge>
                  {rule.trigger_status === 'Paid' ? (
                    <Badge tone="success">Status Paid (#1)</Badge>
                  ) : (
                    <Badge tone="warning">Status Pending (#2)</Badge>
                  )}
                  <span className="font-semibold text-ink">
                    → Template F{rule.slot} ({rule.delay_minutes === 0 ? 'segera' : `+${rule.delay_minutes} menit`})
                  </span>
                </div>
                <Button
                  variant={rule.is_active ? 'secondary' : 'primary'}
                  size="sm"
                  disabled={savingRule}
                  onClick={() =>
                    void handleAddOrToggleRule({
                      product_code: rule.product_code,
                      trigger_status: rule.trigger_status,
                      slot: rule.slot,
                      delay_minutes: rule.delay_minutes,
                      is_active: !rule.is_active,
                    })
                  }
                >
                  {rule.is_active ? 'Aktif (Matikan)' : 'Nonaktif (Nyalakan)'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 3. Kirim FU Massal (Bulk Enqueue) */}
      <Card className="flex flex-col gap-3">
        <CardHeader
          title="Pengiriman FU Massal ke Antrean Produk"
          description="Pilih sasaran peserta lalu masukkan ke antrean produk. Pesan dikirim 1-per-1 dengan jeda manusiawi dan selalu memberi jalan untuk pembayaran Paid baru."
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Select id="fu-bulk-prod" label="Produk" value={bulkProduct} options={productOptions} onChange={(v) => { setBulkProduct(v); setDryRunResult(null) }} />
          <Select id="fu-bulk-slot" label="Template" value={bulkSlot} options={slotOptions} onChange={(v) => { setBulkSlot(v); setDryRunResult(null) }} />
          <Select
            id="fu-bulk-status"
            label="Status Order"
            value={bulkStatus}
            options={[
              { value: 'Paid', label: 'Paid saja' },
              { value: 'Pending', label: 'Pending saja' },
              { value: 'all', label: 'Semua Status' },
            ]}
            onChange={(v) => { setBulkStatus(v); setDryRunResult(null) }}
          />
          <TextInput id="fu-bulk-batch" label="Batch (opsional)" value={bulkBatch} placeholder="mis. 15" onChange={(v) => { setBulkBatch(v); setDryRunResult(null) }} />
          <TextInput id="fu-bulk-session" label="Sesi (opsional)" value={bulkSession} placeholder="mis. S1" onChange={(v) => { setBulkSession(v); setDryRunResult(null) }} />
          <TextInput id="fu-bulk-city" label="Kota (opsional)" value={bulkCity} placeholder="mis. Jakarta" onChange={(v) => { setBulkCity(v); setDryRunResult(null) }} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-[12px] text-ink-soft">
            <input
              type="checkbox"
              checked={skipAlreadySent}
              onChange={(e) => {
                setSkipAlreadySent(e.target.checked)
                setDryRunResult(null)
              }}
              className="h-4 w-4 accent-primary"
            />
            Lewati peserta yang sudah pernah menerima F{bulkSlot}
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" loading={bulkBusy} onClick={() => void runBulk(true)}>
              Cek Jumlah Target
            </Button>
            {dryRunResult && dryRunResult.eligible_count > 0 ? (
              <Button variant="primary" size="sm" loading={bulkBusy} onClick={() => void runBulk(false)}>
                Masukkan {dryRunResult.eligible_count} Peserta ke Antrean
              </Button>
            ) : null}
          </div>
        </div>

        {dryRunResult ? (
          <div className="rounded-lg border border-line bg-soft/30 p-3 text-[12px]">
            <p className="font-semibold text-ink">
              Cocok filter: {dryRunResult.matched_count} order → Siap masuk antrean:{' '}
              <span className="text-primary">{dryRunResult.eligible_count} peserta</span>
            </p>
            <p className="mt-0.5 text-ink-soft">
              Dilewati: {dryRunResult.skipped_sent_count} sudah pernah dikirim, {dryRunResult.skipped_queued_count} sudah di antrean,{' '}
              {dryRunResult.invalid_phone_count} nomor WA tidak valid.
            </p>
            {dryRunResult.sample.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {dryRunResult.sample.map((s) => (
                  <Badge key={s.order_id} tone="neutral">
                    {s.name ?? s.order_id} ({s.session || '-'} · {s.city || '-'})
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>

      {/* 4. Daftar Antrean Live */}
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[14px] font-bold text-ink">Monitor Antrean ({data.items.length})</h3>
          <div className="flex flex-wrap gap-2">
            <div className="w-44">
              <Select
                id="fu-q-filter-prod"
                ariaLabel="Filter produk antrean"
                value={productFilter}
                placeholder="Semua Produk"
                options={productOptions}
                onChange={setProductFilter}
              />
            </div>
            <div className="w-40">
              <Select
                id="fu-q-filter-status"
                ariaLabel="Filter status antrean"
                value={statusFilter}
                options={[
                  { value: 'all', label: 'Semua Status' },
                  { value: 'queued', label: 'Menunggu' },
                  { value: 'sent', label: 'Terkirim' },
                  { value: 'failed', label: 'Gagal' },
                  { value: 'cancelled', label: 'Dibatalkan' },
                ]}
                onChange={setStatusFilter}
              />
            </div>
          </div>
        </div>

        {data.items.length === 0 ? (
          <EmptyState
            title="Belum ada antrean Follow-Up"
            description="Antrean dari perubahan status otomatis, FU massal, maupun Modal Follow-Up akan tampil berurutan di sini."
          />
        ) : (
          <div className="flex flex-col gap-2">
            {data.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-2 rounded-lg border border-line bg-soft/20 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] font-bold text-ink">{item.customer_name ?? item.order_id}</span>
                    <Badge tone="primary">{item.product_code}</Badge>
                    {item.slot === 0 || item.trigger_source === 'broadcast' ? (
                      <Badge tone="primary">
                        Broadcast{item.broadcast_title ? ` · ${item.broadcast_title}` : ''}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">F{item.slot}</Badge>
                    )}
                    {priorityBadge(item.priority, item.trigger_source)}
                    {statusBadge(item.status)}
                  </div>
                  <p className="mt-1 text-[12px] text-ink-soft">
                    Order <span className="font-mono text-ink">{item.order_id}</span>
                    {item.order_batch ? ` · Batch ${item.order_batch}` : ''}
                    {item.order_session ? ` · ${item.order_session}` : ''}
                    {item.order_city ? ` · ${item.order_city}` : ''}
                    {item.sent_at
                      ? ` · Terkirim ${formatDateTime(item.sent_at)}`
                      : ` · Jadwal ${formatDateTime(item.scheduled_at)}`}
                  </p>
                  {item.last_error ? <p className="mt-0.5 text-[11px] text-danger">{item.last_error}</p> : null}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {item.status === 'queued' || item.status === 'failed' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyKey === item.id}
                      onClick={() => void handleCancelItem(item.id)}
                    >
                      Batalkan
                    </Button>
                  ) : null}
                  {item.status === 'failed' || item.status === 'cancelled' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busyKey === item.id}
                      onClick={() => void handleRetryItem(item.id)}
                    >
                      Coba Ulang
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
