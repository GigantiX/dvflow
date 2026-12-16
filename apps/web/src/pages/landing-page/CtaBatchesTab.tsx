import { useEffect, useState } from 'react'
import type { CtaBatchSummary, CtaSessionStatus } from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { SearchInput, Select } from '../../ui/Field'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'
import {
  archiveCtaBatch,
  deleteCtaBatch,
  fetchCtaBatches,
  restoreCtaBatch,
  toggleCtaSessionStatus,
  type LpAdvertiserOption,
} from './api'
import { CtaBatchEditor } from './CtaBatchEditor'

const STATUS_BUTTONS: Array<{ value: CtaSessionStatus; label: string; activeClass: string }> = [
  { value: 'open', label: 'Buka', activeClass: 'bg-[#16a34a] text-white border-[#16a34a]' },
  { value: 'sold_out', label: 'Sold Out', activeClass: 'bg-danger text-white border-danger' },
  { value: 'hidden', label: 'Hide', activeClass: 'bg-ink text-white border-ink' },
]

export function CtaBatchesTab({ onBatchesChanged }: { onBatchesChanged?: () => void }) {
  const toast = useToast()

  const [statusFilter, setStatusFilter] = useState<'active' | 'archived'>('active')
  const [advertiserFilter, setAdvertiserFilter] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [batches, setBatches] = useState<CtaBatchSummary[]>([])
  const [advertisers, setAdvertisers] = useState<LpAdvertiserOption[]>([])
  const [lockedAdvCode, setLockedAdvCode] = useState<string | null>(null)
  const [publicBaseUrl, setPublicBaseUrl] = useState('https://lp.divination.my.id')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const [editorState, setEditorState] = useState<'closed' | 'create' | 'edit'>('closed')
  const [editingBatch, setEditingBatch] = useState<CtaBatchSummary | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [deletingBatch, setDeletingBatch] = useState<CtaBatchSummary | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchCtaBatches({
      status: statusFilter,
      advertiser_code: advertiserFilter,
      search: debouncedSearch,
    })
      .then((res) => {
        if (cancelled) return
        setBatches(res.batches)
        setAdvertisers(res.advertisers)
        setLockedAdvCode(res.locked_advertiser_code)
        setPublicBaseUrl(res.public_base_url)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar Batch CTA.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [statusFilter, advertiserFilter, debouncedSearch, reloadTick])

  async function handleQuickToggle(batch: CtaBatchSummary, sessionId: string, nextStatus: CtaSessionStatus) {
    const key = `${batch.id}:${sessionId}`
    if (busyKey) return
    setBusyKey(key)
    try {
      const res = await toggleCtaSessionStatus(batch.id, sessionId, nextStatus)
      setBatches((prev) => prev.map((b) => (b.id === batch.id ? res.batch : b)))
      const label = nextStatus === 'open' ? 'Buka' : nextStatus === 'sold_out' ? 'Sold Out' : 'Disembunyikan (Hide)'
      toast.show(`Status jadwal diubah ke ${label}.`, 'success')
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengubah status jadwal.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  async function handleArchiveToggle(batch: CtaBatchSummary) {
    if (busyKey) return
    setBusyKey(batch.id)
    try {
      if (batch.status === 'archived') {
        await restoreCtaBatch(batch.id)
        toast.show(`Batch CTA "${batch.name}" dipulihkan.`, 'success')
      } else {
        await archiveCtaBatch(batch.id)
        toast.show(`Batch CTA "${batch.name}" diarsipkan.`, 'success')
      }
      setReloadTick((t) => t + 1)
      onBatchesChanged?.()
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengubah arsip Batch CTA.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  async function confirmDelete() {
    if (!deletingBatch || busyKey) return
    setBusyKey(deletingBatch.id)
    try {
      await deleteCtaBatch(deletingBatch.id)
      toast.show(`Batch CTA "${deletingBatch.name}" dihapus.`, 'success')
      setDeletingBatch(null)
      setReloadTick((t) => t + 1)
      onBatchesChanged?.()
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menghapus Batch CTA.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  if (editorState !== 'closed') {
    return (
      <CtaBatchEditor
        initialBatch={editorState === 'edit' ? editingBatch : null}
        advertisers={advertisers}
        lockedAdvertiserCode={lockedAdvCode}
        publicBaseUrl={publicBaseUrl}
        onCancel={() => {
          setEditorState('closed')
          setEditingBatch(null)
        }}
        onSaved={() => {
          setEditorState('closed')
          setEditingBatch(null)
          setReloadTick((t) => t + 1)
          onBatchesChanged?.()
        }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('active')}
              className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                statusFilter === 'active' ? 'bg-primary text-white' : 'bg-soft text-ink-soft hover:text-ink'
              }`}
            >
              Batch Aktif
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('archived')}
              className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                statusFilter === 'archived' ? 'bg-primary text-white' : 'bg-soft text-ink-soft hover:text-ink'
              }`}
            >
              Arsip
            </button>
            <div className="w-[175px] max-w-full">
              <Select
                id="cta-filter-adv"
                ariaLabel="Filter kode pengiklan"
                value={advertiserFilter}
                placeholder="Semua Pengiklan"
                options={advertisers.map((a) => ({ value: a.code, label: `${a.code} — ${a.name}` }))}
                onChange={setAdvertiserFilter}
              />
            </div>
            <SearchInput
              id="cta-search"
              value={search}
              onChange={setSearch}
              placeholder="Cari nama atau kode batch…"
            />
          </div>

          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingBatch(null)
              setEditorState('create')
            }}
          >
            + Buat Batch CTA
          </Button>
        </div>

        <p className="text-[12px] text-ink-soft">
          Ubah status <strong>Buka / Sold Out / Hide</strong> langsung dari tombol di bawah — seluruh LP yang memakai batch ini otomatis terupdate tanpa bongkar kode LP.
        </p>
      </Card>

      {loading ? (
        <Card>
          <SkeletonRows rows={4} />
        </Card>
      ) : error ? (
        <ErrorState
          message={error}
          action={
            <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
              Coba lagi
            </Button>
          }
        />
      ) : batches.length === 0 ? (
        <Card>
          <EmptyState
            title={statusFilter === 'archived' ? 'Belum ada Batch CTA di arsip' : 'Belum ada Batch CTA Jadwal'}
            description={
              statusFilter === 'archived'
                ? 'Batch CTA yang diarsipkan akan tampil di sini.'
                : 'Klik "+ Buat Batch CTA" untuk menyusun jadwal webinar/seminar dari Kalender Event atau manual.'
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {batches.map((batch) => (
            <Card key={batch.id} className="flex flex-col gap-3">
              {/* Header Batch */}
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-bold text-ink">{batch.name}</h3>
                    <Badge tone="neutral">
                      <span className="font-mono">{batch.batch_key}</span>
                    </Badge>
                    <Badge tone="primary">
                      {batch.advertiser_code}
                      {batch.advertiser_name ? ` — ${batch.advertiser_name}` : ''}
                    </Badge>
                    {batch.status === 'archived' ? <Badge tone="warning">Arsip</Badge> : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <Badge tone="success">{batch.open_count} Buka</Badge>
                    <Badge tone="danger">{batch.sold_out_count} Sold Out</Badge>
                    <Badge tone="neutral">{batch.hidden_count} Hide</Badge>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(batch.embed_code)
                      toast.show(`Embed code "${batch.batch_key}" disalin.`, 'success')
                    }}
                  >
                    Salin Embed Code
                  </Button>
                  {batch.can_edit ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingBatch(batch)
                          setEditorState('edit')
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyKey === batch.id}
                        onClick={() => void handleArchiveToggle(batch)}
                      >
                        {batch.status === 'archived' ? 'Pulihkan' : 'Arsipkan'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyKey === batch.id}
                        onClick={() => setDeletingBatch(batch)}
                      >
                        Hapus
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>

              {/* Daftar Sesi + Toggle 1-Klik Ramah HP */}
              {batch.sessions.length === 0 ? (
                <p className="text-[12px] text-ink-muted">Belum ada jadwal di batch ini. Klik Edit untuk menambah jadwal.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {batch.sessions.map((session) => {
                    const toggling = busyKey === `${batch.id}:${session.id}`
                    return (
                      <div
                        key={session.id}
                        className="flex flex-col gap-2 rounded-lg border border-line bg-soft/30 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-[13px] font-semibold text-ink">{session.title}</p>
                            {session.badge_text ? <Badge tone="primary">{session.badge_text}</Badge> : null}
                          </div>
                          {session.subtitle ? <p className="text-[12px] text-ink-soft">{session.subtitle}</p> : null}
                          <p className="mt-0.5 truncate font-mono text-[11px] text-ink-muted" title={session.checkout_url}>
                            {session.checkout_url}
                          </p>
                        </div>

                        {/* 3 Tombol Segmen Besar (Ramah Jari di HP) */}
                        <div className="grid shrink-0 grid-cols-3 gap-1.5 sm:w-auto">
                          {STATUS_BUTTONS.map((opt) => {
                            const active = session.status === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={!batch.can_edit || toggling || active}
                                onClick={() => void handleQuickToggle(batch, session.id, opt.value)}
                                className={`min-h-9 rounded-sm border px-3 py-1.5 text-[12px] font-semibold transition-colors disabled:cursor-default ${
                                  active
                                    ? opt.activeClass
                                    : 'border-line bg-card text-ink-soft hover:border-ink-muted hover:text-ink'
                                }`}
                              >
                                {opt.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={deletingBatch !== null}
        title="Hapus Batch CTA?"
        onClose={() => setDeletingBatch(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDeletingBatch(null)}>
              Batal
            </Button>
            <Button variant="danger" size="sm" disabled={busyKey !== null} onClick={() => void confirmDelete()}>
              {busyKey ? 'Menghapus…' : 'Hapus Batch CTA'}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">
          Batch CTA <strong className="text-ink">{deletingBatch?.name}</strong> beserta seluruh jadwalnya akan dihapus permanen.
        </p>
      </Modal>
    </div>
  )
}
