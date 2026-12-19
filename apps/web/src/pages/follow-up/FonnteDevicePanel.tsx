import { useEffect, useState } from 'react'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  deleteFollowUpDevice,
  fetchFollowUpDevices,
  formatWaProviderLabel,
  testSendFollowUpDevice,
  verifyFollowUpDevice,
  type WaFuDeviceItem,
  type WaFuDevicesResponse,
} from '../../lib/follow-up'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card, CardHeader } from '../../ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { TextInput } from '../../ui/Field'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'
import { WaDeviceFormModal, type DeviceSaveFeedback } from './WaDeviceFormModal'

export function FonnteDevicePanel({
  scopedProductCode = '',
  isProductLocked = false,
}: {
  scopedProductCode?: string
  isProductLocked?: boolean
}) {
  const toast = useToast()
  const [data, setData] = useState<WaFuDevicesResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Modal tambah / edit device
  const [formOpen, setFormOpen] = useState(false)
  const [editingDevice, setEditingDevice] = useState<WaFuDeviceItem | null>(null)

  // Aksi per device
  const [busyId, setBusyId] = useState<string | null>(null)
  const [checkingAll, setCheckingAll] = useState(false)
  const [testDevice, setTestDevice] = useState<WaFuDeviceItem | null>(null)
  const [testPhone, setTestPhone] = useState('')
  const [testSending, setTestSending] = useState(false)
  const [deletingDevice, setDeletingDevice] = useState<WaFuDeviceItem | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchFollowUpDevices()
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar nomor WA.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadTick])

  function describeCheckToast(
    device: WaFuDeviceItem,
    check: { reachable: boolean; error: string | null; detail: string | null } | null | undefined,
  ): { message: string; tone: 'success' | 'danger' } {
    const providerLabel = formatWaProviderLabel(device.provider)
    const idText = device.device_number ? `${device.label} (${device.device_number})` : device.label
    if (!check) {
      return { message: `Pengaturan "${idText}" diperbarui.`, tone: 'success' }
    }
    if (!check.reachable) {
      return {
        message: `Nomor "${idText}" tersimpan, tetapi ${providerLabel} tak terjangkau (${check.detail ?? check.error ?? 'NETWORK'}).`,
        tone: 'danger',
      }
    }
    if (check.error === 'TOKEN_UNREADABLE') {
      return {
        message: `API Key/Token "${idText}" tidak dapat dibaca (kunci enkripsi server berbeda). Simpan ulang lewat Edit.`,
        tone: 'danger',
      }
    }
    if (check.error) {
      const hint =
        device.provider === 'woowa'
          ? 'Pastikan API Key WooWA valid.'
          : 'Pastikan memakai Device Token (bukan Account Token).'
      return {
        message: `Nomor "${idText}" ditolak ${providerLabel}: ${check.error}. ${hint}`,
        tone: 'danger',
      }
    }
    if (device.device_status === 'connect') {
      return {
        message: `Terhubung (${providerLabel}): ${idText}${device.device_package ? ` · Paket ${device.device_package}` : ''}.`,
        tone: 'success',
      }
    }
    const reconnectTarget = device.provider === 'woowa' ? 'app.woo-wa.com' : 'fonnte.com'
    return {
      message: `TERPUTUS: ${idText} berstatus "${device.device_status ?? 'disconnect'}". Cek/scan ulang QR di ${reconnectTarget}.`,
      tone: 'danger',
    }
  }

  function openAddModal() {
    setEditingDevice(null)
    setFormOpen(true)
  }

  function openEditModal(device: WaFuDeviceItem) {
    setEditingDevice(device)
    setFormOpen(true)
  }

  function handleSaved(result: DeviceSaveFeedback) {
    const feedback = describeCheckToast(result.device, result.check)
    toast.show(feedback.message, feedback.tone)
    setEditingDevice(null)
    setReloadTick((t) => t + 1)
  }

  async function handleVerify(device: WaFuDeviceItem) {
    if (busyId || checkingAll) return
    setBusyId(device.id)
    try {
      const res = await verifyFollowUpDevice(device.id)
      const feedback = describeCheckToast(res.device, res.check)
      toast.show(feedback.message, feedback.tone)
      setData((prev) =>
        prev ? { ...prev, devices: prev.devices.map((d) => (d.id === device.id ? res.device : d)) } : prev,
      )
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengecek status nomor WA.', 'danger')
    } finally {
      setBusyId(null)
    }
  }

  async function handleVerifyAll() {
    if (!data || data.devices.length === 0 || checkingAll || busyId) return
    setCheckingAll(true)
    let disconnected = 0
    const updatedMap = new Map<string, WaFuDeviceItem>()
    try {
      for (const dev of data.devices) {
        try {
          const res = await verifyFollowUpDevice(dev.id)
          updatedMap.set(dev.id, res.device)
          if (res.device.device_status !== 'connect' || res.check.error !== null || !res.check.reachable) {
            disconnected += 1
          }
        } catch {
          disconnected += 1
        }
      }
      setData((prev) =>
        prev
          ? { ...prev, devices: prev.devices.map((d) => updatedMap.get(d.id) ?? d) }
          : prev,
      )
      toast.show(
        disconnected === 0
          ? `Semua ${data.devices.length} nomor WA terhubung.`
          : `${disconnected} dari ${data.devices.length} nomor WA terputus atau bermasalah — lihat daftar di bawah.`,
        disconnected === 0 ? 'success' : 'danger',
      )
    } finally {
      setCheckingAll(false)
    }
  }

  async function handleTestSend() {
    if (!testDevice || testSending) return
    if (!testPhone.trim()) return toast.show('Masukkan nomor WA tujuan tes.', 'danger')
    setTestSending(true)
    try {
      const res = await testSendFollowUpDevice(testDevice.id, { phone: testPhone.trim() })
      if (res.sent) {
        toast.show(`Pesan tes (${formatWaProviderLabel(testDevice.provider)}) terkirim ke ${res.phone}.`, 'success')
        setTestDevice(null)
        setTestPhone('')
      } else {
        toast.show(`Gagal kirim tes: ${res.error ?? 'error tidak diketahui'}`, 'danger')
      }
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengirim pesan tes.', 'danger')
    } finally {
      setTestSending(false)
    }
  }

  async function confirmDelete() {
    if (!deletingDevice || busyId) return
    setBusyId(deletingDevice.id)
    try {
      await deleteFollowUpDevice(deletingDevice.id)
      toast.show(`Nomor WA "${deletingDevice.label}" dihapus.`, 'success')
      setDeletingDevice(null)
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menghapus nomor WA.', 'danger')
    } finally {
      setBusyId(null)
    }
  }

  if (loading) {
    return (
      <Card>
        <SkeletonRows rows={4} />
      </Card>
    )
  }

  if (error || !data) {
    return (
      <ErrorState
        message={error ?? 'Gagal memuat daftar nomor WA.'}
        action={
          <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
            Coba lagi
          </Button>
        }
      />
    )
  }

  const lockToScope = isProductLocked && scopedProductCode.trim() !== ''
  const visibleDevices = lockToScope
    ? data.devices.filter(
        (d) => d.scope_type === 'product' && d.product_code?.toUpperCase() === scopedProductCode.toUpperCase(),
      )
    : data.devices
  const canAddProductDevice = !data.locked_advertiser_code

  const problematicDevices = visibleDevices.filter(
    (d) => (d.device_status !== null && d.device_status !== 'connect') || Boolean(d.last_error),
  )

  return (
    <div className="flex flex-col gap-4">
      {problematicDevices.length > 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger-soft/70 px-3.5 py-2.5 text-[12px] text-danger"
        >
          <p className="font-semibold">
            {problematicDevices.length} Nomor WA Terputus / Bermasalah:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {problematicDevices.map((d) => (
              <li key={d.id}>
                <strong>{d.label}</strong>
                {d.device_number ? <span className="font-mono"> ({d.device_number})</span> : null}
                {' — '}
                {d.last_error === 'TOKEN_UNREADABLE'
                  ? 'Kunci enkripsi server berbeda (simpan ulang key/token)'
                  : d.last_error
                    ? d.last_error
                    : `Terputus (${d.device_status ?? 'disconnect'}) — cek ulang QR di ${d.provider === 'woowa' ? 'app.woo-wa.com' : 'fonnte.com'}`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Card className="flex flex-col gap-3">
        <CardHeader
          title={
            lockToScope
              ? `Nomor WA Pengirim — ${scopedProductCode} (${visibleDevices.length})`
              : `Daftar Nomor WA Pengirim (${visibleDevices.length})`
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              {visibleDevices.length > 0 ? (
                <Button variant="secondary" size="sm" loading={checkingAll} disabled={busyId !== null} onClick={() => void handleVerifyAll()}>
                  Cek Semua
                </Button>
              ) : null}
              {canAddProductDevice ? (
                <Button variant="primary" size="sm" onClick={openAddModal}>
                  + Tambah Nomor WA
                </Button>
              ) : null}
            </div>
          }
        />

        <p className="text-[11px] text-ink-soft">
          Setiap produk memakai nomor WA pengirimnya masing-masing (<strong>Fonnte</strong> atau <strong>WooWA</strong>).
        </p>

        {visibleDevices.length === 0 ? (
          <EmptyState
            title={
              lockToScope
                ? `Belum ada Nomor WA untuk produk ${scopedProductCode}`
                : 'Belum ada Nomor WA terhubung di WA Gateway'
            }
            description={
              canAddProductDevice
                ? 'Klik + Tambah Nomor WA untuk menghubungkan perangkat Fonnte atau WooWA sebagai pengirim Follow-Up & Broadcast produk ini.'
                : 'Hubungi Admin/Manajer produk untuk menambahkan nomor WA pengirim produk ini.'
            }
            action={
              canAddProductDevice ? (
                <Button variant="primary" size="sm" onClick={openAddModal}>
                  + Tambah Nomor WA
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            {visibleDevices.map((dev) => {
              const providerLabel = formatWaProviderLabel(dev.provider)
              const connected = dev.device_status === 'connect' && !dev.last_error
              const hasProblem = Boolean(dev.last_error) || (dev.device_status !== null && dev.device_status !== 'connect')
              const scopeLabel =
                dev.scope_type === 'advertiser'
                  ? `Pengiklan ${dev.advertiser_code ?? ''}${dev.advertiser_name ? ` — ${dev.advertiser_name}` : ''}`
                  : dev.scope_type === 'product'
                    ? `Produk ${dev.product_code ?? ''}${dev.product_name ? ` — ${dev.product_name}` : ''}`
                    : 'Fallback Global'

              const statusBadge = connected
                ? { tone: 'success' as const, label: 'Terhubung' }
                : dev.last_error
                  ? { tone: 'danger' as const, label: dev.last_error === 'TOKEN_UNREADABLE' ? 'Kunci Enkripsi Beda' : 'Koneksi Bermasalah' }
                  : dev.device_status
                    ? { tone: 'danger' as const, label: `TERPUTUS (${dev.device_status})` }
                    : { tone: 'warning' as const, label: 'Belum Dicek' }

              const portalName = dev.provider === 'woowa' ? 'app.woo-wa.com' : 'fonnte.com'

              return (
                <div
                  key={dev.id}
                  className={`flex flex-col gap-2.5 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                    hasProblem ? 'border-danger/40 bg-danger-soft/20' : 'border-line bg-soft/30'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[14px] font-bold text-ink">{dev.label}</span>
                      <Badge tone="neutral">{providerLabel}</Badge>
                      <Badge tone="primary">{scopeLabel}</Badge>
                      <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
                    </div>
                    <p className="mt-1 text-[12px] text-ink-soft">
                      Nomor WA: <strong className="font-mono text-ink">{dev.device_number ?? 'Belum terdeteksi'}</strong>
                      {dev.device_name && dev.device_name !== dev.label ? ` • ${providerLabel}: ${dev.device_name}` : ''}
                      {dev.device_package ? ` • Paket: ${dev.device_package}` : ''}
                      {dev.device_quota ? ` • Kuota: ${dev.device_quota}` : ''}
                      {dev.device_expired ? ` • Exp: ${dev.device_expired}` : ''}
                    </p>
                    {hasProblem ? (
                      <p className="mt-1 text-[11px] font-medium text-danger">
                        {dev.last_error === 'TOKEN_UNREADABLE'
                          ? `API Key/Token "${dev.label}" tidak dapat dibaca (kunci enkripsi server berbeda). Klik Edit untuk menyimpan ulang.`
                          : dev.last_error
                            ? `Gagal koneksi pada "${dev.label}": ${dev.last_error}`
                            : `WhatsApp "${dev.label}"${dev.device_number ? ` (${dev.device_number})` : ''} sedang terputus. Cek ulang QR di ${portalName} lalu klik Cek Status.`}
                      </p>
                    ) : null}
                    {dev.last_checked_at ? (
                      <p className="mt-0.5 text-[11px] text-ink-muted">Dicek terakhir {formatDateTime(dev.last_checked_at)}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busyId === dev.id || checkingAll}
                      onClick={() => void handleVerify(dev)}
                    >
                      {busyId === dev.id ? 'Mengecek…' : 'Cek Status'}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setTestDevice(dev)}>
                      Tes Kirim
                    </Button>
                    {dev.can_edit ? (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => openEditModal(dev)}>
                          Edit
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setDeletingDevice(dev)}>
                          Hapus
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <WaDeviceFormModal
        open={formOpen}
        editingDevice={editingDevice}
        data={data}
        scopedProductCode={scopedProductCode}
        isProductLocked={isProductLocked}
        onClose={() => {
          setFormOpen(false)
          setEditingDevice(null)
        }}
        onSaved={handleSaved}
      />

      {/* Modal Tes Kirim */}
      <Modal
        open={testDevice !== null}
        title={`Tes Kirim — ${testDevice?.label ?? ''}`}
        onClose={() => setTestDevice(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" disabled={testSending} onClick={() => setTestDevice(null)}>
              Batal
            </Button>
            <Button variant="primary" size="sm" loading={testSending} onClick={() => void handleTestSend()}>
              Kirim Pesan Tes
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-ink-soft">
            Masukkan nomor WhatsApp Anda untuk memastikan koneksi {formatWaProviderLabel(testDevice?.provider)} ini bisa mengirim pesan dari Apps.
          </p>
          <TextInput
            id="fu-dev-test-phone"
            label="Nomor WA Tujuan"
            value={testPhone}
            placeholder="mis. 081234567890"
            disabled={testSending}
            onChange={setTestPhone}
          />
        </div>
      </Modal>

      {/* Modal Hapus Device */}
      <Modal
        open={deletingDevice !== null}
        title="Hapus Nomor WA?"
        onClose={() => setDeletingDevice(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDeletingDevice(null)}>
              Batal
            </Button>
            <Button variant="danger" size="sm" disabled={busyId !== null} onClick={() => void confirmDelete()}>
              {busyId ? 'Menghapus…' : 'Hapus Nomor'}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">
          Koneksi <strong className="text-ink">{deletingDevice?.label}</strong> akan dihapus dari Apps (perangkat di{' '}
          {deletingDevice?.provider === 'woowa' ? 'WooWA' : 'Fonnte'} tidak terhapus).
        </p>
      </Modal>
    </div>
  )
}
