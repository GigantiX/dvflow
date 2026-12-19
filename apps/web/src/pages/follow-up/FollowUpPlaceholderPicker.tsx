import { useState } from 'react'
import { FOLLOW_UP_PLACEHOLDER_GLOSSARY, FOLLOW_UP_PLACEHOLDER_GROUPS } from '@dvflow/shared'
import { Button } from '../../ui/Button'
import { Modal } from '../../ui/Overlay'
import { cn } from '../../ui/cn'

/**
 * 3 grup chip placeholder dinamis OrderOnline & Kalender Event:
 *   1. Peserta & Order
 *   2. Acara & Jadwal
 *   3. Pembayaran & Link
 *
 * Setiap chip menampilkan tooltip penjelasan saat kursor diarahkan, plus
 * tombol "Lihat Penjelasan" yang membuka modal glosarium lengkap.
 */
export function FollowUpPlaceholderPicker({
  onPick,
  disabled = false,
  tone = 'soft',
  title,
}: {
  onPick: (name: string) => void
  disabled?: boolean
  tone?: 'soft' | 'pill'
  title?: string
}) {
  const [glossaryOpen, setGlossaryOpen] = useState(false)
  const [hoveredName, setHoveredName] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
          {title ?? 'Variabel Dinamis (klik untuk sisipkan)'}
        </span>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setGlossaryOpen(true)}
          className="text-[11px] font-semibold text-primary hover:underline"
        >
          Lihat Penjelasan
        </button>
      </div>

      {FOLLOW_UP_PLACEHOLDER_GROUPS.map((group) => (
        <div key={group.key}>
          <p className="mb-1 text-[11px] font-semibold text-ink-soft">{group.label}</p>
          <div className="flex flex-wrap gap-1.5">
            {group.placeholders.map((name) => {
              const info = FOLLOW_UP_PLACEHOLDER_GLOSSARY[name]
              const showTooltip = hoveredName === name
              return (
                <span key={name} className="relative inline-flex">
                  <button
                    type="button"
                    disabled={disabled}
                    title={`${info.description} Contoh: ${info.example}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHoveredName(name)}
                    onMouseLeave={() => setHoveredName((cur) => (cur === name ? null : cur))}
                    onFocus={() => setHoveredName(name)}
                    onBlur={() => setHoveredName((cur) => (cur === name ? null : cur))}
                    onClick={() => onPick(name)}
                    className={cn(
                      tone === 'pill'
                        ? 'rounded-full bg-primary-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-primary hover:bg-primary/15 disabled:opacity-50'
                        : 'rounded-sm border border-line bg-soft px-2 py-0.5 font-mono text-[11px] text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50',
                    )}
                  >
                    {`{{${name}}}`}
                  </button>
                  {showTooltip ? (
                    <span
                      role="tooltip"
                      className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 w-max max-w-[240px] -translate-x-1/2 rounded-md bg-ink px-2.5 py-1.5 text-[11px] leading-snug text-white shadow-md"
                    >
                      <span className="block">{info.description}</span>
                      <span className="mt-0.5 block text-[10px] text-white/75">Contoh: {info.example}</span>
                    </span>
                  ) : null}
                </span>
              )
            })}
          </div>
        </div>
      ))}

      <Modal
        open={glossaryOpen}
        title="Penjelasan Variabel Dinamis"
        size="lg"
        onClose={() => setGlossaryOpen(false)}
        footer={
          <Button variant="primary" size="sm" onClick={() => setGlossaryOpen(false)}>
            Tutup
          </Button>
        }
      >
        <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pr-1">
          <p className="text-[12px] text-ink-soft">
            Variabel yang datanya kosong pada order atau Kalender Event otomatis dikosongkan tanpa error.
          </p>
          {FOLLOW_UP_PLACEHOLDER_GROUPS.map((group) => (
            <div key={group.key} className="flex flex-col gap-1.5">
              <h3 className="text-[12px] font-bold uppercase tracking-wide text-ink">
                {group.label}
              </h3>
              <div className="divide-y divide-line rounded-md border border-line">
                {group.placeholders.map((name) => {
                  const info = FOLLOW_UP_PLACEHOLDER_GLOSSARY[name]
                  return (
                    <div key={name} className="flex flex-col gap-0.5 px-3 py-2 text-[12px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                      <div className="min-w-0 flex-1">
                        <code className="font-mono font-semibold text-primary">{`{{${name}}}`}</code>
                        <span className="ml-2 text-ink">{info.description}</span>
                      </div>
                      <span className="shrink-0 text-[11px] text-ink-soft">
                        Contoh: <span className="font-medium text-ink">{info.example}</span>
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}
