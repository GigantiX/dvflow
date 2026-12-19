import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FOLLOW_UP_AUTO_SLOTS,
  FOLLOW_UP_DEFAULT_SEND_TIME,
  FOLLOW_UP_SCHEDULED_SLOTS,
  FOLLOW_UP_SLOTS,
  FOLLOW_UP_TEMPLATE_MAX_LENGTH,
  buildFollowUpSampleValues,
  formatFollowUpBankAccounts,
  formatFollowUpSlotLabel,
  normalizeFollowUpSendTime,
  renderFollowUpTemplate,
  resolveProductBankAccounts,
  type FollowUpSlot,
  type FollowUpTemplateValues,
  type OrderOnlineBankAccount,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  fetchFollowUpQueue,
  fetchFollowUpTemplates,
  saveFollowUpAutoRule,
  saveFollowUpTemplates,
  setFollowUpMasterToggle,
  type FollowUpAutoRuleItem,
  type FollowUpTemplateMatrix,
} from '../../lib/follow-up'
import { supabaseSelect } from '../../lib/supabase-rest'
import { PageHeader } from '../../layout/PageHeader'
import { useProductScope } from '../../layout/ProductScope'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card, CardHeader } from '../../ui/Card'
import { ErrorState } from '../../ui/Feedback'
import { FieldLabel, Select } from '../../ui/Field'
import { useToast } from '../../ui/Toast'
import { BroadcastPanel } from './BroadcastPanel'
import { FonnteDevicePanel } from './FonnteDevicePanel'
import { FollowUpMasterToggleBanner } from './FollowUpMasterToggleBanner'
import { FollowUpPlaceholderPicker } from './FollowUpPlaceholderPicker'
import { FollowUpQueuePanel } from './FollowUpQueuePanel'
import { ProductBankAccountsCard } from './ProductBankAccountsCard'
import { defaultRuleDraftForSlot, FollowUpSlotCard, type FollowUpRuleDraft } from './FollowUpSlotCard'
import { computeInsertAtCursor } from './insertAtCursor'

/**
 * Halaman Template Follow Up (6 slot F1–F6) & Koneksi Fonnte.
 *
 * Mendukung 2 lapis template:
 *   1. Default Produk (Produk × Jenis Acara);
 *   2. Khusus Advertiser (Produk × Jenis Acara × Advertiser) dengan tombol "Salin dari Default Produk".
 */
type ProductRow = { code: string; name: string; active: boolean }

function makeEmptySlotMap(): Record<string, string> {
  return { '1': '', '2': '', '3': '', '4': '', '5': '', '6': '' }
}

function makeDefaultRuleDrafts(): Record<FollowUpSlot, FollowUpRuleDraft> {
  return {
    1: defaultRuleDraftForSlot(1),
    2: defaultRuleDraftForSlot(2),
    3: defaultRuleDraftForSlot(3),
    4: defaultRuleDraftForSlot(4),
    5: defaultRuleDraftForSlot(5),
    6: defaultRuleDraftForSlot(6),
  }
}

function ruleItemToDraft(slot: FollowUpSlot, existing?: FollowUpAutoRuleItem): FollowUpRuleDraft {
  if (!existing) return defaultRuleDraftForSlot(slot)
  if (slot === 1) return { ...defaultRuleDraftForSlot(1), is_active: existing.is_active }
  if (slot === 2) return { ...defaultRuleDraftForSlot(2), is_active: existing.is_active }
  const mode: 'hours' | 'days' =
    existing.schedule_mode === 'days' || (!existing.schedule_mode && existing.delay_minutes > 2880)
      ? 'days'
      : 'hours'
  const val =
    existing.schedule_value && existing.schedule_value > 0
      ? existing.schedule_value
      : mode === 'days'
        ? Math.min(14, Math.max(1, Math.round(existing.delay_minutes / 1440)))
        : Math.min(48, Math.max(1, Math.round((existing.delay_minutes || 60) / 60)))
  return {
    trigger_status: existing.trigger_status,
    schedule_mode: mode,
    schedule_value: val,
    send_time: normalizeFollowUpSendTime(existing.send_time) ?? FOLLOW_UP_DEFAULT_SEND_TIME,
    is_active: existing.is_active,
  }
}

export function FollowUpTemplatePage({ embedded = false }: { embedded?: boolean }) {
  const toast = useToast()
  const productScope = useProductScope()
  const scopedProductCode = productScope !== null && productScope.chosen ? productScope.code : ''
  const isProductLocked = productScope !== null && productScope.chosen && scopedProductCode !== ''

  const [activeTab, setActiveTab] = useState<'templates' | 'fonnte' | 'broadcast' | 'queue'>('templates')
  const [products, setProducts] = useState<ProductRow[] | null>(null)
  const [productCode, setProductCode] = useState(() => scopedProductCode)
  const [advertiserCode, setAdvertiserCode] = useState('')
  const [matrix, setMatrix] = useState<FollowUpTemplateMatrix | null>(null)
  const [eventTypeCode, setEventTypeCode] = useState('')
  const [slots, setSlots] = useState<Record<string, string>>(makeEmptySlotMap)
  const [labels, setLabels] = useState<Record<string, string>>(makeEmptySlotMap)
  const [ruleDrafts, setRuleDrafts] = useState<Record<FollowUpSlot, FollowUpRuleDraft>>(makeDefaultRuleDrafts)
  const [dirtyRules, setDirtyRules] = useState<Set<FollowUpSlot>>(() => new Set())
  const [previewSlot, setPreviewSlot] = useState<number>(1)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [masterEnabled, setMasterEnabled] = useState(false)
  const [togglingMaster, setTogglingMaster] = useState(false)
  const [overrideEnabled, setOverrideEnabled] = useState(false)
  const [togglingOverride, setTogglingOverride] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const textareaRefs = useRef<Partial<Record<FollowUpSlot, HTMLTextAreaElement | null>>>({})
  const cursorBySlotRef = useRef<Partial<Record<FollowUpSlot, { start: number; end: number }>>>({})

  useEffect(() => {
    if (scopedProductCode !== '') setProductCode(scopedProductCode)
  }, [scopedProductCode])

  useEffect(() => {
    let cancelled = false
    supabaseSelect<ProductRow>('products', { order: 'code.asc' }, 'code,name,active')
      .then((rows) => {
        if (cancelled) return
        setProducts(rows)
        setProductCode((current) => {
          if (scopedProductCode !== '') return scopedProductCode
          return current !== '' ? current : rows[0]?.code ?? ''
        })
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(failure instanceof Error ? failure.message : 'Gagal memuat produk.')
      })
    return () => {
      cancelled = true
    }
  }, [scopedProductCode])

  useEffect(() => {
    if (productCode === '') return
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchFollowUpTemplates(productCode, advertiserCode)
      .then((result) => {
        if (cancelled) return
        setMatrix(result)
        if (typeof result.master_enabled === 'boolean') {
          setMasterEnabled(result.master_enabled)
        }
        if (result.locked_advertiser_code && advertiserCode !== result.locked_advertiser_code) {
          setAdvertiserCode(result.locked_advertiser_code)
        }
        const nextEventType =
          result.event_types.find((item) => item.code === eventTypeCode && item.active) ??
          result.event_types.find((item) => item.active) ??
          result.event_types[0]
        setEventTypeCode(nextEventType?.code ?? '')
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(failure instanceof ApiError ? failure.message : 'Gagal memuat template.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [productCode, advertiserCode])

  useEffect(() => {
    if (productCode === '') return
    let cancelled = false
    fetchFollowUpQueue({ product: productCode })
      .then((res) => {
        if (cancelled) return
        if (typeof res?.master_enabled === 'boolean') {
          setMasterEnabled(res.master_enabled)
        }
        const bySlot = new Map<number, FollowUpAutoRuleItem>()
        for (const r of res?.auto_rules ?? []) {
          if (r.product_code.toUpperCase() === productCode.toUpperCase()) {
            bySlot.set(r.slot, r)
          }
        }
        const next = makeDefaultRuleDrafts()
        for (const slot of FOLLOW_UP_SLOTS) {
          next[slot] = ruleItemToDraft(slot, bySlot.get(slot))
        }
        setRuleDrafts(next)
        setDirtyRules(new Set())
      })
      .catch(() => {
        if (!cancelled) {
          setRuleDrafts(makeDefaultRuleDrafts())
          setDirtyRules(new Set())
        }
      })
    return () => {
      cancelled = true
    }
  }, [productCode])

  const selectedEventType = matrix?.event_types.find((item) => item.code === eventTypeCode) ?? null
  const lockedAdvCode = matrix?.locked_advertiser_code ?? null
  const activeAdvCode = lockedAdvCode ?? advertiserCode
  const isAdvScope = activeAdvCode !== ''
  const hasSavedCustomSlots = Boolean(
    isAdvScope &&
      matrix &&
      selectedEventType &&
      matrix.templates.some((row) => row.event_type_id === selectedEventType.id && row.body.trim() !== ''),
  )
  const isTemplateReadOnly = isAdvScope && !overrideEnabled

  useEffect(() => {
    if (matrix === null || selectedEventType === null) return
    const advCustom =
      isAdvScope &&
      matrix.templates.some((row) => row.event_type_id === selectedEventType.id && row.body.trim() !== '')
    setOverrideEnabled(advCustom)

    const sourceRows = !isAdvScope || advCustom ? matrix.templates : (matrix.default_templates ?? [])
    const nextSlots = makeEmptySlotMap()
    const nextLabels = makeEmptySlotMap()
    for (const row of sourceRows) {
      if (row.event_type_id === selectedEventType.id) {
        nextSlots[String(row.slot)] = row.body
        nextLabels[String(row.slot)] = row.label ?? ''
      }
    }
    setSlots(nextSlots)
    setLabels(nextLabels)
    setPreviewSlot(1)
  }, [matrix, selectedEventType?.id, isAdvScope])

  const lastUpdated = useMemo(() => {
    if (matrix === null || selectedEventType === null) return null
    return matrix.templates
      .filter((row) => row.event_type_id === selectedEventType.id)
      .reduce<string | null>(
        (current, row) => (current === null || row.updated_at > current ? row.updated_at : current),
        null,
      )
  }, [matrix, selectedEventType?.id])

  const selectedAdvName = useMemo(() => {
    if (!activeAdvCode) return 'Tim CS'
    return matrix?.advertisers?.find((a) => a.code === activeAdvCode)?.name ?? activeAdvCode
  }, [activeAdvCode, matrix?.advertisers])

  const resolvedBankAccountsText = useMemo(() => {
    const resolved = resolveProductBankAccounts(
      matrix?.product.bank_accounts,
      matrix?.product.fallback_bank_accounts,
    )
    return formatFollowUpBankAccounts(resolved)
  }, [matrix?.product.bank_accounts, matrix?.product.fallback_bank_accounts])

  const samplePrefix = matrix?.product.code || 'DV03'
  const sampleValues = useMemo<FollowUpTemplateValues>(
    () =>
      buildFollowUpSampleValues({
        order_id: `${samplePrefix}-283818331`,
        produk: matrix?.product.name ?? 'Nama Produk',
        pengiklan: selectedAdvName,
        jenis: selectedEventType?.name ?? 'Jenis Acara',
        'e-ticket': `${window.location.origin}/access/${samplePrefix}-283818331`,
        ...(resolvedBankAccountsText ? { bank_accounts: resolvedBankAccountsText } : {}),
      }),
    [samplePrefix, matrix?.product.name, selectedAdvName, selectedEventType?.name, resolvedBankAccountsText],
  )

  const productOptions = useMemo(() => {
    const mapped = (products ?? []).map((row) => ({ value: row.code, label: `${row.code} — ${row.name}` }))
    if (scopedProductCode === '' || mapped.some((opt) => opt.value === scopedProductCode)) {
      return mapped
    }
    const fromScope = productScope?.options.find((opt) => opt.value === scopedProductCode)
    const label =
      fromScope?.name
        ? `${fromScope.value} — ${fromScope.name}`
        : fromScope?.label ??
          (productScope?.selectedLabel && productScope.selectedLabel !== scopedProductCode
            ? `${scopedProductCode} — ${productScope.selectedLabel}`
            : scopedProductCode)
    return [{ value: scopedProductCode, label }, ...mapped]
  }, [products, scopedProductCode, productScope?.options, productScope?.selectedLabel])

  const advertiserOptions = useMemo(
    () => (matrix?.advertisers ?? []).map((a) => ({ value: a.code, label: `${a.code} — ${a.name}` })),
    [matrix?.advertisers],
  )

  const hasDefaultForEvent = useMemo(() => {
    if (!matrix?.default_templates || !selectedEventType) return false
    return matrix.default_templates.some((row) => row.event_type_id === selectedEventType.id)
  }, [matrix?.default_templates, selectedEventType])

  function copyFromDefaultProduct() {
    if (!matrix?.default_templates || !selectedEventType) return
    const nextSlots = { ...slots }
    const nextLabels = { ...labels }
    let copied = 0
    for (const row of matrix.default_templates) {
      if (row.event_type_id === selectedEventType.id) {
        nextSlots[String(row.slot)] = row.body
        nextLabels[String(row.slot)] = row.label ?? ''
        copied += 1
      }
    }
    setSlots(nextSlots)
    setLabels(nextLabels)
    toast.show(`${copied} slot disalin dari Default Produk. Silakan sesuaikan lalu klik Simpan Template.`, 'success')
  }

  function insertPlaceholder(name: string) {
    const slot = previewSlot as FollowUpSlot
    const key = String(slot)
    const el = textareaRefs.current[slot] ?? null
    const liveSel =
      el && typeof document !== 'undefined' && document.activeElement === el
        ? { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 }
        : (cursorBySlotRef.current[slot] ?? null)

    let targetCaret: number | null = null
    setSlots((current) => {
      const existing = current[key] ?? ''
      const { nextValue, nextCaret } = computeInsertAtCursor(
        existing,
        `{{${name}}}`,
        liveSel,
        FOLLOW_UP_TEMPLATE_MAX_LENGTH,
      )
      targetCaret = nextCaret
      return { ...current, [key]: nextValue }
    })

    if (targetCaret !== null) {
      const caret = targetCaret
      cursorBySlotRef.current[slot] = { start: caret, end: caret }
      if (el && typeof window !== 'undefined') {
        const schedule =
          typeof window.requestAnimationFrame === 'function'
            ? window.requestAnimationFrame
            : (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 0)
        schedule(() => {
          el.focus()
          el.setSelectionRange(caret, caret)
        })
      }
    }
  }

  function updateRuleDraft(slot: FollowUpSlot, patch: Partial<FollowUpRuleDraft>) {
    setRuleDrafts((prev) => ({ ...prev, [slot]: { ...prev[slot], ...patch } }))
    setDirtyRules((prev) => {
      const next = new Set(prev)
      next.add(slot)
      return next
    })
  }

  async function handleToggleMaster(nextEnabled: boolean): Promise<void> {
    if (togglingMaster) return
    setTogglingMaster(true)
    try {
      const res = await setFollowUpMasterToggle(nextEnabled)
      setMasterEnabled(res.master_enabled)
      toast.show(
        res.master_enabled
          ? 'Pengiriman Auto-FU WhatsApp diaktifkan (ON).'
          : 'Pengiriman Auto-FU WhatsApp dimatikan (OFF).',
        'success',
      )
    } catch (failure) {
      toast.show(failure instanceof ApiError ? failure.message : 'Gagal mengubah status Auto-FU.', 'danger')
    } finally {
      setTogglingMaster(false)
    }
  }

  async function handleToggleOverride(): Promise<void> {
    if (!isAdvScope || togglingOverride || saving || selectedEventType === null) return
    if (!overrideEnabled) {
      setOverrideEnabled(true)
      const allEmpty = FOLLOW_UP_SLOTS.every((s) => (slots[String(s)] ?? '').trim() === '')
      if (allEmpty && matrix?.default_templates) {
        const nextSlots = makeEmptySlotMap()
        const nextLabels = makeEmptySlotMap()
        for (const row of matrix.default_templates) {
          if (row.event_type_id === selectedEventType.id) {
            nextSlots[String(row.slot)] = row.body
            nextLabels[String(row.slot)] = row.label ?? ''
          }
        }
        setSlots(nextSlots)
        setLabels(nextLabels)
      }
      toast.show(`Override aktif: edit teks di bawah lalu klik Simpan Template untuk pengiklan ${activeAdvCode}.`, 'success')
      return
    }

    // Matikan override: jika sudah pernah tersimpan di DB, hapus custom slots agar kembali ke Default Produk.
    if (hasSavedCustomSlots) {
      setTogglingOverride(true)
      try {
        await saveFollowUpTemplates({
          productCode,
          eventTypeCode,
          advertiserCode: activeAdvCode,
          slots: makeEmptySlotMap(),
          labels: {},
        })
        const refreshed = await fetchFollowUpTemplates(productCode, advertiserCode || undefined)
        setMatrix(refreshed)
        toast.show(`Override dimatikan — pengiklan ${activeAdvCode} kembali memakai Teks Follow Up Default Produk.`, 'success')
      } catch (failure) {
        toast.show(failure instanceof ApiError ? failure.message : 'Gagal menonaktifkan override.', 'danger')
      } finally {
        setTogglingOverride(false)
      }
      return
    }

    setOverrideEnabled(false)
    const nextSlots = makeEmptySlotMap()
    const nextLabels = makeEmptySlotMap()
    for (const row of matrix?.default_templates ?? []) {
      if (row.event_type_id === selectedEventType.id) {
        nextSlots[String(row.slot)] = row.body
        nextLabels[String(row.slot)] = row.label ?? ''
      }
    }
    setSlots(nextSlots)
    setLabels(nextLabels)
  }

  async function save(): Promise<void> {
    if (productCode === '' || eventTypeCode === '') return
    setSaving(true)
    try {
      await saveFollowUpTemplates({
        productCode,
        eventTypeCode,
        advertiserCode: activeAdvCode || null,
        slots,
        labels,
      })

      const slotsToSave = [...dirtyRules]
      if (slotsToSave.length > 0) {
        await Promise.all(
          slotsToSave.map((slot) => {
            const draft = ruleDrafts[slot]
            return saveFollowUpAutoRule({
              product_code: productCode,
              slot,
              trigger_status: draft.trigger_status,
              schedule_mode: draft.schedule_mode,
              schedule_value: draft.schedule_value,
              send_time: draft.schedule_mode === 'days' ? draft.send_time : null,
              is_active: draft.is_active,
            })
          }),
        )
        setDirtyRules(new Set())
      }

      const refreshed = await fetchFollowUpTemplates(productCode, activeAdvCode)
      setMatrix(refreshed)
      toast.show(
        slotsToSave.length > 0 ? 'Template & jadwal pengiriman disimpan.' : 'Template Follow Up disimpan.',
        'success',
      )
    } catch (failure) {
      toast.show(failure instanceof ApiError ? failure.message : 'Gagal menyimpan template.', 'danger')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {embedded ? null : <PageHeader title="WA Gateway" />}

      {/* Sub-tab: Template F1-F6, Nomor WA (Fonnte), Broadcast Manual, & Antrean Auto-FU */}
      <div className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('templates')}
          className={`rounded-full px-4 py-1.5 text-[12px] font-semibold transition-colors ${
            activeTab === 'templates'
              ? 'bg-primary text-white'
              : 'border border-line bg-card text-ink-soft hover:text-ink'
          }`}
        >
          Template &amp; Jadwal
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('fonnte')}
          className={`rounded-full px-4 py-1.5 text-[12px] font-semibold transition-colors ${
            activeTab === 'fonnte'
              ? 'bg-primary text-white'
              : 'border border-line bg-card text-ink-soft hover:text-ink'
          }`}
        >
          Nomor WA
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('broadcast')}
          className={`rounded-full px-4 py-1.5 text-[12px] font-semibold transition-colors ${
            activeTab === 'broadcast'
              ? 'bg-primary text-white'
              : 'border border-line bg-card text-ink-soft hover:text-ink'
          }`}
        >
          Broadcast Manual
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`rounded-full px-4 py-1.5 text-[12px] font-semibold transition-colors ${
            activeTab === 'queue'
              ? 'bg-primary text-white'
              : 'border border-line bg-card text-ink-soft hover:text-ink'
          }`}
        >
          Antrean
        </button>
      </div>

      {activeTab === 'fonnte' ? (
        <FonnteDevicePanel
          scopedProductCode={isProductLocked ? scopedProductCode : ''}
          isProductLocked={isProductLocked}
        />
      ) : activeTab === 'broadcast' ? (
        <BroadcastPanel
          productCode={productCode}
          isProductLocked={isProductLocked}
          productOptions={productOptions}
          onChangeProduct={setProductCode}
          onOpenQueue={() => setActiveTab('queue')}
        />
      ) : activeTab === 'queue' ? (
        <FollowUpQueuePanel
          scopedProductCode={isProductLocked ? scopedProductCode : ''}
          isProductLocked={isProductLocked}
          canToggleMaster={!lockedAdvCode}
        />
      ) : (
        <>
          <FollowUpMasterToggleBanner
            enabled={masterEnabled}
            busy={togglingMaster}
            disabled={Boolean(lockedAdvCode)}
            onToggle={(next) => void handleToggleMaster(next)}
          />

          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            <Select
              id="follow-up-produk"
              label="Produk"
              value={productCode}
              placeholder="Pilih produk"
              disabled={isProductLocked}
              className={isProductLocked ? 'disabled:cursor-not-allowed disabled:!text-ink' : undefined}
              options={productOptions}
              onChange={(value) => {
                if (!isProductLocked) setProductCode(value)
              }}
            />

            <Select
              id="follow-up-jenis"
              label="Jenis Acara"
              value={eventTypeCode}
              placeholder="Pilih jenis acara"
              options={(matrix?.event_types ?? []).map((row) => ({
                value: row.code,
                label: `${row.name}${row.active ? '' : ' (nonaktif)'}`,
              }))}
              onChange={setEventTypeCode}
            />

            {lockedAdvCode ? (
              <div>
                <FieldLabel htmlFor="follow-up-adv-locked">Pemilik Template</FieldLabel>
                <div
                  id="follow-up-adv-locked"
                  className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
                >
                  Khusus Pengiklan: {lockedAdvCode} — {selectedAdvName}
                </div>
              </div>
            ) : (
              <Select
                id="follow-up-advertiser"
                label="Pemilik Template"
                value={advertiserCode}
                placeholder="Default Produk (Semua Pengiklan)"
                options={advertiserOptions}
                onChange={setAdvertiserCode}
              />
            )}
          </div>

          {error === null ? null : <ErrorState message={error} />}
          {loading ? <p className="text-[13px] text-ink-soft">Memuat template…</p> : null}

          {matrix === null || loading ? null : (
            <ProductBankAccountsCard
              productCode={matrix.product.code}
              productName={matrix.product.name}
              accounts={matrix.product.bank_accounts ?? []}
              fallbackAccounts={matrix.product.fallback_bank_accounts ?? []}
              readOnly={Boolean(lockedAdvCode)}
              onSaved={(saved: OrderOnlineBankAccount[]) => {
                setMatrix((current) =>
                  current
                    ? { ...current, product: { ...current.product, bank_accounts: saved } }
                    : current,
                )
              }}
            />
          )}

          {matrix === null || loading ? null : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
              <Card>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-bold text-ink">
                      Template · {selectedEventType?.name ?? '-'}
                    </h2>
                    {activeAdvCode ? (
                      overrideEnabled ? (
                        <Badge tone="primary">Override Pengiklan {activeAdvCode}</Badge>
                      ) : (
                        <Badge tone="neutral">Pakai Default Produk</Badge>
                      )
                    ) : (
                      <Badge tone="neutral">Default Produk</Badge>
                    )}
                  </div>
                  {activeAdvCode && overrideEnabled && hasDefaultForEvent ? (
                    <Button variant="secondary" size="sm" onClick={copyFromDefaultProduct}>
                      Salin dari Default Produk
                    </Button>
                  ) : null}
                </div>

                {activeAdvCode ? (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-soft/40 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-semibold text-ink">
                        Override Teks Follow Up Default
                      </p>
                      <p className="text-[11px] text-ink-soft">
                        {overrideEnabled
                          ? `Aktif: order milik pengiklan ${activeAdvCode} memakai teks custom di bawah ini (menggantikan Default Produk).`
                          : `Nonaktif: order milik pengiklan ${activeAdvCode} otomatis memakai teks Default Produk (hanya lihat).`}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={overrideEnabled}
                      aria-label="Override Teks Follow Up Default"
                      disabled={togglingOverride || saving}
                      onClick={() => void handleToggleOverride()}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                        overrideEnabled
                          ? 'border-primary/40 bg-primary-soft text-primary'
                          : 'border-line bg-card text-ink-soft hover:text-ink'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 rounded-full ${overrideEnabled ? 'bg-primary' : 'bg-ink-muted/50'}`}
                      />
                      {togglingOverride ? 'Menyimpan…' : overrideEnabled ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>
                ) : null}

                <div className="flex flex-col gap-5">
                  {([
                    { title: 'Otomatis', slots: FOLLOW_UP_AUTO_SLOTS },
                    { title: 'Terjadwal', slots: FOLLOW_UP_SCHEDULED_SLOTS },
                  ] as ReadonlyArray<{ title: string; slots: readonly FollowUpSlot[] }>).map((group) => (
                    <div key={group.title} className="flex flex-col gap-3">
                      <h3 className="text-[12px] font-bold uppercase tracking-wide text-ink-soft">
                        {group.title}
                      </h3>
                      {group.slots.map((slot) => (
                        <FollowUpSlotCard
                          key={slot}
                          slot={slot}
                          body={slots[String(slot)] ?? ''}
                          rule={ruleDrafts[slot]}
                          isPreview={previewSlot === slot}
                          disabled={saving || isTemplateReadOnly}
                          textareaRef={(el) => {
                            textareaRefs.current[slot] = el
                          }}
                          onCursorChange={(start, end) => {
                            cursorBySlotRef.current[slot] = { start, end }
                          }}
                          onFocus={() => setPreviewSlot(slot)}
                          onChangeBody={(value) => setSlots((current) => ({ ...current, [String(slot)]: value }))}
                          onChangeRule={(patch) => updateRuleDraft(slot, patch)}
                        />
                      ))}
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!isTemplateReadOnly ? (
                      <Button variant="primary" loading={saving} onClick={() => void save()}>
                        Simpan Template
                      </Button>
                    ) : null}
                    {lastUpdated === null ? null : (
                      <span className="text-[11px] text-ink-soft">Terakhir diubah {formatDateTime(lastUpdated)}</span>
                    )}
                  </div>
                </div>
              </Card>

              <Card className="xl:sticky xl:top-4 xl:self-start">
                <CardHeader
                  title={`Preview ${formatFollowUpSlotLabel(previewSlot)}${labels[String(previewSlot)] ? ` — ${labels[String(previewSlot)]}` : ''}`}
                />
                <pre className="whitespace-pre-wrap break-words rounded-md border border-line bg-page p-3 font-sans text-[13px] text-ink">
                  {renderFollowUpTemplate(slots[String(previewSlot)] ?? '', sampleValues) || `${formatFollowUpSlotLabel(previewSlot)} masih kosong.`}
                </pre>
                <div className="mt-3">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                    Klik Placeholder untuk Sisipkan ke {formatFollowUpSlotLabel(previewSlot)}
                  </p>
                  <FollowUpPlaceholderPicker onPick={insertPlaceholder} disabled={saving || isTemplateReadOnly} />
                  <p className="mt-2.5 text-[11px] leading-relaxed text-ink-soft">
                    <strong>{'{{sesi}}'}</strong> otomatis tampil sebagai <code>Sesi - 1</code>, <code>Sesi - 2</code>, dst.{' '}
                    <strong>{'{{tanggal}}'}</strong>, <strong>{'{{jam}}'}</strong>, <strong>{'{{lokasi}}'}</strong>, dan{' '}
                    <strong>{'{{jadwal}}'}</strong> terisi otomatis dari Kalender Event sesuai batch, sesi, &amp; kota order (termasuk Reschedule).{' '}
                    Pakai <strong>{'{{e-ticket}}'}</strong> untuk link tiket/Zoom siap klik, atau <strong>{'{{order_id_asli}}'}</strong> bila menempel ke URL toko (<code>/access/DV03/{'{{order_id_asli}}'}</code>).
                    Placeholder yang tidak ada pada order otomatis dikosongkan tanpa error.
                  </p>
                </div>
              </Card>
            </div>
          )}
        </>
      )}
    </>
  )
}
