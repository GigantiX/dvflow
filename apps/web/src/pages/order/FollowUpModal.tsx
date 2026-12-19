import { useEffect, useMemo, useState } from 'react'
import {
  FOLLOW_UP_SLOTS,
  formatFollowUpSessionLabel,
  formatFollowUpSlotLabel,
  renderFollowUpTemplate,
  templateUsesSchedulePlaceholders,
  whatsAppSendUrl,
  type FollowUpTemplateValues,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { participantAccessUrl } from '../../lib/access-link'
import { formatDateTime, formatText } from '../../lib/format'
import {
  enqueueSingleFollowUp,
  fetchFollowUpContext,
  formatWaProviderLabel,
  markFollowUpSlot,
  sendFollowUpViaFonnte,
  type FollowUpContext,
} from '../../lib/follow-up'
import { followUpSlotUsedClass } from '../shared/followUpSlotTone'
import type { FollowUpTarget } from '../../lib/useFollowUpActions'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'
import { cn } from '../../ui/cn'

/**
 * Modal Follow Up WhatsApp (6 slot F1–F6).
 *
 * Mendukung 2 jalur:
 *   1. Kirim 1-Klik via Fonnte langsung dari Apps (bila Device Token Fonnte aktif terhubung);
 *   2. Cadangan buka WhatsApp manual (`api.whatsapp.com/send`).
 */
export function FollowUpModal({
  order,
  onClose,
  initialSlot = null,
  onMarked,
}: {
  order: FollowUpTarget | null
  onClose: () => void
  initialSlot?: number | null
  onMarked?: (slot: number) => void
}) {
  const toast = useToast()
  const [data, setData] = useState<FollowUpContext | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [sendingManual, setSendingManual] = useState(false)
  const [sendingFonnte, setSendingFonnte] = useState(false)
  const [queueing, setQueueing] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setData(null)
    setSelected(null)
    setError(null)
    setCopied(false)
    if (order === null) return

    let cancelled = false
    setLoading(true)
    fetchFollowUpContext(order.order_id)
      .then((context) => {
        if (cancelled) return
        setData(context)
        if (initialSlot !== null && context.templates.some((item) => item.slot === initialSlot)) {
          setSelected(initialSlot)
        }
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(failure instanceof ApiError ? failure.message : 'Gagal memuat data follow up.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [order?.order_id, initialSlot])

  const values = useMemo<FollowUpTemplateValues>(() => {
    if (order === null) return {}
    const info = data?.order
    return {
      ...(data?.template_values ?? {}),
      nama: data?.template_values?.nama ?? info?.name ?? order.name ?? '',
      order_id: data?.template_values?.order_id ?? order.order_id,
      produk: data?.template_values?.produk ?? info?.product_name ?? order.product_name ?? '',
      pengiklan: data?.template_values?.pengiklan ?? info?.advertiser_name ?? order.advertiser_name ?? '',
      jenis: data?.template_values?.jenis ?? data?.event_type?.name ?? info?.event_type ?? order.event_type ?? '',
      batch: data?.template_values?.batch ?? info?.batch ?? order.batch ?? '',
      sesi: formatFollowUpSessionLabel(data?.template_values?.sesi ?? info?.session ?? order.session ?? ''),
      kota: data?.template_values?.kota ?? info?.city ?? order.city ?? '',
      tanggal: data?.template_values?.tanggal ?? info?.date_label ?? '',
      jam: data?.template_values?.jam ?? info?.time_label ?? '',
      lokasi: data?.template_values?.lokasi ?? info?.location ?? '',
      jadwal: data?.template_values?.jadwal ?? info?.schedule_summary ?? '',
      nominal: data?.template_values?.nominal ?? info?.nominal ?? '',
      'e-ticket': info?.is_ots === true ? '' : (data?.template_values?.['e-ticket'] || participantAccessUrl(order.order_id)),
    }
  }, [order, data])

  const templates = data?.templates ?? []
  const selectedTemplate = templates.find((item) => item.slot === selected) ?? null
  const preview = selectedTemplate === null ? '' : renderFollowUpTemplate(selectedTemplate.body, values)
  const phone = data?.order.phone_wa ?? null
  const usedSlots = new Set((data?.marks ?? []).map((mark) => mark.slot))
  const fonnteDevice = data?.fonnte_device ?? null
  const missingScheduleWarning =
    selectedTemplate !== null &&
    templateUsesSchedulePlaceholders(selectedTemplate.body) &&
    data?.order.schedule_found === false

  const slotDispatches = useMemo(
    () => (data?.dispatches ?? []).filter((d) => selected !== null && d.slot === selected).slice(0, 3),
    [data?.dispatches, selected],
  )

  async function sendManual(): Promise<void> {
    if (order === null || selected === null || phone === null || preview.trim() === '') return
    setSendingManual(true)
    try {
      // Mulai penandaan (keepalive) sebelum membuka WhatsApp, dan jangan batalkan
      // bila `window.open` mengembalikan `null` karena `noopener,noreferrer` memang
      // selalu mengembalikan `null` di browser modern sesuai spesifikasi HTML.
      const markPromise = markFollowUpSlot(order.order_id, selected)
      window.open(whatsAppSendUrl(phone, preview), '_blank', 'noopener,noreferrer')

      const mark = await markPromise
      setData((current) =>
        current === null
          ? current
          : {
              ...current,
              marks: [
                ...current.marks.filter((item) => item.slot !== mark.slot),
                { slot: mark.slot, used_at: mark.used_at, used_by_name: mark.used_by_name },
              ],
            },
      )
      onMarked?.(mark.slot)
      toast.show('WhatsApp dibuka. Pesan masih bisa diedit sebelum dikirim.', 'success')
    } catch (failure) {
      toast.show(failure instanceof ApiError ? failure.message : 'Gagal menandai follow up.', 'danger')
    } finally {
      setSendingManual(false)
    }
  }

  async function sendFonnte(): Promise<void> {
    if (order === null || selected === null || phone === null || preview.trim() === '') return
    setSendingFonnte(true)
    try {
      const res = await sendFollowUpViaFonnte(order.order_id, { slot: selected, message: preview })
      setData((current) => {
        if (current === null) return current
        const nextMarks =
          res.mark !== null
            ? [
                ...current.marks.filter((item) => item.slot !== res.mark!.slot),
                {
                  slot: res.mark.slot,
                  used_at: res.mark.used_at,
                  used_by_name: res.mark.used_by_name,
                },
              ]
            : current.marks
        return {
          ...current,
          marks: nextMarks,
          dispatches: [res.dispatch, ...(current.dispatches ?? [])],
        }
      })
      const providerName = formatWaProviderLabel(res.device.provider ?? fonnteDevice?.provider)
      if (res.sent && res.mark) {
        onMarked?.(res.mark.slot)
        toast.show(`F${selected} berhasil dikirim via ${providerName} (${res.device.label}).`, 'success')
      } else {
        toast.show(`Gagal kirim via ${providerName}: ${res.error ?? 'error tidak diketahui'}`, 'danger')
      }
    } catch (failure) {
      toast.show(failure instanceof ApiError ? failure.message : 'Gagal mengirim pesan via WA Gateway.', 'danger')
    } finally {
      setSendingFonnte(false)
    }
  }

  async function enqueueFonnte(): Promise<void> {
    if (order === null || selected === null || phone === null || preview.trim() === '') return
    setQueueing(true)
    try {
      const res = await enqueueSingleFollowUp(order.order_id, { slot: selected, message: preview })
      toast.show(
        res.already_queued
          ? `F${selected} untuk order ini sudah berada di antrean produk.`
          : `F${selected} dimasukkan ke antrean produk (dikirim sesuai prioritas & jeda manusiawi).`,
        'success',
      )
    } catch (failure) {
      toast.show(failure instanceof ApiError ? failure.message : 'Gagal memasukkan ke antrean.', 'danger')
    } finally {
      setQueueing(false)
    }
  }

  useEffect(() => {
    setCopied(false)
  }, [selected])

  async function copyPreview(): Promise<void> {
    if (preview.trim() === '') return
    try {
      await navigator.clipboard.writeText(preview)
      setCopied(true)
      toast.show('Pesan follow up disalin.', 'success')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.show('Gagal menyalin pesan.', 'danger')
    }
  }

  const canSend = selected !== null && phone !== null && preview.trim() !== ''

  return (
    <Modal
      open={order !== null}
      title={order === null ? 'Follow Up' : `Follow Up · ${formatText(order.name)}`}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Tutup</Button>
          {fonnteDevice ? (
            <>
              <Button
                variant="secondary"
                loading={sendingManual}
                disabled={!canSend || sendingFonnte || queueing}
                onClick={() => void sendManual()}
              >
                Buka WA Manual
              </Button>
              <Button
                variant="secondary"
                loading={queueing}
                disabled={!canSend || sendingManual || sendingFonnte}
                onClick={() => void enqueueFonnte()}
              >
                Masukkan Antrean
              </Button>
              <Button
                variant="primary"
                loading={sendingFonnte}
                disabled={!canSend || sendingManual || queueing}
                onClick={() => void sendFonnte()}
              >
                Kirim via WA Gateway
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              loading={sendingManual}
              disabled={!canSend}
              onClick={() => void sendManual()}
            >
              Kirim
            </Button>
          )}
        </>
      }
    >
      {loading ? <p className="text-ink-soft">Memuat template…</p> : null}
      {error === null ? null : <p className="text-[13px] text-danger">{error}</p>}

      {data === null ? null : (
        <div className="flex flex-col gap-4">
          <div className="rounded-md border border-line bg-page p-2.5 text-[12px] text-ink-soft">
            <p>
              <span className="font-semibold text-ink">{formatText(data.order.product_name)}</span>
              {' · '}
              {data.event_type === null ? 'Jenis acara tidak dikenali' : data.event_type.name}
              {data.order.batch ? ` · Batch ${data.order.batch}` : ''}
              {values.sesi ? ` · ${values.sesi}` : ''}
              {data.order.city ? ` · ${data.order.city}` : ''}
              {data.order.is_ots ? ' · OTS (tanpa link tiket)' : ''}
            </p>
            {data.order.schedule_summary ? (
              <p className="mt-0.5 text-ink">
                Jadwal: <strong>{data.order.schedule_summary}</strong>
              </p>
            ) : null}
            <p className="mt-0.5">
              Nomor WA: <span className="font-mono text-ink">{phone ?? formatText(data.order.phone)}</span>
              {phone === null ? ' — nomor tidak valid untuk WhatsApp' : ''}
            </p>
            {fonnteDevice ? (
              <p className="mt-1 flex flex-wrap items-center gap-1.5">
                <span>Pengirim WA Gateway:</span>
                <Badge tone={fonnteDevice.device_status === 'connect' ? 'success' : fonnteDevice.device_status ? 'danger' : 'warning'}>
                  {fonnteDevice.provider ? `${formatWaProviderLabel(fonnteDevice.provider)} · ` : ''}
                  {fonnteDevice.label}
                  {fonnteDevice.device_number ? ` (${fonnteDevice.device_number})` : ''}
                  {fonnteDevice.device_status && fonnteDevice.device_status !== 'connect' ? ' — Terputus' : ''}
                </Badge>
              </p>
            ) : null}
          </div>

          {data.event_type === null ? (
            <p className="text-[13px] text-warning">
              Jenis acara order ini tidak dapat ditentukan, jadi template tidak bisa dipilih.
            </p>
          ) : null}

          {data.event_type !== null && templates.length === 0 ? (
            <p className="text-[13px] text-ink-soft">
              Belum ada template untuk produk ini pada jenis acara tersebut.{' '}
              <a className="font-semibold text-primary hover:underline" href="/wa-gateway?tab=fu">
                Atur di WA Gateway
              </a>
              .
            </p>
          ) : null}

          {templates.length === 0 ? null : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {FOLLOW_UP_SLOTS.map((slot) => {
                const template = templates.find((item) => item.slot === slot)
                if (template === undefined) return null
                const used = usedSlots.has(slot)
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setSelected(slot)}
                    title={template.label ? `${formatFollowUpSlotLabel(slot)}: ${template.label}` : used ? 'Sudah pernah dipakai' : 'Belum dipakai'}
                    className={cn(
                      'flex flex-col items-center justify-center rounded-md border px-2 py-2.5 text-[12px] font-semibold transition-colors',
                      used
                        ? followUpSlotUsedClass(slot)
                        : 'border-line bg-card text-ink hover:bg-soft',
                      selected === slot && 'ring-2 ring-primary ring-offset-1',
                    )}
                  >
                    <span>
                      {formatFollowUpSlotLabel(slot)}
                      {used ? <span aria-hidden="true"> ✓</span> : null}
                    </span>
                    {template.label ? (
                      <span className="mt-0.5 max-w-full truncate text-[10px] font-normal opacity-80">
                        {template.label}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}

          {missingScheduleWarning ? (
            <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-[12px] text-warning">
              Jadwal batch/sesi ini belum ditemukan di Kalender Event, sehingga placeholder tanggal/jam/lokasi masih kosong.
              Lengkapi di Kalender Event atau cek preview sebelum mengirim.
            </div>
          ) : null}

          {selectedTemplate === null ? (
            <p className="text-[12px] text-ink-soft">Pilih template untuk melihat preview pesan.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                  Preview {formatFollowUpSlotLabel(selected ?? 1)}
                  {selectedTemplate.label ? ` · ${selectedTemplate.label}` : ''}
                </span>
                <div className="flex items-center gap-2">
                  {selectedTemplate.source === 'advertiser' ? (
                    <Badge tone="primary">Template Pengiklan</Badge>
                  ) : (
                    <Badge tone="neutral">Default Produk</Badge>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={preview.trim() === ''}
                    onClick={() => void copyPreview()}
                  >
                    {copied ? 'Tersalin' : 'Salin Pesan'}
                  </Button>
                </div>
              </div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-page p-3 font-sans text-[13px] text-ink">
                {preview}
              </pre>
            </div>
          )}

          {slotDispatches.length > 0 ? (
            <div className="flex flex-col gap-1 rounded-md border border-line bg-soft/30 px-3 py-2 text-[11px] text-ink-soft">
              <span className="font-semibold text-ink">Riwayat Kirim ({formatFollowUpSlotLabel(selected ?? 1)}):</span>
              {slotDispatches.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-1">
                  <span>
                    {d.status === 'sent' ? 'Terkirim' : `Gagal (${d.error ?? '-'})`}
                    {d.sent_by_name ? ` oleh ${d.sent_by_name}` : ''}
                  </span>
                  <span>{formatDateTime(d.created_at)}</span>
                </div>
              ))}
            </div>
          ) : null}

          {data.template_updated === null ? null : (
            <p className="text-[11px] text-ink-soft">
              Template terakhir diubah {formatDateTime(data.template_updated.at)}
              {data.template_updated.by ? ` oleh ${data.template_updated.by}` : ''}.
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
