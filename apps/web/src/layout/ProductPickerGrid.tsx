import { useEffect, useMemo, useState } from 'react'
import type { ConfigOption } from '../lib/queries'
import { Badge } from '../ui/Badge'
import { Skeleton } from '../ui/Feedback'
import { cn } from '../ui/cn'

function productOptionName(option: ConfigOption): string {
  return option.name ?? option.label
}

function ProductLogoFallback() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-12 w-12 items-center justify-center rounded-sm bg-primary/10 text-primary"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
        <path d="m3.3 7 8.7 5 8.7-5" />
        <path d="M12 22V12" />
      </svg>
    </span>
  )
}

function ProductLogoPreview({ logoUrl }: { logoUrl: string | null | undefined }) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [logoUrl])

  if (!logoUrl || failed) {
    return <ProductLogoFallback />
  }

  return (
    <img
      src={logoUrl}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className="max-h-full max-w-full object-contain"
    />
  )
}

/**
 * Grid card pilihan produk untuk ProductPickerScreen.
 *
 * Tersusun kiri-ke-kanan maksimal 4 card per baris (desktop/tablet lebar),
 * dengan card "Semua Produk" selalu berada di posisi pertama (pojok kiri atas),
 * dan produk berikutnya diurutkan sesuai abjad nama lengkap (tanpa kode produk).
 */
export function ProductPickerGrid({
  options,
  chosen,
  activeCode,
  onChoose,
}: {
  options: ConfigOption[]
  chosen: boolean
  activeCode: string
  onChoose: (code: string) => void
}) {
  const allActive = chosen && activeCode === ''
  const sortedOptions = useMemo(
    () =>
      [...options].sort((left, right) =>
        productOptionName(left).localeCompare(productOptionName(right), 'id', { sensitivity: 'base' }),
      ),
    [options],
  )

  return (
    <div
      data-testid="product-picker-grid"
      className="grid max-h-[65vh] grid-cols-1 gap-3 overflow-y-auto p-1 sm:grid-cols-2 md:grid-cols-4"
    >
      <button
        type="button"
        aria-label="Semua Produk"
        aria-pressed={allActive}
        onClick={() => onChoose('')}
        className={cn(
          'group relative flex h-full min-h-[148px] flex-col justify-between rounded-md border p-4 text-left transition-all',
          allActive
            ? 'border-primary bg-primary-soft ring-1 ring-primary/25'
            : 'border-primary/25 bg-primary-soft/45 hover:border-primary/60 hover:bg-primary-soft/80 hover:shadow-card',
        )}
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex h-9 w-9 items-center justify-center rounded-xs transition-colors',
              allActive
                ? 'bg-primary text-white'
                : 'bg-primary/10 text-primary group-hover:bg-primary group-hover:text-white',
            )}
          >
            <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5">
              <rect x="3" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
              <rect x="11" y="3" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
              <rect x="3" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
              <rect x="11" y="11" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </span>
          {allActive ? <Badge tone="primary">Aktif</Badge> : null}
        </span>
        <span className="mt-3 block min-w-0">
          <span className="block text-[14px] font-bold leading-snug text-ink">Semua Produk</span>
          <span className="mt-1 block line-clamp-2 text-[12px] leading-relaxed text-ink-soft">
            Data gabungan semua produk yang ditugaskan kepada Anda.
          </span>
        </span>
      </button>

      {sortedOptions.map((option) => {
        const active = chosen && option.value === activeCode
        const name = productOptionName(option)
        return (
          <button
            key={option.value}
            type="button"
            aria-label={name}
            aria-pressed={active}
            onClick={() => onChoose(option.value)}
            className={cn(
              'group relative flex h-full min-h-[148px] flex-col items-center justify-between rounded-md border p-4 text-center transition-all',
              active
                ? 'border-primary bg-primary-soft/70 ring-1 ring-primary/20'
                : 'border-line bg-card hover:border-primary/50 hover:bg-soft/50 hover:shadow-card',
            )}
          >
            {active ? (
              <span className="absolute right-2.5 top-2.5">
                <Badge tone="primary">Aktif</Badge>
              </span>
            ) : null}
            <span className="flex h-16 w-full items-center justify-center overflow-hidden rounded-sm bg-soft/60 p-1.5">
              <ProductLogoPreview logoUrl={option.logo_url} />
            </span>
            <span className="mt-3 block w-full min-w-0">
              <span className="line-clamp-2 block text-[13px] font-semibold leading-snug text-ink">{name}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function ProductPickerSkeleton() {
  return (
    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4" aria-busy="true">
      <Skeleton height={148} />
      <Skeleton height={148} />
      <Skeleton height={148} />
      <Skeleton height={148} />
    </div>
  )
}
