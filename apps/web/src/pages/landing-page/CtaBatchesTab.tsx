import { useEffect, useState } from 'react'
import {
  CTA_DEFAULT_TEMPLATE_KEY,
  CTA_DEFAULT_THEME_MODE,
  CTA_TEMPLATES,
  getCtaTemplateLabel,
  type CalendarEventCandidate,
  type CtaBatchSummary,
  type CtaGlobalDefaults,
  type CtaSessionStatus,
  type CtaTemplateKey,
  type CtaThemeMode,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { useProductScope } from '../../layout/ProductScope'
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
  updateCtaBatchAppearance,
  updateCtaSessionBadge,
  type LpAdvertiserOption,
  type LpProductOption,
} from './api'
import { CtaBatchEditor, type CtaBatchPrefill } from './CtaBatchEditor'
import { CtaBatchPreviewModal } from './CtaBatchPreviewModal'
import { CtaTemplateDefaultsModal } from './CtaTemplateDefaultsModal'

const STATUS_BUTTONS: Array<{ value: CtaSessionStatus; label: string; activeClass: string }> = [
  { value: 'open', label: 'Buka', activeClass: 'bg-[#16a34a] text-white border-[#16a34a]' },
  { value: 'sold_out', label: 'Sold Out', activeClass: 'bg-danger text-white border-danger' },
  { value: 'hidden', label: 'Hide', activeClass: 'bg-ink text-white border-ink' },
]

export function CtaBatchesTab({ onBatchesChanged }: { onBatchesChanged?: () => void }) {
  const toast = useToast()
  const productScope = useProductScope()
  const scopeCode = productScope !== null && productScope.chosen ? productScope.code : ''

  // Filter daftar CTA Section yang sudah dibuat
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived'>('active')
  const [advertiserFilter, setAdvertiserFilter] = useState('')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [batches, setBatches] = useState<CtaBatchSummary[]>([])
  const [defaults, setDefaults] = useState<CtaGlobalDefaults>({
    template_key: CTA_DEFAULT_TEMPLATE_KEY,
    theme_mode: CTA_DEFAULT_THEME_MODE,
  })
  const [advertisers, setAdvertisers] = useState<LpAdvertiserOption[]>([])
  const [products, setProducts] = useState<LpProductOption[]>([])
  const [lockedAdvCode, setLockedAdvCode] = useState<string | null>(null)
  const [publicBaseUrl, setPublicBaseUrl] = useState('https://lp.divination.my.id')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Modal Pengaturan Template Default & Modal Pratinjau per CTA Section
  const [defaultsModalOpen, setDefaultsModalOpen] = useState(false)
  const [previewBatch, setPreviewBatch] = useState<CtaBatchSummary | null>(null)

  // Quick-edit badge/bump per sesi ("Sisa 6 Kursi", "Favorit", dll.)
  const [editingBadgeKey, setEditingBadgeKey] = useState<string | null>(null)
  const [badgeDraft, setBadgeDraft] = useState('')

  // Modal Buat CTA Section: mode 'auto' (otomatis cek Kalender Event) atau 'manual'
  const [createMode, setCreateMode] = useState<'closed' | 'auto' | 'manual'>('closed')
  const [newSectionName, setNewSectionName] = useState('')
  const [newSectionAdvCode, setNewSectionAdvCode] = useState('')
  const [newSectionProductCode, setNewSectionProductCode] = useState('')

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
      product_code: scopeCode || undefined,
      search: debouncedSearch,
    })
      .then((res) => {
        if (cancelled) return
        setBatches(res.batches)
        if (res.defaults) setDefaults(res.defaults)
        setAdvertisers(res.advertisers)
        setProducts(res.products ?? [])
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
  }, [statusFilter, advertiserFilter, scopeCode, debouncedSearch, reloadTick])

  const effectiveProducts: LpProductOption[] =
    products.length > 0
      ? products
      : (productScope?.options ?? []).map((opt) => ({
          code: opt.value,
          name: opt.name ?? opt.label,
        }))

  const activeCreateProductCode = scopeCode || newSectionProductCode

  useEffect(() => {
    if (createMode !== 'auto') return
    let cancelled = false
    setCalendarLoading(true)
    setCalendarError(null)
    setSelectedEventIds(new Set())
    checkCtaCalendarEvents(newSectionAdvCode || lockedAdvCode || undefined, activeCreateProductCode || undefined)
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
  }, [createMode, newSectionAdvCode, lockedAdvCode, activeCreateProductCode])

  function openAutoModal() {
    setNewSectionName('')
    setNewSectionAdvCode(lockedAdvCode ?? advertiserFilter ?? advertisers[0]?.code ?? '')
    setNewSectionProductCode(scopeCode || (effectiveProducts.length === 1 ? (effectiveProducts[0]?.code ?? '') : ''))
    setCreateMode('auto')
  }

  function openManualModal() {
    setNewSectionName('')
    setNewSectionAdvCode(lockedAdvCode ?? advertiserFilter ?? advertisers[0]?.code ?? '')
    setNewSectionProductCode(scopeCode || (effectiveProducts.length === 1 ? (effectiveProducts[0]?.code ?? '') : ''))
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

    const pickedProductCodes = Array.from(new Set(pickedEvents.map((ev) => ev.product_code.toUpperCase())))
    const resolvedProductCode =
      activeCreateProductCode || (pickedProductCodes.length === 1 ? (pickedEvents[0]?.product_code ?? '') : '')

    setCreatePrefill({
      name: trimmedName,
      advertiserCode: newSectionAdvCode || lockedAdvCode || advertisers[0]?.code || '',
      productCode: resolvedProductCode,
      calendarEvents: pickedEvents,
    })
    setEditingBatch(null)
    setCreateMode('closed')
    setEditorState('create')
  }

  async function handleQuickAppearance(
    batch: CtaBatchSummary,
    patch: { template_key?: CtaTemplateKey; theme_mode?: CtaThemeMode },
  ) {
    const key = `appear:${batch.id}`
    if (busyKey) return
    setBusyKey(key)
    try {
      const res = await updateCtaBatchAppearance(batch.id, patch)
      setBatches((prev) => prev.map((b) => (b.id === batch.id ? res.batch : b)))
      toast.show('Template / mode CTA Section diperbarui.', 'success')
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengubah tampilan CTA Section.', 'danger')
    } finally {
      setBusyKey(null)
    }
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

  async function handleSaveQuickBadge(batch: CtaBatchSummary, sessionId: string) {
    const key = `badge:${batch.id}:${sessionId}`
    if (busyKey) return
    setBusyKey(key)
    try {
      const res = await updateCtaSessionBadge(batch.id, sessionId, badgeDraft.trim() || null)
      setBatches((prev) => prev.map((b) => (b.id === batch.id ? res.batch : b)))
      setEditingBadgeKey(null)
      toast.show('Badge jadwal diperbarui.', 'success')
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengubah badge jadwal.', 'danger')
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
        defaults={defaults}
        advertisers={advertisers}
        products={effectiveProducts}
        scopedProductCode={scopeCode}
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
      {/* Toolbar Utama: Filter + Template Default + 2 Tombol Buat CTA Section */}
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
            <Button variant="secondary" size="sm" onClick={() => setDefaultsModalOpen(true)}>
              Template Default: {getCtaTemplateLabel(defaults.template_key)} ({defaults.theme_mode === 'dark' ? 'Dark' : 'Light'})
            </Button>
            <Button variant="secondary" size="sm" onClick={openManualModal}>
              + Section CTA Manual
            </Button>
            <Button variant="primary" size="sm" onClick={openAutoModal}>
              + Section CTA Otomatis
            </Button>
          </div>
        </div>

        <p className="text-[12px] text-ink-soft">
          Pilih <strong>Template Default</strong> untuk CTA Section baru, atau ubah template &amp; Light/Dark masing-masing CTA Section
          langsung dari kartu di bawah. Klik <strong>Pratinjau</strong> untuk melihat tampilan hasil asli di LP.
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
          {batches.map((batch) => {
            const appearanceBusy = busyKey === `appear:${batch.id}`
            return (
              <Card key={batch.id} className="flex flex-col gap-3">
                {/* Header Grup CTA Section */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-bold text-ink">{batch.name}</h3>
                      <Badge tone="neutral">
                        <span className="font-mono">{batch.batch_key}</span>
                      </Badge>
                      {batch.product_code ? <Badge tone="webinar">{batch.product_code}</Badge> : null}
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
                      <Badge tone="neutral">
                        {getCtaTemplateLabel(batch.template_key)} • {batch.theme_mode === 'dark' ? 'Dark' : 'Light'}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button variant="secondary" size="sm" onClick={() => setPreviewBatch(batch)}>
                      Pratinjau
                    </Button>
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

                {/* Quick Switcher Template & Light/Dark per CTA Section */}
                {batch.can_edit ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-soft/30 px-3 py-2 text-[12px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 font-semibold text-ink-soft">Template:</span>
                      {CTA_TEMPLATES.map((tpl) => {
                        const active = batch.template_key === tpl.key
                        return (
                          <button
                            key={tpl.key}
                            type="button"
                            disabled={appearanceBusy || active}
                            onClick={() => void handleQuickAppearance(batch, { template_key: tpl.key })}
                            className={`rounded-sm border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-default ${
                              active
                                ? 'border-primary bg-primary text-white'
                                : 'border-line bg-card text-ink-soft hover:text-ink'
                            }`}
                          >
                            {tpl.name}
                          </button>
                        )
                      })}
                    </div>

                    <div className="inline-flex items-center gap-1 rounded-sm border border-line bg-card p-0.5 text-[11px]">
                      <button
                        type="button"
                        disabled={appearanceBusy || batch.theme_mode === 'light'}
                        onClick={() => void handleQuickAppearance(batch, { theme_mode: 'light' })}
                        className={`rounded-xs px-2.5 py-1 font-semibold ${
                          batch.theme_mode === 'light' ? 'bg-primary text-white' : 'text-ink-soft hover:text-ink'
                        }`}
                      >
                        Light
                      </button>
                      <button
                        type="button"
                        disabled={appearanceBusy || batch.theme_mode === 'dark'}
                        onClick={() => void handleQuickAppearance(batch, { theme_mode: 'dark' })}
                        className={`rounded-xs px-2.5 py-1 font-semibold ${
                          batch.theme_mode === 'dark' ? 'bg-primary text-white' : 'text-ink-soft hover:text-ink'
                        }`}
                      >
                        Dark
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Kontainer Sesi Jadwal + Edit Cepat Badge + Toggle 1-Klik Ramah HP */}
                {batch.sessions.length === 0 ? (
                  <p className="text-[12px] text-ink-muted">Belum ada jadwal di CTA Section ini. Klik Edit untuk menambah jadwal.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {batch.sessions.map((session) => {
                      const toggling = busyKey === `${batch.id}:${session.id}`
                      const badgeKey = `${batch.id}:${session.id}`
                      const isEditingBadge = editingBadgeKey === badgeKey
                      const detailLine = [session.event_date_label, session.event_time_label, session.event_location]
                        .filter((v): v is string => Boolean(v && v.trim()))
                        .join(' • ') || session.subtitle

                      return (
                        <div
                          key={session.id}
                          className="flex flex-col gap-2 rounded-lg border border-line bg-soft/30 p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-[13px] font-semibold text-ink">{session.title}</p>
                              {session.is_orderonline ? <Badge tone="primary">OrderOnline</Badge> : null}
                              {!isEditingBadge ? (
                                batch.can_edit ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingBadgeKey(badgeKey)
                                      setBadgeDraft(session.badge_text ?? '')
                                    }}
                                    className="rounded-full border border-line bg-card px-2 py-0.5 text-[11px] font-semibold text-ink-soft hover:border-primary hover:text-primary"
                                    title="Edit badge di atas tombol CTA"
                                  >
                                    {session.badge_text ? `Badge: ${session.badge_text} ✎` : '+ Tambah Badge'}
                                  </button>
                                ) : session.badge_text ? (
                                  <Badge tone="warning">{session.badge_text}</Badge>
                                ) : null
                              ) : null}
                            </div>

                            {isEditingBadge ? (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <input
                                  type="text"
                                  value={badgeDraft}
                                  maxLength={60}
                                  placeholder="mis. Sisa 6 Kursi (kosongkan untuk hapus)"
                                  onChange={(e) => setBadgeDraft(e.target.value)}
                                  className="h-8 w-64 max-w-full rounded-sm border border-line bg-card px-2.5 text-[12px] text-ink"
                                />
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={busyKey === `badge:${badgeKey}`}
                                  onClick={() => void handleSaveQuickBadge(batch, session.id)}
                                >
                                  Simpan
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => setEditingBadgeKey(null)}>
                                  Batal
                                </Button>
                              </div>
                            ) : null}

                            {detailLine ? <p className="text-[12px] text-ink-soft">{detailLine}</p> : null}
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
            )
          })}
        </div>
      )}

      {/* Modal Pengaturan Template & Mode Default */}
      <CtaTemplateDefaultsModal
        open={defaultsModalOpen}
        currentDefaults={defaults}
        onClose={() => setDefaultsModalOpen(false)}
        onSaved={setDefaults}
      />

      {/* Modal Pratinjau Hasil Asli per CTA Section */}
      <CtaBatchPreviewModal
        batch={previewBatch}
        onClose={() => setPreviewBatch(null)}
        onUpdated={(updated) => {
          setBatches((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))
        }}
      />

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
          <div className="grid gap-3 sm:grid-cols-3">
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
            {scopeCode !== '' ? (
              <div>
                <FieldLabel htmlFor="cta-auto-product-locked">Produk</FieldLabel>
                <div
                  id="cta-auto-product-locked"
                  className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
                >
                  {effectiveProducts.find((p) => p.code.toUpperCase() === scopeCode.toUpperCase())
                    ? `${scopeCode} — ${effectiveProducts.find((p) => p.code.toUpperCase() === scopeCode.toUpperCase())?.name}`
                    : scopeCode}
                </div>
              </div>
            ) : effectiveProducts.length > 0 ? (
              <Select
                id="cta-auto-product-select"
                label="Produk"
                value={newSectionProductCode}
                options={effectiveProducts.map((p) => ({ value: p.code, label: `${p.code} — ${p.name}` }))}
                placeholder="Semua Produk"
                onChange={setNewSectionProductCode}
              />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[12px] text-ink-soft">
            <span>
              {activeCreateProductCode !== ''
                ? `Jadwal mendatang produk ${activeCreateProductCode} dari Kalender Event:`
                : assignedProducts.length > 0
                  ? `Jadwal mendatang (WIB/WITA/WIT) untuk produk pengiklan (${assignedProducts.join(', ')}):`
                  : 'Jadwal mendatang (WIB/WITA/WIT) dari Kalender Event:'}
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
              disabled={!newSectionName.trim() || (scopeCode === '' && effectiveProducts.length > 0 && !newSectionProductCode)}
              onClick={confirmCreateSection}
            >
              Lanjut Isi Jadwal Manual →
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-ink-soft">
            Masukkan nama grup CTA Section. Setelah ini langsung terbuka 1 kontainer jadwal manual siap isi dengan template default{' '}
            <strong>{getCtaTemplateLabel(defaults.template_key)}</strong>.
          </p>
          <TextInput
            id="cta-manual-section-name"
            label="Nama CTA Section (Grup)"
            value={newSectionName}
            placeholder="mis. Batch 15 — Kelas Shopee"
            maxLength={160}
            onChange={setNewSectionName}
          />
          {scopeCode !== '' ? (
            <div>
              <FieldLabel htmlFor="cta-manual-product-locked">Produk</FieldLabel>
              <div
                id="cta-manual-product-locked"
                className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
              >
                {effectiveProducts.find((p) => p.code.toUpperCase() === scopeCode.toUpperCase())
                  ? `${scopeCode} — ${effectiveProducts.find((p) => p.code.toUpperCase() === scopeCode.toUpperCase())?.name}`
                  : scopeCode}
              </div>
            </div>
          ) : effectiveProducts.length > 0 ? (
            <Select
              id="cta-manual-product-select"
              label="Produk"
              value={newSectionProductCode}
              options={effectiveProducts.map((p) => ({ value: p.code, label: `${p.code} — ${p.name}` }))}
              placeholder="Pilih produk"
              onChange={setNewSectionProductCode}
            />
          ) : null}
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
