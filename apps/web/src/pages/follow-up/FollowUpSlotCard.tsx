import {
  FOLLOW_UP_DEFAULT_SEND_TIME,
  FOLLOW_UP_SLOT_META,
  FOLLOW_UP_TEMPLATE_MAX_LENGTH,
  type FollowUpSlot,
  type FollowUpTriggerStatus,
} from '@dvflow/shared'
import { cn } from '../../ui/cn'

export type FollowUpRuleDraft = {
  trigger_status: FollowUpTriggerStatus
  schedule_mode: 'instant' | 'hours' | 'days'
  schedule_value: number
  send_time: string
  is_active: boolean
}

const HOUR_OPTIONS = Array.from({ length: 48 }, (_, index) => index + 1)
const DAY_OPTIONS = Array.from({ length: 14 }, (_, index) => index + 1)

export function defaultRuleDraftForSlot(slot: FollowUpSlot): FollowUpRuleDraft {
  if (slot === 1) {
    return { trigger_status: 'Pending', schedule_mode: 'instant', schedule_value: 0, send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false }
  }
  if (slot === 2) {
    return { trigger_status: 'Paid', schedule_mode: 'instant', schedule_value: 0, send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false }
  }
  const defaults: Record<number, FollowUpRuleDraft> = {
    3: { trigger_status: 'Pending', schedule_mode: 'hours', schedule_value: 6, send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false },
    4: { trigger_status: 'Pending', schedule_mode: 'hours', schedule_value: 24, send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false },
    5: { trigger_status: 'Pending', schedule_mode: 'days', schedule_value: 2, send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false },
    6: { trigger_status: 'Paid', schedule_mode: 'days', schedule_value: 3, send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false },
  }
  return defaults[slot] ?? defaults[3]!
}

const selectCls =
  'h-8 rounded-sm border border-line bg-card px-2 text-[12px] text-ink outline-none focus:border-primary disabled:cursor-not-allowed disabled:bg-soft disabled:text-ink-muted'

export function FollowUpSlotCard({
  slot,
  body,
  rule,
  isPreview,
  disabled,
  textareaRef,
  onCursorChange,
  onFocus,
  onChangeBody,
  onChangeRule,
}: {
  slot: FollowUpSlot
  body: string
  rule: FollowUpRuleDraft
  isPreview: boolean
  disabled?: boolean
  textareaRef?: (el: HTMLTextAreaElement | null) => void
  onCursorChange?: (start: number, end: number) => void
  onFocus: () => void
  onChangeBody: (value: string) => void
  onChangeRule: (patch: Partial<FollowUpRuleDraft>) => void
}) {
  const meta = FOLLOW_UP_SLOT_META[slot]
  const isScheduled = meta.type === 'scheduled'
  const isDays = rule.schedule_mode === 'days'
  const textareaId = `follow-up-f${slot}`

  return (
    <div
      onFocus={onFocus}
      className={cn(
        'flex flex-col gap-2.5 rounded-lg border p-3 transition-colors',
        isPreview ? 'border-primary/50 bg-card' : 'border-line bg-soft/20',
      )}
    >
      {/* Baris 1: 1 Judul Tunggal + Toggle Aktif/Mati */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <label htmlFor={textareaId} className="text-[14px] font-bold text-ink">
            {meta.label}
          </label>
          {slot === 1 ? (
            <span className="text-[11px] text-ink-soft">Otomatis saat pendaftar baru (Pending)</span>
          ) : slot === 2 ? (
            <span className="text-[11px] text-ink-soft">Otomatis saat pembayaran diterima</span>
          ) : null}
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={rule.is_active}
          aria-label={`Aktifkan ${meta.label}`}
          disabled={disabled}
          onClick={() => onChangeRule({ is_active: !rule.is_active })}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50',
            rule.is_active
              ? 'border-success/40 bg-success-soft text-success'
              : 'border-line bg-card text-ink-soft hover:text-ink',
          )}
        >
          <span
            aria-hidden="true"
            className={cn('h-2 w-2 rounded-full', rule.is_active ? 'bg-success' : 'bg-ink-muted/50')}
          />
          {rule.is_active ? 'Aktif' : 'Nonaktif'}
        </button>
      </div>

      {/* Baris 2 (khusus FU-1..FU-4): Target + Satuan (Jam/Hari) + Nilai Valid Dropdown + Jam WIB */}
      {isScheduled ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-line/70 bg-soft/40 px-2.5 py-2">
          <select
            aria-label={`Target status ${meta.label}`}
            value={rule.trigger_status}
            disabled={disabled}
            onChange={(e) => onChangeRule({ trigger_status: e.target.value as FollowUpTriggerStatus })}
            className={selectCls}
          >
            <option value="Pending">Belum Paid (Pending)</option>
            <option value="Paid">Sudah Paid (Upselling)</option>
          </select>

          <select
            aria-label={`Satuan waktu ${meta.label}`}
            value={isDays ? 'days' : 'hours'}
            disabled={disabled}
            onChange={(e) => {
              const nextMode = e.target.value === 'days' ? 'days' : 'hours'
              const nextVal =
                nextMode === 'days'
                  ? rule.schedule_value >= 1 && rule.schedule_value <= 14 ? rule.schedule_value : 1
                  : rule.schedule_value >= 1 && rule.schedule_value <= 48 ? rule.schedule_value : 6
              onChangeRule({ schedule_mode: nextMode, schedule_value: nextVal })
            }}
            className={selectCls}
          >
            <option value="hours">Jam</option>
            <option value="days">Hari</option>
          </select>

          {isDays ? (
            <>
              <select
                aria-label={`Jumlah hari ${meta.label}`}
                value={String(Math.min(14, Math.max(1, rule.schedule_value || 1)))}
                disabled={disabled}
                onChange={(e) => onChangeRule({ schedule_value: Number(e.target.value) })}
                className={selectCls}
              >
                {DAY_OPTIONS.map((d) => (
                  <option key={d} value={String(d)}>
                    H+{d} ({d} hari)
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-ink-soft">Jam</span>
                <input
                  aria-label={`Jam kirim WIB ${meta.label}`}
                  type="time"
                  value={rule.send_time || FOLLOW_UP_DEFAULT_SEND_TIME}
                  disabled={disabled}
                  onChange={(e) => onChangeRule({ send_time: e.target.value })}
                  className={selectCls}
                />
                <span className="text-[11px] text-ink-soft">WIB</span>
              </div>
            </>
          ) : (
            <select
              aria-label={`Jumlah jam ${meta.label}`}
              value={String(Math.min(48, Math.max(1, rule.schedule_value || 6)))}
              disabled={disabled}
              onChange={(e) => onChangeRule({ schedule_value: Number(e.target.value) })}
              className={selectCls}
            >
              {HOUR_OPTIONS.map((h) => (
                <option key={h} value={String(h)}>
                  +{h} jam
                </option>
              ))}
            </select>
          )}
        </div>
      ) : null}

      {/* Baris 3: Isi Pesan (tanpa label ulang) */}
      <textarea
        ref={textareaRef}
        id={textareaId}
        value={body}
        rows={4}
        maxLength={FOLLOW_UP_TEMPLATE_MAX_LENGTH}
        disabled={disabled}
        placeholder={`Tulis isi pesan ${meta.label}…`}
        onChange={(e) => {
          onChangeBody(e.target.value)
          onCursorChange?.(e.currentTarget.selectionStart ?? e.target.value.length, e.currentTarget.selectionEnd ?? e.target.value.length)
        }}
        onSelect={(e) => onCursorChange?.(e.currentTarget.selectionStart ?? 0, e.currentTarget.selectionEnd ?? 0)}
        onKeyUp={(e) => onCursorChange?.(e.currentTarget.selectionStart ?? 0, e.currentTarget.selectionEnd ?? 0)}
        onClick={(e) => onCursorChange?.(e.currentTarget.selectionStart ?? 0, e.currentTarget.selectionEnd ?? 0)}
        onFocus={(e) => onCursorChange?.(e.currentTarget.selectionStart ?? 0, e.currentTarget.selectionEnd ?? 0)}
        className="w-full rounded-sm border border-line bg-card px-2.5 py-2 text-[13px] leading-relaxed text-ink outline-none placeholder:text-ink-muted focus:border-primary disabled:cursor-not-allowed disabled:bg-soft"
      />
    </div>
  )
}
