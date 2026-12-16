import { useEffect, useState } from 'react'
import type { CalendarEventCandidate } from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { Modal } from '../../ui/Overlay'
import { checkCtaCalendarEvents } from './api'

export function CtaCalendarModal({
  open,
  advertiserCode,
  productCode,
  existingEventIds,
  onClose,
  onImport,
}: {
  open: boolean
  advertiserCode: string
  productCode?: string
  existingEventIds: Set<string>
  onClose: () => void
  onImport: (events: CalendarEventCandidate[]) => void
}) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [matched, setMatched] = useState<CalendarEventCandidate[]>([])
  const [others, setOthers] = useState<CalendarEventCandidate[]>([])
  const [assignedProducts, setAssignedProducts] = useState<string[]>([])
  const [showOthers, setShowOthers] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    setSelectedIds(new Set())
    checkCtaCalendarEvents(advertiserCode, productCode || undefined)
      .then((res) => {
        if (cancelled) return
        setMatched(res.matched_events)
        setOthers(res.other_events)
        setAssignedProducts(res.assigned_product_codes)
        setShowOthers(res.matched_events.length === 0 && res.other_events.length > 0)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof ApiError ? err.message : 'Gagal membaca Kalender Event.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, advertiserCode, productCode])

  const visibleList = showOthers ? [...matched, ...others] : matched

  function toggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function confirmImport() {
    const picked = visibleList.filter((ev) => selectedIds.has(ev.id))
    onImport(picked)
    onClose()
  }

  return (
    <Modal
      open={open}
      title="Cek Kalender Event"
      onClose={onClose}
      size="lg"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Tutup
          </Button>
          <Button variant="primary" size="sm" disabled={selectedIds.size === 0} onClick={confirmImport}>
            Tambahkan {selectedIds.size > 0 ? `${selectedIds.size} ` : ''}Jadwal ke Batch
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ink-soft">
          <span>
            {productCode
              ? `Menampilkan jadwal mendatang untuk produk ${productCode}.`
              : assignedProducts.length > 0
                ? `Menampilkan jadwal mendatang untuk produk pengiklan (${assignedProducts.join(', ')}).`
                : 'Menampilkan seluruh jadwal mendatang dari Kalender Event.'}
          </span>
          {others.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowOthers((prev) => !prev)}
              className="font-semibold text-primary hover:underline"
            >
              {showOthers ? 'Sembunyikan Produk Lain' : `Tampilkan Produk Lain (+${others.length})`}
            </button>
          ) : null}
        </div>

        {loading ? (
          <SkeletonRows rows={4} />
        ) : error ? (
          <ErrorState message={error} />
        ) : visibleList.length === 0 ? (
          <EmptyState
            title="Belum ada jadwal mendatang di Kalender Event"
            description="Anda tetap bisa menambahkan jadwal secara manual lewat tombol Tambah Jadwal Manual."
          />
        ) : (
          <div className="flex max-h-[380px] flex-col gap-2 overflow-y-auto pr-1">
            {visibleList.map((ev) => {
              const checked = selectedIds.has(ev.id)
              const alreadyAdded = existingEventIds.has(ev.id)
              return (
                <label
                  key={ev.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                    checked ? 'border-primary bg-primary/5' : 'border-line bg-card hover:bg-soft/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(ev.id)}
                    className="mt-1 h-4 w-4 accent-primary"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="primary">{ev.product_code}</Badge>
                      <Badge tone="neutral">{ev.category}</Badge>
                      {alreadyAdded ? <Badge tone="warning">Sudah di batch</Badge> : null}
                    </div>
                    <p className="mt-1 text-[13px] font-semibold text-ink">{ev.suggested_title}</p>
                    <p className="text-[12px] text-ink-soft">{ev.suggested_subtitle}</p>
                  </div>
                </label>
              )
            })}
          </div>
        )}
      </div>
    </Modal>
  )
}
