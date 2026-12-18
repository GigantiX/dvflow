import { useEffect, useState } from 'react'
import { formatFollowUpSlotLabel } from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  cancelFollowUpQueueItem,
  cancelProductFollowUpQueue,
  fetchFollowUpQueue,
  retryFollowUpQueueItem,
  saveFollowUpQueueSettings,
  setFollowUpMasterToggle,
  type FollowUpQueueOverview,
  type FollowUpQueueProductSummary,
} from '../../lib/follow-up'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card, CardHeader } from '../../ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { Select, TextInput } from '../../ui/Field'
import { useToast } from '../../ui/Toast'
import { FollowUpMasterToggleBanner } from './FollowUpMasterToggleBanner'

function priorityBadge(priority: number, triggerSource?: string) {
  if (priority <= 10) return <Badge tone="success">Prioritas #1 · Paid</Badge>
  if (priority <= 20) return <Badge tone="warning">Prioritas #2 · Pending</Badge>
  if (triggerSource === 'broadcast') return <Badge tone="neutral">Prioritas #3 · Broadcast</Badge>
  return <Badge tone="neutral">Prioritas #3 · Terjadwal</Badge>
}

function statusBadge(status: string) {
  if (status === 'sent') return <Badge tone="success">Terkirim</Badge>
  if (status === 'processing') return <Badge tone="primary">Mengirim…</Badge>
  if (status === 'queued') return <Badge tone="warning">Menunggu</Badge>
  if (status === 'failed') return <Badge tone="danger">Gagal</Badge>
  return <Badge tone="neutral">Dibatalkan</Badge>
}

export function FollowUpQueuePanel({
  scopedProductCode = '',
  isProductLocked = false,
  canToggleMaster = true,
}: {
  scopedProductCode?: string
  isProductLocked?: boolean
  canToggleMaster?: boolean
}) {
  const toast = useToast()
  const [data, setData] = useState<FollowUpQueueOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Filter monitor antrean (terkunci mengikuti Product Scope bila user memilih 1 produk)
  const [productFilter, setProductFilter] = useState(scopedProductCode)
  const [statusFilter, setStatusFilter] = useState('all')
  const [busyKey, setBusyKey] = useState<string | null>(null)

  // Draft delay per produk
  const [delayDrafts, setDelayDrafts] = useState<Record<string, { min: string; max: string }>>({})

  useEffect(() => {
    if (isProductLocked) {
      setProductFilter(scopedProductCode)
    }
  }, [isProductLocked, scopedProductCode])

  const activeProductFilter = isProductLocked ? scopedProductCode : productFilter

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchFollowUpQueue({
      product: activeProductFilter || undefined,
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
  }, [activeProductFilter, statusFilter, reloadTick])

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

  async function handleToggleMaster(nextEnabled: boolean) {
    if (busyKey) return
    setBusyKey('master')
    try {
      const res = await setFollowUpMasterToggle(nextEnabled)
      setData((current) => (current ? { ...current, master_enabled: res.master_enabled } : current))
      toast.show(
        res.master_enabled
          ? 'Pengiriman Auto-FU WhatsApp diaktifkan (ON).'
          : 'Pengiriman Auto-FU WhatsApp dimatikan (OFF).',
        'success',
      )
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengubah status Auto-FU.', 'danger')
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
  const visibleSummaries = activeProductFilter
    ? data.summary_by_product.filter((s) => s.product_code.toUpperCase() === activeProductFilter.toUpperCase())
    : data.summary_by_product

  return (
    <div className="flex flex-col gap-4">
      <FollowUpMasterToggleBanner
        enabled={data.master_enabled === true}
        busy={busyKey === 'master'}
        disabled={!canToggleMaster}
        onToggle={(next) => void handleToggleMaster(next)}
      />

      {/* 1. Kontrol Jeda Random-Delay */}
      <Card className="flex flex-col gap-3">
        <CardHeader
          title={isProductLocked ? 'Antrean & Jeda Random-Delay' : 'Antrean & Jeda Random-Delay per Produk'}
          action={
            <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
              Refresh
            </Button>
          }
        />

        <div className={visibleSummaries.length === 1 ? 'grid gap-3 grid-cols-1' : 'grid gap-3 lg:grid-cols-2'}>
          {visibleSummaries.map((s) => {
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

      {/* 2. Daftar Antrean Live */}
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[14px] font-bold text-ink">Monitor Antrean ({data.items.length})</h3>
          <div className="flex flex-wrap gap-2">
            {isProductLocked ? null : (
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
            )}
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
            description="Antrean dari Welcome, Paid, FU Terjadwal, maupun Broadcast Manual akan tampil berurutan di sini."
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
                      <Badge tone="neutral">{formatFollowUpSlotLabel(item.slot)}</Badge>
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
