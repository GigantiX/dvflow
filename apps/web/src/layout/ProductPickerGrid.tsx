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
      className="inline-flex h-full w-full items-center justify-center bg-primary/10 text-primary"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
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
      className="h-full w-full object-contain"
    />
  )
}

/**
 * Grid card pilihan produk untuk ProductPickerScreen.
 *
 * Tersusun kiri-ke-kanan maksimal 4 card per baris (desktop/tablet lebar),
 * dengan card "Semua Produk" selalu berada di posisi pertama (pojok kiri atas),
 * dan produk berikutnya diurutkan sesuai abjad nama lengkap (tanpa kode produk).
 * Setiap card tersusun 1 baris (logo square 1:1 bersudut membulat di kiri + nama di kanan).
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
          'group relative flex h-full min-h-[84px] items-center gap-3 rounded-md border p-3.5 text-left transition-all',
          allActive
            ? 'border-primary bg-primary-soft ring-1 ring-primary/25'
            : 'border-primary/25 bg-primary-soft/45 hover:border-primary/60 hover:bg-primary-soft/80 hover:shadow-card',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex aspect-square h-12 w-12 shrink-0 items-center justify-center rounded-[12px] transition-colors',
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
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-bold leading-snug text-ink">Semua Produk</span>
          <span className="mt-0.5 block line-clamp-2 text-[11px] leading-snug text-ink-soft">
            Gabungan semua produk Anda
          </span>
        </span>
        {allActive ? (
          <span className="shrink-0">
            <Badge tone="primary">Aktif</Badge>
          </span>
        ) : null}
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
              'group relative flex h-full min-h-[84px] items-center gap-3 rounded-md border p-3.5 text-left transition-all',
              active
                ? 'border-primary bg-primary-soft/70 ring-1 ring-primary/20'
                : 'border-line bg-card hover:border-primary/50 hover:bg-soft/50 hover:shadow-card',
            )}
          >
            <span className="flex aspect-square h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-line/80 bg-soft/60">
              <ProductLogoPreview logoUrl={option.logo_url} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 block text-[13px] font-semibold leading-snug text-ink">{name}</span>
            </span>
            {active ? (
              <span className="shrink-0">
                <Badge tone="primary">Aktif</Badge>
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

export function ProductPickerSkeleton() {
  return (
    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4" aria-busy="true">
      <Skeleton height={84} />
      <Skeleton height={84} />
      <Skeleton height={84} />
      <Skeleton height={84} />
    </div>
  )
}
