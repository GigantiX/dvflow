import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { LP_ALLOWED_IMAGE_TYPES, LP_MAX_IMAGE_BYTES } from '@dvflow/shared'
import { Button } from '../../ui/Button'
import { useToast } from '../../ui/Toast'
import { PRODUCT_LOGO_OPTIMIZATION, optimizeImageFile } from '../landing-page/image-optimizer'

const ALLOWED_TYPES_SET = new Set<string>(LP_ALLOWED_IMAGE_TYPES)
const MAX_RAW_INPUT_BYTES = 25 * 1024 * 1024

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

export type ProductLogoFieldProps = {
  currentLogoUrl: string | null
  pendingFile: File | null
  removeRequested: boolean
  disabled?: boolean
  onSelectFile: (file: File | null) => void
  onRequestRemove: () => void
}

/**
 * Input opsional upload/ganti/hapus logo produk di modal Konfigurasi Produk.
 * Logo otomatis di-resize proporsional maks. 200px & dikompres ke WebP sebelum upload ke CDN.
 * Hanya dirender untuk role Pimpro, Admin, Manajer, Owner, dan Developer.
 */
export function ProductLogoField({
  currentLogoUrl,
  pendingFile,
  removeRequested,
  disabled = false,
  onSelectFile,
  onRequestRemove,
}: ProductLogoFieldProps) {
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [optimizing, setOptimizing] = useState(false)
  const [compressionNote, setCompressionNote] = useState<string | null>(null)

  const pendingPreviewUrl = useMemo(() => {
    if (!pendingFile || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null
    try {
      return URL.createObjectURL(pendingFile)
    } catch {
      return null
    }
  }, [pendingFile])

  useEffect(() => {
    return () => {
      if (pendingPreviewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(pendingPreviewUrl)
      }
    }
  }, [pendingPreviewUrl])

  useEffect(() => {
    if (!pendingFile) setCompressionNote(null)
  }, [pendingFile])

  const previewUrl = pendingPreviewUrl ?? (removeRequested ? null : currentLogoUrl)
  const hasLogo = Boolean(previewUrl)
  const busy = disabled || optimizing

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const rawFile = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!rawFile) return

    if (rawFile.type && !ALLOWED_TYPES_SET.has(rawFile.type)) {
      toast.show('Format logo harus PNG, JPG, WebP, GIF, atau AVIF.', 'danger')
      return
    }
    if (rawFile.size <= 0 || rawFile.size > MAX_RAW_INPUT_BYTES) {
      toast.show('Ukuran file mentah logo maksimal 25 MB.', 'danger')
      return
    }

    setOptimizing(true)
    try {
      const result = await optimizeImageFile(rawFile, PRODUCT_LOGO_OPTIMIZATION)
      if (result.file.size <= 0 || result.file.size > LP_MAX_IMAGE_BYTES) {
        toast.show('Ukuran logo setelah optimasi melebihi batas 10 MB.', 'danger')
        return
      }

      if (result.optimized) {
        const dims = result.width && result.height ? ` · ${result.width}×${result.height}` : ''
        setCompressionNote(`${formatFileSize(result.originalBytes)} → ${formatFileSize(result.finalBytes)}${dims} WebP`)
      } else {
        setCompressionNote(formatFileSize(result.finalBytes))
      }
      onSelectFile(result.file)
    } catch {
      toast.show('Gagal memproses file logo.', 'danger')
    } finally {
      setOptimizing(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-soft/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-ink">Logo Produk (Opsional)</span>
        {pendingFile ? (
          <span className="truncate text-[11px] font-medium text-primary">
            {pendingFile.name}{compressionNote ? ` (${compressionNote})` : ''}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex aspect-square h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[14px] border border-line bg-card">
          {previewUrl ? (
            <img src={previewUrl} alt="Preview logo produk" className="h-full w-full object-contain" />
          ) : (
            <span className="text-[11px] text-ink-muted">Kosong</span>
          )}
        </div>

        <div className="flex flex-1 flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            id="config-products-logo-input"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            className="hidden"
            disabled={busy}
            onChange={(e) => void handleFileChange(e)}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={optimizing}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {hasLogo ? 'Ganti Logo' : 'Upload Logo'}
          </Button>
          {hasLogo ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setCompressionNote(null)
                onRequestRemove()
              }}
            >
              Hapus Logo
            </Button>
          ) : null}
        </div>
      </div>

      <p className="text-[11px] text-ink-muted">
        Otomatis di-resize maks. 200px &amp; dikompres ke WebP sebelum disimpan ke CDN. Opsional — bisa menyusul lewat Edit.
      </p>
    </div>
  )
}
