import { useEffect, useState } from 'react'
import type { LandingPageDetail, LandingPageSummary, LpMode } from '@dvflow/shared'
import { PageHeader } from '../../layout/PageHeader'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { SearchInput, Select } from '../../ui/Field'
import { Modal } from '../../ui/Overlay'
import { DataTable, TableCell, TableRow } from '../../ui/Table'
import { useToast } from '../../ui/Toast'
import {
  archiveLp,
  deleteLp,
  duplicateLp,
  fetchLpDetail,
  fetchLpPages,
  publishLp,
  restoreLp,
  unpublishLp,
  type LpAdvertiserOption,
  type LpCtaBatchOption,
} from './api'
import { CtaBatchesTab } from './CtaBatchesTab'
import { LpEditorView } from './LpEditorView'
import { MediaLibraryPanel } from './MediaLibraryPanel'

const columns = [
  { key: 'lp', header: 'Landing Page & URL' },
  { key: 'category', header: 'Kategori' },
  { key: 'mode', header: 'Metode & CTA' },
  { key: 'status', header: 'Status' },
  { key: 'owner', header: 'Pembuat' },
  { key: 'actions', header: 'Aksi' },
]

export function LandingPageHub() {
  const toast = useToast()

  const [tab, setTab] = useState<'pages' | 'cta' | 'media'>('pages')
  const [createPickerOpen, setCreatePickerOpen] = useState(false)
  const [createMode, setCreateMode] = useState<LpMode>('image')
  const [editorMode, setEditorMode] = useState<'closed' | 'create' | 'edit'>('closed')
  const [editingDetail, setEditingDetail] = useState<LandingPageDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)

  // Filter daftar LP
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [advertiserFilter, setAdvertiserFilter] = useState('')
  const [modeFilter, setModeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('active')

  // Data daftar LP
  const [pages, setPages] = useState<LandingPageSummary[]>([])
  const [counts, setCounts] = useState<{ active: number; archived: number }>({ active: 0, archived: 0 })
  const [categories, setCategories] = useState<string[]>([])
  const [advertisers, setAdvertisers] = useState<LpAdvertiserOption[]>([])
  const [ctaBatches, setCtaBatches] = useState<LpCtaBatchOption[]>([])
  const [lockedAdvCode, setLockedAdvCode] = useState<string | null>(null)
  const [publicBaseUrl, setPublicBaseUrl] = useState('https://lp.divination.my.id')
  const [mediaBaseUrl, setMediaBaseUrl] = useState('https://media.divination.my.id')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const [busyId, setBusyId] = useState<string | null>(null)
  const [deletingPage, setDeletingPage] = useState<LandingPageSummary | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchLpPages({
      search: debouncedSearch,
      category: categoryFilter,
      advertiser_code: advertiserFilter,
      mode: modeFilter,
      status: statusFilter,
    })
      .then((res) => {
        if (cancelled) return
        setPages(res.pages)
        setCounts(res.counts ?? { active: res.pages.length, archived: 0 })
        setCategories(res.categories)
        setAdvertisers(res.advertisers)
        setCtaBatches(res.cta_batches ?? [])
        setLockedAdvCode(res.locked_advertiser_code)
        setPublicBaseUrl(res.public_base_url)
        setMediaBaseUrl(res.media_base_url)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar Landing Page.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [debouncedSearch, categoryFilter, advertiserFilter, modeFilter, statusFilter, reloadTick])

  function startCreate(mode: LpMode) {
    setCreatePickerOpen(false)
    setCreateMode(mode)
    setEditingDetail(null)
    setEditorMode('create')
  }

  async function openEdit(page: LandingPageSummary) {
    setLoadingDetail(true)
    try {
      const res = await fetchLpDetail(page.id)
      setEditingDetail(res.page)
      setCtaBatches(res.cta_batches ?? ctaBatches)
      setEditorMode('edit')
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal membuka detail LP.', 'danger')
    } finally {
      setLoadingDetail(false)
    }
  }

  async function handleDuplicate(page: LandingPageSummary) {
    if (busyId) return
    setBusyId(page.id)
    try {
      const res = await duplicateLp(page.id)
      toast.show(`LP diduplikasi ke /${res.page.advertiser_code}/${res.page.slug} (Draft).`, 'success')
      setEditingDetail(res.page)
      setEditorMode('edit')
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menduplikasi LP.', 'danger')
    } finally {
      setBusyId(null)
    }
  }

  async function handleTogglePublish(page: LandingPageSummary) {
    if (busyId) return
    setBusyId(page.id)
    try {
      if (page.status === 'published') {
        await unpublishLp(page.id)
        toast.show(`LP ${page.advertiser_code}/${page.slug} di-unpublish (kembali ke Draft).`, 'success')
      } else {
        await publishLp(page.id)
        toast.show(`LP dipublish ke ${page.public_url} (tayang ~15 detik).`, 'success')
      }
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengubah status publish LP.', 'danger')
    } finally {
      setBusyId(null)
    }
  }

  async function handleArchiveOrRestore(page: LandingPageSummary) {
    if (busyId) return
    setBusyId(page.id)
    try {
      if (page.status === 'archived') {
        await restoreLp(page.id)
        toast.show(`LP ${page.advertiser_code}/${page.slug} dipulihkan ke Draft.`, 'success')
      } else {
        await archiveLp(page.id)
        toast.show(`LP ${page.advertiser_code}/${page.slug} dipindahkan ke Arsip.`, 'success')
      }
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal memproses arsip LP.', 'danger')
    } finally {
      setBusyId(null)
    }
  }

  async function confirmDelete() {
    if (!deletingPage || busyId) return
    setBusyId(deletingPage.id)
    try {
      await deleteLp(deletingPage.id)
      toast.show(`LP ${deletingPage.advertiser_code}/${deletingPage.slug} berhasil dihapus.`, 'success')
      setDeletingPage(null)
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menghapus LP.', 'danger')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Landing Page"
        description={`Publish LP statis ke ${publicBaseUrl.replace(/^https?:\/\//, '')}/<kodepengiklan>/<slug>, atur CTA Jadwal Batch, dan kelola Galeri Media R2.`}
        action={
          editorMode === 'closed' && tab === 'pages' ? (
            <Button variant="primary" onClick={() => setCreatePickerOpen(true)}>
              + Buat Landing Page
            </Button>
          ) : undefined
        }
      />

      {/* 3 Tab Utama */}
      {editorMode === 'closed' ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-2">
          <button
            type="button"
            onClick={() => setTab('pages')}
            className={`rounded-sm px-3 py-1.5 text-[13px] font-semibold transition-colors ${
              tab === 'pages' ? 'bg-primary text-white' : 'text-ink-soft hover:bg-soft hover:text-ink'
            }`}
          >
            Daftar Landing Page ({counts.active})
          </button>
          <button
            type="button"
            onClick={() => setTab('cta')}
            className={`rounded-sm px-3 py-1.5 text-[13px] font-semibold transition-colors ${
              tab === 'cta' ? 'bg-primary text-white' : 'text-ink-soft hover:bg-soft hover:text-ink'
            }`}
          >
            CTA Jadwal (Batch)
          </button>
          <button
            type="button"
            onClick={() => setTab('media')}
            className={`rounded-sm px-3 py-1.5 text-[13px] font-semibold transition-colors ${
              tab === 'media' ? 'bg-primary text-white' : 'text-ink-soft hover:bg-soft hover:text-ink'
            }`}
          >
            Galeri Media R2
          </button>
        </div>
      ) : null}

      {editorMode !== 'closed' ? (
        <LpEditorView
          initialPage={editorMode === 'edit' ? editingDetail : null}
          initialMode={createMode}
          advertisers={advertisers}
          ctaBatches={ctaBatches}
          lockedAdvertiserCode={lockedAdvCode}
          existingCategories={categories}
          publicBaseUrl={publicBaseUrl}
          mediaBaseUrl={mediaBaseUrl}
          onCancel={() => {
            setEditorMode('closed')
            setEditingDetail(null)
          }}
          onSaved={() => {
            setEditorMode('closed')
            setEditingDetail(null)
            setReloadTick((t) => t + 1)
          }}
        />
      ) : tab === 'cta' ? (
        <CtaBatchesTab onBatchesChanged={() => setReloadTick((t) => t + 1)} />
      ) : tab === 'media' ? (
        <Card>
          <MediaLibraryPanel mode="manage" />
        </Card>
      ) : (
        <Card className="flex flex-col gap-4">
          {/* Pill Cepat Aktif vs Arsip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStatusFilter('active')}
                className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${
                  statusFilter !== 'archived' ? 'bg-primary text-white' : 'bg-soft text-ink-soft hover:text-ink'
                }`}
              >
                Aktif ({counts.active})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('archived')}
                className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${
                  statusFilter === 'archived' ? 'bg-primary text-white' : 'bg-soft text-ink-soft hover:text-ink'
                }`}
              >
                Arsip ({counts.archived})
              </button>
            </div>
          </div>

          {/* Filter Bar: cari slug/kategori/judul + filter kategori, kode pengiklan, mode, status */}
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput
              id="lp-search"
              value={search}
              onChange={setSearch}
              placeholder="Cari slug, kategori, atau judul LP…"
            />
            <div className="w-[170px] max-w-full">
              <Select
                id="lp-filter-category"
                ariaLabel="Filter kategori"
                value={categoryFilter}
                placeholder="Semua Kategori"
                options={categories.map((cat) => ({ value: cat, label: cat }))}
                onChange={setCategoryFilter}
              />
            </div>
            <div className="w-[175px] max-w-full">
              <Select
                id="lp-filter-advertiser"
                ariaLabel="Filter kode pengiklan"
                value={advertiserFilter}
                placeholder="Semua Pengiklan"
                options={advertisers.map((adv) => ({ value: adv.code, label: `${adv.code} — ${adv.name}` }))}
                onChange={setAdvertiserFilter}
              />
            </div>
            <div className="w-[145px] max-w-full">
              <Select
                id="lp-filter-mode"
                ariaLabel="Filter metode LP"
                value={modeFilter}
                placeholder="Semua Metode"
                options={[
                  { value: 'image', label: 'LP Gambar' },
                  { value: 'html', label: 'LP HTML Code' },
                ]}
                onChange={setModeFilter}
              />
            </div>
            <div className="w-[155px] max-w-full">
              <Select
                id="lp-filter-status"
                ariaLabel="Filter status publish"
                value={statusFilter}
                options={[
                  { value: 'active', label: 'Aktif (Publish & Draft)' },
                  { value: 'published', label: 'Published saja' },
                  { value: 'draft', label: 'Draft saja' },
                  { value: 'archived', label: 'Arsip saja' },
                  { value: 'all', label: 'Semua Status' },
                ]}
                onChange={setStatusFilter}
              />
            </div>
          </div>

          {loading || loadingDetail ? (
            <SkeletonRows rows={5} />
          ) : error ? (
            <ErrorState
              message={error}
              action={
                <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
                  Coba lagi
                </Button>
              }
            />
          ) : pages.length === 0 ? (
            <EmptyState
              title={statusFilter === 'archived' ? 'Belum ada LP di Arsip' : 'Belum ada Landing Page'}
              description={
                debouncedSearch || categoryFilter || advertiserFilter || modeFilter
                  ? 'Tidak ada LP yang cocok dengan filter atau pencarian slug/kategori.'
                  : statusFilter === 'archived'
                    ? 'Landing Page yang diarsipkan akan tersimpan rapi di sini.'
                    : 'Klik "+ Buat Landing Page" untuk memilih metode HTML Code atau LP Gambar.'
              }
            />
          ) : (
            <DataTable columns={columns}>
              {pages.map((page) => (
                <TableRow key={page.id}>
                  <TableCell>
                    <p className="font-semibold text-ink">{page.title}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <a
                        href={page.public_url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[12px] text-primary hover:underline"
                      >
                        /{page.advertiser_code}/{page.slug}
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(page.public_url)
                          toast.show(`Link ${page.public_url} disalin.`, 'success')
                        }}
                        className="text-[11px] font-medium text-ink-soft hover:text-ink"
                      >
                        Salin Link
                      </button>
                    </div>
                  </TableCell>
                  <TableCell>
                    {page.category ? (
                      <Badge tone="neutral">{page.category}</Badge>
                    ) : (
                      <span className="text-[12px] text-ink-muted">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge tone={page.mode === 'image' ? 'primary' : 'neutral'}>
                        {page.mode === 'image' ? `Gambar (${page.image_count})` : 'HTML Code'}
                      </Badge>
                      {page.has_pixel ? <Badge tone="success">Pixel</Badge> : null}
                      {page.cta_batch_key ? <Badge tone="webinar">CTA: {page.cta_batch_key}</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge
                      tone={
                        page.status === 'published'
                          ? 'success'
                          : page.status === 'archived'
                            ? 'neutral'
                            : 'warning'
                      }
                    >
                      {page.status === 'published'
                        ? 'Published'
                        : page.status === 'archived'
                          ? 'Arsip'
                          : 'Draft'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <p className="text-[12px] font-medium text-ink">
                      {page.advertiser_code}
                      {page.advertiser_name ? ` — ${page.advertiser_name}` : ''}
                    </p>
                    <p className="text-[11px] text-ink-soft">{page.creator_name ?? '-'}</p>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      {page.status === 'archived' ? (
                        <>
                          {page.can_edit ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busyId === page.id}
                              onClick={() => void handleArchiveOrRestore(page)}
                            >
                              Pulihkan
                            </Button>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyId === page.id}
                            onClick={() => void handleDuplicate(page)}
                          >
                            Duplikat
                          </Button>
                          {page.can_edit ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busyId === page.id}
                              onClick={() => setDeletingPage(page)}
                            >
                              Hapus
                            </Button>
                          ) : null}
                        </>
                      ) : (
                        <>
                          {page.can_edit ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busyId === page.id}
                              onClick={() => void openEdit(page)}
                            >
                              Edit
                            </Button>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyId === page.id}
                            onClick={() => void handleDuplicate(page)}
                          >
                            Duplikat
                          </Button>
                          {page.can_edit ? (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busyId === page.id}
                                onClick={() => void handleTogglePublish(page)}
                              >
                                {busyId === page.id
                                  ? '…'
                                  : page.status === 'published'
                                    ? 'Unpublish'
                                    : 'Publish'}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busyId === page.id}
                                onClick={() => void handleArchiveOrRestore(page)}
                              >
                                Arsipkan
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busyId === page.id}
                                onClick={() => setDeletingPage(page)}
                              >
                                Hapus
                              </Button>
                            </>
                          ) : null}
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </DataTable>
          )}
        </Card>
      )}

      {/* Modal Create Page: Pilih Metode LP Gambar atau LP HTML Code */}
      <Modal
        open={createPickerOpen}
        title="Buat Landing Page — Pilih Metode"
        onClose={() => setCreatePickerOpen(false)}
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-ink-soft">
            Pilih metode pembuatan LP yang ingin digunakan. Keduanya menghasilkan halaman statis cepat di{' '}
            <code className="font-mono">{publicBaseUrl.replace(/^https?:\/\//, '')}</code> dan mendukung Tracking Pixel serta CTA Jadwal.
          </p>
          <button
            type="button"
            onClick={() => startCreate('image')}
            className="rounded-lg border border-line bg-card p-3.5 text-left transition-colors hover:border-primary hover:bg-primary/5"
          >
            <p className="text-[14px] font-bold text-ink">LP Gambar (Galeri R2)</p>
            <p className="mt-0.5 text-[12px] text-ink-soft">
              Pilih & urutkan gambar dari Cloudflare R2. Link CDN gambar dan HTML dirakit otomatis di balik layar.
            </p>
          </button>
          <button
            type="button"
            onClick={() => startCreate('html')}
            className="rounded-lg border border-line bg-card p-3.5 text-left transition-colors hover:border-primary hover:bg-primary/5"
          >
            <p className="text-[14px] font-bold text-ink">LP HTML Code</p>
            <p className="mt-0.5 text-[12px] text-ink-soft">
              Paste langsung kode HTML custom Anda untuk dipublish ke Cloudflare Pages.
            </p>
          </button>
        </div>
      </Modal>

      {/* Modal Konfirmasi Hapus LP */}
      <Modal
        open={deletingPage !== null}
        title="Hapus Landing Page?"
        onClose={() => setDeletingPage(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDeletingPage(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={busyId !== null}
              onClick={() => void confirmDelete()}
            >
              {busyId ? 'Menghapus…' : 'Hapus Permanen'}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">
          LP <strong className="text-ink">{deletingPage?.title}</strong> (
          <code className="font-mono text-[12px]">
            /{deletingPage?.advertiser_code}/{deletingPage?.slug}
          </code>
          ) akan dihapus permanen
          {deletingPage?.status === 'published' ? ' dan dicabut dari Cloudflare Pages' : ''}.
        </p>
      </Modal>
    </div>
  )
}
