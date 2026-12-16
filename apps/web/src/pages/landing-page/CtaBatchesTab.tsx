import { useEffect, useState } from 'react'
import type { CalendarEventCandidate, CtaBatchSummary, CtaSessionStatus } from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { FieldLabel, SearchInput, Select, TextInput } from '../../ui/Field'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'
import {
  archiveCtaBatch,
  checkCtaCalendarEvents,
  deleteCtaBatch,
  fetchCtaBatches,
  restoreCtaBatch,
  toggleCtaSessionStatus,
  type LpAdvertiserOption,
} from './api'
import { CtaBatchEditor, type CtaBatchPrefill } from './CtaBatchEditor'

const STATUS_BUTTONS: Array<{ value: CtaSessionStatus; label: string; activeClass: string }> = [
  { value: 'open', label: 'Buka', activeClass: 'bg-[#16a34a] text-white border-[#16a34a]' },
  { value: 'sold_out', label: 'Sold Out', activeClass: 'bg-danger text-white border-danger' },
  { value: 'hidden', label: 'Hide', activeClass: 'bg-ink text-white border-ink' },
]

export function CtaBatchesTab({ onBatchesChanged }: { onBatchesChanged?: () => void }) {
  const toast = useToast()

  // Filter daftar CTA Section yang sudah dibuat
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

  // Modal Buat CTA Section: mode 'auto' (otomatis cek Kalender Event) atau 'manual'
  const [createMode, setCreateMode] = useState<'closed' | 'auto' | 'manual'>('closed')
  const [newSectionName, setNewSectionName] = useState('')
  const [newSectionAdvCode, setNewSectionAdvCode] = useState('')

  // State hasil Cek Kalender Event otomatis di dalam modal "+ Section CTA Otomatis"
  const [calendarLoading, setCalendarLoading] = useState(false)
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [matchedEvents, setMatchedEvents] = useState<CalendarEventCandidate[]>([])
  const [otherEvents, setOtherEvents] = useState<CalendarEventCandidate[]>([])
  const [assignedProducts, setAssignedProducts] = useState<string[]>([])
  const [showOtherEvents, setShowOtherEvents] = useState(false)
  const [selectedEventIds, setSelectedEventIds] = useState<Set<string>>(new Set())

  // Editor state
  const [editorState, setEditorState] = useState<'closed' | 'create' | 'edit'>('closed')
  const [editingBatch, setEditingBatch] = useState<CtaBatchSummary | null>(null)
  const [createPrefill, setCreatePrefill] = useState<CtaBatchPrefill | null>(null)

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
        setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar CTA Section.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [statusFilter, advertiserFilter, debouncedSearch, reloadTick])

  // Saat modal "+ Section CTA Otomatis" dibuka (atau kode pengiklan diganti), langsung cek Kalender Event.
  useEffect(() => {
    if (createMode !== 'auto') return
    let cancelled = false
    setCalendarLoading(true)
    setCalendarError(null)
    setSelectedEventIds(new Set())
    checkCtaCalendarEvents(newSectionAdvCode || lockedAdvCode || undefined)
      .then((res) => {
        if (cancelled) return
        setMatchedEvents(res.matched_events)
        setOtherEvents(res.other_events)
        setAssignedProducts(res.assigned_product_codes)
        setShowOtherEvents(res.matched_events.length === 0 && res.other_events.length > 0)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setCalendarError(err instanceof ApiError ? err.message : 'Gagal mengecek Kalender Event.')
      })
      .finally(() => {
        if (!cancelled) setCalendarLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [createMode, newSectionAdvCode, lockedAdvCode])

  function openAutoModal() {
    setNewSectionName('')
    setNewSectionAdvCode(lockedAdvCode ?? advertiserFilter ?? advertisers[0]?.code ?? '')
    setCreateMode('auto')
  }

  function openManualModal() {
    setNewSectionName('')
    setNewSectionAdvCode(lockedAdvCode ?? advertiserFilter ?? advertisers[0]?.code ?? '')
    setCreateMode('manual')
  }

  function toggleCalendarEvent(id: string) {
    setSelectedEventIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function confirmCreateSection() {
    const trimmedName = newSectionName.trim()
    if (!trimmedName) return
    const allVisible = showOtherEvents ? [...matchedEvents, ...otherEvents] : matchedEvents
    const pickedEvents = createMode === 'auto' ? allVisible.filter((ev) => selectedEventIds.has(ev.id)) : []
    if (createMode === 'auto' && pickedEvents.length === 0) return

    setCreatePrefill({
      name: trimmedName,
      advertiserCode: newSectionAdvCode || lockedAdvCode || advertisers[0]?.code || '',
      calendarEvents: pickedEvents,
    })
    setEditingBatch(null)
    setCreateMode('closed')
    setEditorState('create')
  }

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
        toast.show(`CTA Section "${batch.name}" dipulihkan.`, 'success')
      } else {
        await archiveCtaBatch(batch.id)
        toast.show(`CTA Section "${batch.name}" diarsipkan.`, 'success')
      }
      setReloadTick((t) => t + 1)
      onBatchesChanged?.()
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengubah arsip CTA Section.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  async function confirmDelete() {
    if (!deletingBatch || busyKey) return
    setBusyKey(deletingBatch.id)
    try {
      await deleteCtaBatch(deletingBatch.id)
      toast.show(`CTA Section "${deletingBatch.name}" dihapus.`, 'success')
      setDeletingBatch(null)
      setReloadTick((t) => t + 1)
      onBatchesChanged?.()
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menghapus CTA Section.', 'danger')
    } finally {
      setBusyKey(null)
    }
  }

  if (editorState !== 'closed') {
    return (
      <CtaBatchEditor
        initialBatch={editorState === 'edit' ? editingBatch : null}
        prefill={editorState === 'create' ? createPrefill : null}
        advertisers={advertisers}
        lockedAdvertiserCode={lockedAdvCode}
        publicBaseUrl={publicBaseUrl}
        onCancel={() => {
          setEditorState('closed')
          setEditingBatch(null)
          setCreatePrefill(null)
        }}
        onSaved={() => {
          setEditorState('closed')
          setEditingBatch(null)
          setCreatePrefill(null)
          setSelectedEventIds(new Set())
          setReloadTick((t) => t + 1)
          onBatchesChanged?.()
        }}
      />
    )
  }

  const visibleCalendarEvents = showOtherEvents ? [...matchedEvents, ...otherEvents] : matchedEvents

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar Utama: Filter + 2 Tombol Tegas (+ Section CTA Manual & + Section CTA Otomatis) */}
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
              CTA Section Aktif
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
              placeholder="Cari nama atau kode CTA Section…"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={openManualModal}>
              + Section CTA Manual
            </Button>
            <Button variant="primary" size="sm" onClick={openAutoModal}>
              + Section CTA Otomatis
            </Button>
          </div>
        </div>

        <p className="text-[12px] text-ink-soft">
          Klik <strong>+ Section CTA Otomatis</strong> untuk langsung menarik jadwal terbaru dari Kalender Event, atau{' '}
          <strong>+ Section CTA Manual</strong> untuk mengisi sendiri. Ubah status <strong>Buka / Sold Out / Hide</strong>{' '}
          kapan saja langsung dari kartu di bawah tanpa bongkar kode LP.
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
            title={statusFilter === 'archived' ? 'Belum ada CTA Section di arsip' : 'Belum ada CTA Section'}
            description={
              statusFilter === 'archived'
                ? 'CTA Section yang diarsipkan akan tampil di sini.'
                : 'Pilih "+ Section CTA Otomatis" (tarik dari Kalender Event) atau "+ Section CTA Manual" di atas.'
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {batches.map((batch) => (
            <Card key={batch.id} className="flex flex-col gap-3">
              {/* Header Grup CTA Section */}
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
                          setCreatePrefill(null)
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

              {/* Kontainer Sesi Jadwal + Toggle 1-Klik Ramah HP */}
              {batch.sessions.length === 0 ? (
                <p className="text-[12px] text-ink-muted">Belum ada jadwal di CTA Section ini. Klik Edit untuk menambah jadwal.</p>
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

      {/* Modal "+ Section CTA Otomatis" (otomatis langsung cek Kalender Event masa depan WIB) */}
      <Modal
        open={createMode === 'auto'}
        title="Buat Section CTA Otomatis (dari Kalender Event)"
        size="lg"
        onClose={() => setCreateMode('closed')}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setCreateMode('closed')}>
              Batal
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!newSectionName.trim() || selectedEventIds.size === 0}
              onClick={confirmCreateSection}
            >
              {selectedEventIds.size > 0
                ? `Lanjut Susun ${selectedEventIds.size} Jadwal →`
                : 'Pilih Minimal 1 Jadwal Dulu'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              id="cta-auto-section-name"
              label="Nama CTA Section (Grup)"
              value={newSectionName}
              placeholder="mis. Batch 15 — Kelas Shopee"
              maxLength={160}
              onChange={setNewSectionName}
            />
            {lockedAdvCode ? (
              <div>
                <FieldLabel htmlFor="cta-auto-adv-locked">Kode Pengiklan</FieldLabel>
                <div
                  id="cta-auto-adv-locked"
                  className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
                >
                  {lockedAdvCode}
                </div>
              </div>
            ) : (
              <Select
                id="cta-auto-adv-select"
                label="Kode Pengiklan"
                value={newSectionAdvCode}
                options={advertisers.map((a) => ({ value: a.code, label: `${a.code} — ${a.name}` }))}
                placeholder="Pilih pengiklan"
                onChange={setNewSectionAdvCode}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[12px] text-ink-soft">
            <span>
              {assignedProducts.length > 0
                ? `Jadwal mendatang (WIB) untuk produk pengiklan (${assignedProducts.join(', ')}):`
                : 'Jadwal mendatang (WIB) dari Kalender Event:'}
            </span>
            {otherEvents.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowOtherEvents((prev) => !prev)}
                className="font-semibold text-primary hover:underline"
              >
                {showOtherEvents ? 'Sembunyikan Produk Lain' : `Tampilkan Produk Lain (+${otherEvents.length})`}
              </button>
            ) : null}
          </div>

          {calendarLoading ? (
            <SkeletonRows rows={3} />
          ) : calendarError ? (
            <ErrorState message={calendarError} />
          ) : visibleCalendarEvents.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-line bg-soft/40 p-5 text-center text-[12px] text-ink-soft">
              <p>Belum ada jadwal mendatang di Kalender Event untuk pengiklan ini.</p>
              <Button variant="secondary" size="sm" onClick={() => setCreateMode('manual')}>
                Beralih ke + Section CTA Manual
              </Button>
            </div>
          ) : (
            <div className="grid max-h-[340px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {visibleCalendarEvents.map((ev) => {
                const checked = selectedEventIds.has(ev.id)
                return (
                  <label
                    key={ev.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors ${
                      checked ? 'border-primary bg-primary/5 ring-1 ring-primary/30' : 'border-line bg-card hover:bg-soft/40'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCalendarEvent(ev.id)}
                      className="mt-1 h-4 w-4 accent-primary"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="primary">{ev.product_code}</Badge>
                        <Badge tone="neutral">{ev.category}</Badge>
                      </div>
                      <p className="mt-1 text-[13px] font-semibold text-ink">{ev.suggested_title}</p>
                      <p className="text-[11px] text-ink-soft">{ev.suggested_subtitle}</p>
                    </div>
                  </label>
                )
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal "+ Section CTA Manual" */}
      <Modal
        open={createMode === 'manual'}
        title="Buat Section CTA Manual"
        onClose={() => setCreateMode('closed')}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setCreateMode('closed')}>
              Batal
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!newSectionName.trim()}
              onClick={confirmCreateSection}
            >
              Lanjut Isi Jadwal Manual →
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-ink-soft">
            Masukkan nama grup CTA Section. Setelah ini langsung terbuka 1 kontainer jadwal manual siap isi (bisa tambah sesi sebanyak yang dibutuhkan).
          </p>
          <TextInput
            id="cta-manual-section-name"
            label="Nama CTA Section (Grup)"
            value={newSectionName}
            placeholder="mis. Batch 15 — Kelas Shopee"
            maxLength={160}
            onChange={setNewSectionName}
          />
          {lockedAdvCode ? (
            <div>
              <FieldLabel htmlFor="cta-manual-adv-locked">Kode Pengiklan</FieldLabel>
              <div
                id="cta-manual-adv-locked"
                className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
              >
                {lockedAdvCode}
              </div>
            </div>
          ) : (
            <Select
              id="cta-manual-adv-select"
              label="Kode Pengiklan"
              value={newSectionAdvCode}
              options={advertisers.map((a) => ({ value: a.code, label: `${a.code} — ${a.name}` }))}
              placeholder="Pilih pengiklan"
              onChange={setNewSectionAdvCode}
            />
          )}
        </div>
      </Modal>

      {/* Modal Konfirmasi Hapus */}
      <Modal
        open={deletingBatch !== null}
        title="Hapus CTA Section?"
        onClose={() => setDeletingBatch(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDeletingBatch(null)}>
              Batal
            </Button>
            <Button variant="danger" size="sm" disabled={busyKey !== null} onClick={() => void confirmDelete()}>
              {busyKey ? 'Menghapus…' : 'Hapus CTA Section'}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">
          CTA Section <strong className="text-ink">{deletingBatch?.name}</strong> beserta seluruh jadwalnya akan dihapus permanen.
        </p>
      </Modal>
    </div>
  )
}
