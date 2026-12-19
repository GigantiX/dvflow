import { useEffect, useMemo, useRef, type ChangeEvent } from 'react'
import { LP_ALLOWED_IMAGE_TYPES, LP_MAX_IMAGE_BYTES } from '@dvflow/shared'
import { Button } from '../../ui/Button'
import { useToast } from '../../ui/Toast'

const ALLOWED_TYPES_SET = new Set<string>(LP_ALLOWED_IMAGE_TYPES)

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

  const previewUrl = pendingPreviewUrl ?? (removeRequested ? null : currentLogoUrl)
  const hasLogo = Boolean(previewUrl)

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!file) return

    if (file.type && !ALLOWED_TYPES_SET.has(file.type)) {
      toast.show('Format logo harus PNG, JPG, WebP, GIF, atau AVIF.', 'danger')
      return
    }
    if (file.size <= 0 || file.size > LP_MAX_IMAGE_BYTES) {
      toast.show('Ukuran logo maksimal 10 MB.', 'danger')
      return
    }

    onSelectFile(file)
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-soft/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-ink">Logo Produk (Opsional)</span>
        {pendingFile ? (
          <span className="truncate text-[11px] font-medium text-primary">{pendingFile.name}</span>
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
            disabled={disabled}
            onChange={handleFileChange}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {hasLogo ? 'Ganti Logo' : 'Upload Logo'}
          </Button>
          {hasLogo ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={onRequestRemove}
            >
              Hapus Logo
            </Button>
          ) : null}
        </div>
      </div>

      <p className="text-[11px] text-ink-muted">
        Disimpan ke CDN (PNG, JPG, WebP, GIF, AVIF, maks. 10 MB). Opsional — bisa ditambahkan menyusul lewat Edit.
      </p>
    </div>
  )
}
