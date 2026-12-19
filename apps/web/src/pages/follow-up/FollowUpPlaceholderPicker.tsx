import { FOLLOW_UP_PLACEHOLDER_GROUPS } from '@dvflow/shared'
import { cn } from '../../ui/cn'

/**
 * 3 grup chip placeholder dinamis OrderOnline & Kalender Event:
 *   1. Peserta & Order
 *   2. Acara & Jadwal
 *   3. Pembayaran & Link
 */
export function FollowUpPlaceholderPicker({
  onPick,
  disabled = false,
  tone = 'soft',
}: {
  onPick: (name: string) => void
  disabled?: boolean
  tone?: 'soft' | 'pill'
}) {
  return (
    <div className="flex flex-col gap-2.5">
      {FOLLOW_UP_PLACEHOLDER_GROUPS.map((group) => (
        <div key={group.key}>
          <p className="mb-1 text-[11px] font-semibold text-ink-soft">{group.label}</p>
          <div className="flex flex-wrap gap-1.5">
            {group.placeholders.map((name) => (
              <button
                key={name}
                type="button"
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(name)}
                className={cn(
                  tone === 'pill'
                    ? 'rounded-full bg-primary-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-primary hover:bg-primary/15 disabled:opacity-50'
                    : 'rounded-sm border border-line bg-soft px-2 py-0.5 font-mono text-[11px] text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50',
                )}
              >
                {`{{${name}}}`}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
