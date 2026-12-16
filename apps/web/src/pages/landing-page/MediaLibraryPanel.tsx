import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { LP_MAX_IMAGE_BYTES } from '@dvflow/shared'
import type { PageSize } from '../../lib/filters'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { SearchInput, Select, TextInput } from '../../ui/Field'
import { Modal } from '../../ui/Overlay'
import { Pagination } from '../../ui/Pagination'
import { useToast } from '../../ui/Toast'
import {
  deleteLpMedia,
  fetchLpMedia,
  formatBytes,
  formatMediaType,
  renameLpMedia,
  uploadLpMediaFile,
  type LpMediaItem,
  type LpUploaderSummary,
} from './api'
import {
  DEFAULT_IMAGE_OPTIMIZATION,
  IMAGE_MAX_WIDTH_PRESETS,
  IMAGE_TARGET_SIZE_PRESETS,
  optimizeImageFile,
} from './image-optimizer'

const MAX_RAW_INPUT_BYTES = 25 * 1024 * 1024 // 25 MB sebelum optimasi di browser

type MediaLibraryPanelProps = {
  /** `manage` = tab Galeri Media penuh; `pick` = mode pilih gambar berurutan untuk LP Gambar. */
  mode: 'manage' | 'pick'
  onPickConfirm?: (selected: LpMediaItem[]) => void
  onPickCancel?: () => void
}


export function MediaLibraryPanel({ mode, onPickConfirm, onPickCancel }: MediaLibraryPanelProps) {
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [uploadedBy, setUploadedBy] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<PageSize>(50)

  const [items, setItems] = useState<LpMediaItem[]>([])
  const [total, setTotal] = useState(0)
  const [uploaders, setUploaders] = useState<LpUploaderSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const [uploading, setUploading] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [optimizeEnabled, setOptimizeEnabled] = useState(DEFAULT_IMAGE_OPTIMIZATION.enabled)
  const [maxWidthPreset, setMaxWidthPreset] = useState('700')
  const [targetSizePreset, setTargetSizePreset] = useState('80')

  // Mode pick: simpan urutan klik user (1, 2, 3...)
  const [pickedItems, setPickedItems] = useState<LpMediaItem[]>([])

  // Mode manage: rename & delete modal
  const [renaming, setRenaming] = useState<LpMediaItem | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleting, setDeleting] = useState<LpMediaItem | null>(null)
  const [actionBusy, setActionBusy] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchLpMedia({
      uploaded_by: uploadedBy,
      search: debouncedSearch,
      page,
      page_size: pageSize,
    })
      .then((res) => {
        if (cancelled) return
        setItems(res.items)
        setTotal(res.total)
        setUploaders(res.uploaders)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof ApiError ? err.message : 'Gagal memuat Galeri Media R2.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [uploadedBy, debouncedSearch, page, pageSize, reloadTick])

  async function handleFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList)
    if (files.length === 0 || uploading) return
    setUploading(true)

    const selectedWidth = IMAGE_MAX_WIDTH_PRESETS.find((p) => p.value === maxWidthPreset)?.maxWidth ?? 700
    const selectedTargetBytes =
      IMAGE_TARGET_SIZE_PRESETS.find((p) => p.value === targetSizePreset)?.targetMaxBytes ?? 80 * 1024

    let uploadedCount = 0
    let dedupCount = 0
    let optimizedCount = 0
    let totalOriginalBytes = 0
    let totalFinalBytes = 0
    const failedMessages: string[] = []
    const newlyUploaded: LpMediaItem[] = []

    for (const file of files) {
      if (file.size > MAX_RAW_INPUT_BYTES) {
        failedMessages.push(`${file.name}: melebihi batas input 25 MB`)
        continue
      }
      try {
        const result = await optimizeImageFile(file, {
          enabled: optimizeEnabled,
          maxWidth: selectedWidth,
          targetMaxBytes: selectedTargetBytes,
        })
        if (result.file.size > LP_MAX_IMAGE_BYTES) {
          failedMessages.push(`${file.name}: hasil tetap melebihi 10 MB`)
          continue
        }
        const precomputedDims =
          result.width && result.height ? { width: result.width, height: result.height } : null
        const res = await uploadLpMediaFile(result.file, undefined, precomputedDims)
        newlyUploaded.push(res.asset)
        if (res.deduplicated) {
          dedupCount += 1
        } else {
          uploadedCount += 1
          if (result.optimized) {
            optimizedCount += 1
            totalOriginalBytes += result.originalBytes
            totalFinalBytes += result.finalBytes
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof ApiError ? err.message : 'gagal upload'
        failedMessages.push(`${file.name}: ${msg}`)
      }
    }

    setUploading(false)
    if (uploadedCount > 0 || dedupCount > 0) {
      const parts: string[] = []
      if (uploadedCount > 0) parts.push(`${uploadedCount} gambar diupload ke R2`)
      if (optimizedCount > 0 && totalOriginalBytes > 0) {
        const savedPct = Math.max(0, Math.round(((totalOriginalBytes - totalFinalBytes) / totalOriginalBytes) * 100))
        parts.push(
          `WebP${savedPct > 0 ? ` hemat ${savedPct}%` : ''} (${formatBytes(totalOriginalBytes)} → ${formatBytes(totalFinalBytes)})`,
        )
      }
      if (dedupCount > 0) parts.push(`${dedupCount} gambar identik langsung reuse (hemat R2)`)
      toast.show(parts.join(' • '), 'success')
      setReloadTick((t) => t + 1)

      if (mode === 'pick' && newlyUploaded.length > 0) {
        setPickedItems((prev) => {
          const next = [...prev]
          for (const asset of newlyUploaded) {
            if (!next.some((existing) => existing.id === asset.id)) next.push(asset)
          }
          return next
        })
      }
    }
    if (failedMessages.length > 0) {
      toast.show(`Sebagian upload gagal: ${failedMessages.slice(0, 2).join('; ')}`, 'danger')
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) {
      void handleFiles(event.target.files)
      event.target.value = ''
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragActive(false)
    if (event.dataTransfer.files) void handleFiles(event.dataTransfer.files)
  }

  function togglePick(asset: LpMediaItem) {
    setPickedItems((prev) => {
      const exists = prev.some((item) => item.id === asset.id)
      if (exists) return prev.filter((item) => item.id !== asset.id)
      return [...prev, asset]
    })
  }

  async function saveRename() {
    if (!renaming || actionBusy) return
    const nextTitle = renameValue.trim()
    if (!nextTitle) return
    setActionBusy(true)
    try {
      await renameLpMedia(renaming.id, nextTitle)
      toast.show('Judul gambar diperbarui.', 'success')
      setRenaming(null)
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengubah judul gambar.', 'danger')
    } finally {
      setActionBusy(false)
    }
  }

  async function confirmDelete() {
    if (!deleting || actionBusy) return
    setActionBusy(true)
    try {
      await deleteLpMedia(deleting.id)
      toast.show('Gambar dihapus dari Galeri & R2.', 'success')
      setDeleting(null)
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menghapus gambar.', 'danger')
    } finally {
      setActionBusy(false)
    }
  }

  const uploaderOptions = [
    { value: 'all', label: 'Semua Pengupload' },
    { value: 'me', label: 'Upload Saya' },
    ...uploaders.map((u) => ({
      value: u.id,
      label: `${u.display_name} (${u.count})`,
    })),
  ]

  return (
    <div className="flex flex-col gap-4">
      {/* Zona Upload Multi-Gambar ke R2 */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragActive(true)
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`flex flex-col gap-3 rounded-lg border-2 border-dashed p-4 transition-colors ${
          dragActive ? 'border-primary bg-primary/5' : 'border-line bg-soft/40'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">
              Upload Gambar ke Cloudflare R2
            </p>
            <p className="text-[12px] text-ink-soft">
              Format JPG, PNG, WebP, GIF, AVIF. Gambar otomatis dikonversi ke WebP ringan &amp; dideduplikasi agar hemat R2.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
              multiple
              className="hidden"
              onChange={handleInputChange}
            />
            <Button
              variant="primary"
              size="sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? 'Mengoptimasi & upload…' : 'Pilih / Upload Gambar'}
            </Button>
          </div>
        </div>

        {/* Pengaturan Optimasi Otomatis WebP (Resolusi & Target KB) */}
        <div className="flex flex-wrap items-center gap-3 border-t border-line/70 pt-2.5 text-[12px]">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink">
            <input
              type="checkbox"
              checked={optimizeEnabled}
              onChange={(e) => setOptimizeEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-line accent-primary"
            />
            <span>Optimasi otomatis ke WebP</span>
          </label>

          {optimizeEnabled ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-ink-soft">
                <span>Lebar maks:</span>
                <select
                  aria-label="Lebar maksimal gambar"
                  value={maxWidthPreset}
                  onChange={(e) => setMaxWidthPreset(e.target.value)}
                  className="h-8 rounded-sm border border-line bg-card px-2 text-[12px] font-medium text-ink focus:border-primary focus:outline-none"
                >
                  {IMAGE_MAX_WIDTH_PRESETS.map((preset) => (
                    <option key={preset.value} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-ink-soft">
                <span>Target ukuran:</span>
                <select
                  aria-label="Target ukuran file gambar"
                  value={targetSizePreset}
                  onChange={(e) => setTargetSizePreset(e.target.value)}
                  className="h-8 rounded-sm border border-line bg-card px-2 text-[12px] font-medium text-ink focus:border-primary focus:outline-none"
                >
                  {IMAGE_TARGET_SIZE_PRESETS.map((preset) => (
                    <option key={preset.value} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <span className="text-[11.5px] text-ink-muted">
              File diupload apa adanya tanpa resize/kompresi (maks 10 MB/file).
            </span>
          )}
        </div>
      </div>

      {/* Filter Pengupload + Pencarian */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setUploadedBy('all')
              setPage(1)
            }}
            className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
              uploadedBy === 'all' ? 'bg-primary text-white' : 'bg-soft text-ink-soft hover:text-ink'
            }`}
          >
            Semua Tim
          </button>
          <button
            type="button"
            onClick={() => {
              setUploadedBy('me')
              setPage(1)
            }}
            className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
              uploadedBy === 'me' ? 'bg-primary text-white' : 'bg-soft text-ink-soft hover:text-ink'
            }`}
          >
            Upload Saya
          </button>
          <div className="w-[220px] max-w-full">
            <Select
              id={`lp-media-uploader-${mode}`}
              ariaLabel="Filter siapa yang upload"
              value={uploadedBy}
              options={uploaderOptions}
              onChange={(value) => {
                setUploadedBy(value)
                setPage(1)
              }}
            />
          </div>
        </div>

        <SearchInput
          id={`lp-media-search-${mode}`}
          value={search}
          onChange={setSearch}
          placeholder="Cari judul atau nama file…"
        />
      </div>

      {/* Grid Gambar */}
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
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            title="Belum ada gambar di Galeri R2"
            description={
              uploadedBy !== 'all' || debouncedSearch !== ''
                ? 'Tidak ada gambar yang cocok dengan filter pengupload atau kata kunci pencarian.'
                : 'Upload gambar pertama Anda di atas. Gambar yang sudah diupload bisa dipakai ulang oleh seluruh tim.'
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((asset) => {
            const pickIndex = pickedItems.findIndex((p) => p.id === asset.id)
            const isPicked = pickIndex >= 0
            return (
              <div
                key={asset.id}
                onClick={mode === 'pick' ? () => togglePick(asset) : undefined}
                className={`group flex flex-col overflow-hidden rounded-lg border bg-card transition-all ${
                  mode === 'pick' ? 'cursor-pointer hover:border-primary' : 'border-line'
                } ${isPicked ? 'border-primary ring-2 ring-primary/30' : 'border-line'}`}
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-soft">
                  <img
                    src={asset.url}
                    alt={asset.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  {mode === 'pick' && isPicked ? (
                    <span className="absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-primary text-[12px] font-bold text-white shadow">
                      {pickIndex + 1}
                    </span>
                  ) : null}
                  {asset.usage_count > 0 ? (
                    <span className="absolute right-2 top-2 rounded bg-ink/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      Dipakai {asset.usage_count} LP
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-1 flex-col gap-1 p-2.5">
                  <p className="truncate text-[12px] font-semibold text-ink" title={asset.title}>
                    {asset.title}
                  </p>
                  <p className="truncate text-[11px] text-ink-soft">
                    Oleh: <span className="font-medium text-ink">{asset.uploader_name ?? 'Sistem'}</span>
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-ink-muted">
                    <span className="rounded bg-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-soft">
                      {formatMediaType(asset.content_type, asset.original_filename)}
                    </span>
                    <span>• {formatBytes(asset.size_bytes)}</span>
                    {asset.width && asset.height ? (
                      <span>
                        • {asset.width}×{asset.height}
                      </span>
                    ) : null}
                  </div>

                  {mode === 'manage' ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          void navigator.clipboard?.writeText(asset.url)
                          toast.show('URL CDN gambar disalin.', 'success')
                        }}
                      >
                        Salin URL
                      </Button>
                      {asset.can_delete ? (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setRenaming(asset)
                              setRenameValue(asset.title)
                            }}
                          >
                            Ubah
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeleting(asset)}
                          >
                            Hapus
                          </Button>
                        </>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-2 border-t border-line pt-1.5">
                      <Badge tone={isPicked ? 'primary' : 'neutral'}>
                        {isPicked ? `Terpilih #${pickIndex + 1}` : 'Klik untuk pilih'}
                      </Badge>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {total > pageSize ? (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={(next) => {
            setPageSize(next)
            setPage(1)
          }}
        />
      ) : null}

      {/* Footer sticky saat mode picker */}
      {mode === 'pick' ? (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-card pt-3">
          <p className="text-[12px] text-ink-soft">
            {pickedItems.length === 0
              ? 'Klik gambar sesuai urutan yang ingin ditambahkan ke LP.'
              : `${pickedItems.length} gambar dipilih sesuai urutan klik.`}
          </p>
          <div className="flex items-center gap-2">
            {onPickCancel ? (
              <Button variant="secondary" size="sm" onClick={onPickCancel}>
                Batal
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="sm"
              disabled={pickedItems.length === 0}
              onClick={() => onPickConfirm?.(pickedItems)}
            >
              Tambahkan {pickedItems.length > 0 ? `${pickedItems.length} ` : ''}Gambar ke LP
            </Button>
          </div>
        </div>
      ) : null}

      {/* Modal Ubah Judul */}
      <Modal
        open={renaming !== null}
        title="Ubah Judul Gambar"
        onClose={() => setRenaming(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setRenaming(null)}>
              Batal
            </Button>
            <Button variant="primary" size="sm" disabled={actionBusy || !renameValue.trim()} onClick={() => void saveRename()}>
              {actionBusy ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </>
        }
      >
        <TextInput
          id="lp-media-rename-input"
          label="Judul Gambar"
          value={renameValue}
          onChange={setRenameValue}
          maxLength={160}
        />
      </Modal>

      {/* Modal Konfirmasi Hapus */}
      <Modal
        open={deleting !== null}
        title="Hapus Gambar dari R2?"
        onClose={() => setDeleting(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDeleting(null)}>
              Batal
            </Button>
            <Button variant="danger" size="sm" disabled={actionBusy} onClick={() => void confirmDelete()}>
              {actionBusy
                ? 'Menghapus…'
                : (deleting?.usage_count ?? 0) > 0
                  ? 'Tetap Hapus Permanen'
                  : 'Hapus Permanen'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-ink-soft">
            Gambar <strong className="text-ink">{deleting?.title}</strong> akan dihapus permanen dari Galeri dan Cloudflare R2.
          </p>

          {(deleting?.usage_count ?? 0) > 0 ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-700/70 dark:bg-amber-950/30">
              <p className="text-[12.5px] font-semibold text-amber-900 dark:text-amber-200">
                Sedang dipakai di {deleting?.used_by?.length || deleting?.usage_count} Landing Page:
              </p>
              <p className="mt-0.5 text-[11.5px] text-amber-800/90 dark:text-amber-300/90">
                Jika tetap dihapus, gambar pada LP berikut tidak akan tampil lagi sampai kamu menggantinya.
              </p>

              {(deleting?.used_by?.length ?? 0) > 0 ? (
                <>
                  <ul
                    data-testid="lp-media-delete-usage-list"
                    className="mt-2 max-h-[252px] divide-y divide-amber-200/80 overflow-y-auto rounded-md border border-amber-200 bg-card dark:divide-amber-800/60 dark:border-amber-800/60"
                  >
                    {deleting?.used_by?.map((lp) => (
                      <li
                        key={lp.id}
                        className="flex min-h-[36px] items-center justify-between gap-2 px-2.5 py-1.5 text-[12px]"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-ink" title={lp.title}>
                            {lp.title}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                          /{lp.advertiser_code}/{lp.slug}
                        </span>
                        <Badge
                          tone={
                            lp.status === 'published'
                              ? 'success'
                              : lp.status === 'archived'
                                ? 'neutral'
                                : 'warning'
                          }
                        >
                          {lp.status === 'published' ? 'Published' : lp.status === 'archived' ? 'Arsip' : 'Draft'}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                  {(deleting?.used_by?.length ?? 0) > 7 ? (
                    <p className="mt-1.5 text-[11px] text-amber-800/80 dark:text-amber-300/80">
                      Menampilkan maks. 7 baris — scroll daftar untuk melihat seluruh {deleting?.used_by?.length} LP.
                    </p>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </Modal>
    </div>
  )
}
