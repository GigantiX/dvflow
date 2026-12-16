import { useEffect, useMemo, useState } from 'react'
import {
  FOLLOW_UP_AUTO_SLOTS,
  FOLLOW_UP_DEFAULT_SEND_TIME,
  FOLLOW_UP_SCHEDULED_SLOTS,
  FOLLOW_UP_SLOT_META,
  formatFollowUpRuleSchedule,
  normalizeFollowUpSendTime,
  type FollowUpScheduleMode,
  type FollowUpSlot,
  type FollowUpTriggerStatus,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { saveFollowUpAutoRule, type FollowUpAutoRuleItem } from '../../lib/follow-up'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card, CardHeader } from '../../ui/Card'
import { Select, TextInput } from '../../ui/Field'
import { useToast } from '../../ui/Toast'

type ScheduledDraft = {
  trigger_status: FollowUpTriggerStatus
  schedule_mode: 'hours' | 'days'
  schedule_value: string
  send_time: string
  is_active: boolean
}

function defaultScheduledDraft(slot: FollowUpSlot, existing?: FollowUpAutoRuleItem): ScheduledDraft {
  if (existing) {
    const mode: 'hours' | 'days' =
      existing.schedule_mode === 'days' || (!existing.schedule_mode && existing.delay_minutes >= 2880)
        ? 'days'
        : 'hours'
    const value =
      existing.schedule_value && existing.schedule_value > 0
        ? existing.schedule_value
        : mode === 'days'
          ? Math.max(2, Math.round(existing.delay_minutes / 1440))
          : Math.max(1, Math.min(47, Math.round((existing.delay_minutes || 60) / 60)))
    return {
      trigger_status: existing.trigger_status,
      schedule_mode: mode,
      schedule_value: String(value),
      send_time: normalizeFollowUpSendTime(existing.send_time) ?? FOLLOW_UP_DEFAULT_SEND_TIME,
      is_active: existing.is_active,
    }
  }
  const defaults: Record<number, ScheduledDraft> = {
    3: { trigger_status: 'Pending', schedule_mode: 'hours', schedule_value: '6', send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false },
    4: { trigger_status: 'Pending', schedule_mode: 'hours', schedule_value: '24', send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false },
    5: { trigger_status: 'Pending', schedule_mode: 'days', schedule_value: '2', send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false },
    6: { trigger_status: 'Paid', schedule_mode: 'days', schedule_value: '3', send_time: FOLLOW_UP_DEFAULT_SEND_TIME, is_active: false },
  }
  return defaults[slot] ?? defaults[3]!
}

export function FollowUpRulesPanel({
  products,
  rules,
  defaultProductCode = '',
  onSaved,
}: {
  products: Array<{ code: string; name: string }>
  rules: FollowUpAutoRuleItem[]
  defaultProductCode?: string
  onSaved: () => void
}) {
  const toast = useToast()
  const [productCode, setProductCode] = useState(() => defaultProductCode || products[0]?.code || '')
  const [busySlot, setBusySlot] = useState<number | null>(null)
  const [drafts, setDrafts] = useState<Record<number, ScheduledDraft>>({})

  useEffect(() => {
    if (defaultProductCode !== '') {
      setProductCode(defaultProductCode)
    } else if (!productCode && products[0]) {
      setProductCode(products[0].code)
    }
  }, [defaultProductCode, products, productCode])

  const rulesBySlot = useMemo(() => {
    const map = new Map<number, FollowUpAutoRuleItem>()
    for (const r of rules) {
      if (r.product_code.toUpperCase() === productCode.toUpperCase()) {
        map.set(r.slot, r)
      }
    }
    return map
  }, [rules, productCode])

  useEffect(() => {
    const next: Record<number, ScheduledDraft> = {}
    for (const slot of FOLLOW_UP_SCHEDULED_SLOTS) {
      next[slot] = defaultScheduledDraft(slot, rulesBySlot.get(slot))
    }
    setDrafts(next)
  }, [productCode, rulesBySlot])

  const productOptions = products.map((p) => ({ value: p.code, label: `${p.code} — ${p.name}` }))

  async function toggleAutoSlot(slot: 1 | 2, nextActive: boolean) {
    if (!productCode || busySlot !== null) return
    const meta = FOLLOW_UP_SLOT_META[slot]
    setBusySlot(slot)
    try {
      await saveFollowUpAutoRule({
        product_code: productCode,
        slot,
        trigger_status: meta.fixedStatus,
        schedule_mode: 'instant',
        schedule_value: 0,
        send_time: null,
        is_active: nextActive,
      })
      toast.show(
        `${meta.label} (${productCode}) ${nextActive ? 'diaktifkan' : 'dimatikan'}.`,
        'success',
      )
      onSaved()
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : `Gagal menyimpan aturan ${meta.label}.`, 'danger')
    } finally {
      setBusySlot(null)
    }
  }

  async function saveScheduledSlot(slot: FollowUpSlot, overrideActive?: boolean) {
    if (!productCode || busySlot !== null) return
    const draft = drafts[slot] ?? defaultScheduledDraft(slot, rulesBySlot.get(slot))
    const nextActive = overrideActive !== undefined ? overrideActive : draft.is_active
    const numericVal = Number(draft.schedule_value)
    const meta = FOLLOW_UP_SLOT_META[slot]

    if (draft.schedule_mode === 'hours' && (!Number.isInteger(numericVal) || numericVal < 1 || numericVal > 47)) {
      toast.show(`${meta.label}: mode Jam harus antara 1 sampai 47 jam (< 48 jam).`, 'danger')
      return
    }
    if (draft.schedule_mode === 'days' && (!Number.isInteger(numericVal) || numericVal < 2 || numericVal > 30)) {
      toast.show(`${meta.label}: mode Hari harus antara 2 sampai 30 hari (H+2 s.d. H+30).`, 'danger')
      return
    }
    const mode: FollowUpScheduleMode = draft.schedule_mode

    setBusySlot(slot)
    try {
      await saveFollowUpAutoRule({
        product_code: productCode,
        slot,
        trigger_status: draft.trigger_status,
        schedule_mode: mode,
        schedule_value: numericVal,
        send_time: mode === 'days' ? draft.send_time || FOLLOW_UP_DEFAULT_SEND_TIME : null,
        is_active: nextActive,
      })
      toast.show(
        `${meta.label} (${productCode}) disimpan — ${nextActive ? 'Aktif' : 'Nonaktif'}.`,
        'success',
      )
      onSaved()
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : `Gagal menyimpan aturan ${meta.label}.`, 'danger')
    } finally {
      setBusySlot(null)
    }
  }

  function updateDraft(slot: FollowUpSlot, patch: Partial<ScheduledDraft>) {
    setDrafts((prev) => {
      const current = prev[slot] ?? defaultScheduledDraft(slot, rulesBySlot.get(slot))
      return { ...prev, [slot]: { ...current, ...patch } }
    })
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <CardHeader title="Pengaturan Aturan Follow-Up (2 Tipe)" />
        <div className="w-60">
          <Select
            id="fu-rules-product"
            label="Produk"
            value={productCode}
            options={productOptions}
            onChange={setProductCode}
          />
        </div>
      </div>

      {/* Tipe 1: Otomatis berdasarkan Status Order */}
      <div className="flex flex-col gap-2">
        <h3 className="text-[12px] font-bold uppercase tracking-wide text-ink-soft">
          Tipe 1 — Otomatis (Trigger Status Order)
        </h3>
        <div className="grid gap-2.5 md:grid-cols-2">
          {FOLLOW_UP_AUTO_SLOTS.map((slot) => {
            const meta = FOLLOW_UP_SLOT_META[slot]
            const existing = rulesBySlot.get(slot)
            const active = existing?.is_active === true
            return (
              <div
                key={slot}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-soft/30 px-3 py-2.5"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] font-bold text-ink">{meta.label}</span>
                    <Badge tone={slot === 2 ? 'success' : 'warning'}>
                      {slot === 2 ? 'Pembayaran Diterima (Paid)' : 'Pendaftar Baru (Pending)'}
                    </Badge>
                    <Badge tone={active ? 'primary' : 'neutral'}>{active ? 'Aktif' : 'Mati'}</Badge>
                  </div>
                  <span className="text-[11px] text-ink-soft">
                    {slot === 2 ? 'Prioritas #1 · Kirim segera' : 'Prioritas #2 · Kirim segera (batal otomatis bila Paid)'}
                  </span>
                </div>
                <Button
                  variant={active ? 'secondary' : 'primary'}
                  size="sm"
                  loading={busySlot === slot}
                  disabled={busySlot !== null && busySlot !== slot}
                  onClick={() => void toggleAutoSlot(slot, !active)}
                >
                  {active ? 'Matikan' : 'Aktifkan'}
                </Button>
              </div>
            )
          })}
        </div>
      </div>

      {/* Tipe 2: Terjadwal (FU-1..FU-4) */}
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[12px] font-bold uppercase tracking-wide text-ink-soft">
            Tipe 2 — Terjadwal (FU-1 s.d. FU-4)
          </h3>
          <span className="text-[11px] text-ink-soft">
            Berlaku untuk pendaftar baru sejak aturan diaktifkan.
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          {FOLLOW_UP_SCHEDULED_SLOTS.map((slot) => {
            const meta = FOLLOW_UP_SLOT_META[slot]
            const existing = rulesBySlot.get(slot)
            const draft = drafts[slot] ?? defaultScheduledDraft(slot, existing)
            const isDays = draft.schedule_mode === 'days'
            const active = existing?.is_active === true

            return (
              <div
                key={slot}
                className="flex flex-col gap-2.5 rounded-lg border border-line bg-soft/20 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13px] font-bold text-ink">{meta.label}</span>
                    <Badge tone={active ? 'success' : 'neutral'}>{active ? 'Aktif' : 'Mati'}</Badge>
                    {existing ? (
                      <span className="text-[11px] text-ink-soft">
                        {existing.trigger_status === 'Paid' ? 'Paid' : 'Pending'} · {formatFollowUpRuleSchedule(existing)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant={active ? 'secondary' : 'primary'}
                      size="sm"
                      loading={busySlot === slot}
                      disabled={busySlot !== null && busySlot !== slot}
                      onClick={() => void saveScheduledSlot(slot, !active)}
                    >
                      {active ? 'Matikan' : 'Aktifkan'}
                    </Button>
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.1fr_0.7fr_0.8fr_auto] lg:items-end">
                  <Select
                    id={`fu-rule-status-${slot}`}
                    label="Target Status"
                    value={draft.trigger_status}
                    disabled={busySlot === slot}
                    options={[
                      { value: 'Pending', label: 'Belum Paid (Pending)' },
                      { value: 'Paid', label: 'Sudah Paid (Upselling)' },
                    ]}
                    onChange={(val) => updateDraft(slot, { trigger_status: val as FollowUpTriggerStatus })}
                  />

                  <Select
                    id={`fu-rule-mode-${slot}`}
                    label="Satuan Waktu"
                    value={draft.schedule_mode}
                    disabled={busySlot === slot}
                    options={[
                      { value: 'hours', label: 'Jam (< 48 jam)' },
                      { value: 'days', label: 'Hari (≥ 2 hari)' },
                    ]}
                    onChange={(val) => {
                      const nextMode = val as 'hours' | 'days'
                      const cur = Number(draft.schedule_value)
                      const nextVal =
                        nextMode === 'days'
                          ? String(Number.isFinite(cur) && cur >= 2 && cur <= 30 ? cur : 2)
                          : String(Number.isFinite(cur) && cur >= 1 && cur <= 47 ? cur : 6)
                      updateDraft(slot, { schedule_mode: nextMode, schedule_value: nextVal })
                    }}
                  />

                  <TextInput
                    id={`fu-rule-val-${slot}`}
                    label={isDays ? 'Hari (2–30)' : 'Jam (1–47)'}
                    value={draft.schedule_value}
                    disabled={busySlot === slot}
                    onChange={(val) => updateDraft(slot, { schedule_value: val })}
                  />

                  {isDays ? (
                    <TextInput
                      id={`fu-rule-time-${slot}`}
                      label="Jam (WIB)"
                      type="time"
                      value={draft.send_time}
                      disabled={busySlot === slot}
                      onChange={(val) => updateDraft(slot, { send_time: val })}
                    />
                  ) : (
                    <div className="flex h-9 items-center rounded-sm border border-line bg-soft/40 px-2.5 text-[11px] text-ink-soft">
                      +{draft.schedule_value || '0'} jam dari order
                    </div>
                  )}

                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busySlot === slot}
                    disabled={busySlot !== null && busySlot !== slot}
                    onClick={() => void saveScheduledSlot(slot, draft.is_active)}
                  >
                    Simpan
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </Card>
  )
}
