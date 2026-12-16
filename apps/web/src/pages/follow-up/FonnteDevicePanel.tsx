import { useEffect, useState } from 'react'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  deleteFollowUpDevice,
  fetchFollowUpDevices,
  saveFollowUpDevice,
  testSendFollowUpDevice,
  verifyFollowUpDevice,
  type WaFuDeviceItem,
  type WaFuDevicesResponse,
} from '../../lib/follow-up'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card, CardHeader } from '../../ui/Card'
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/Feedback'
import { FieldLabel, Select, TextInput } from '../../ui/Field'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'

export function FonnteDevicePanel() {
  const toast = useToast()
  const [data, setData] = useState<WaFuDevicesResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Form koneksi device
  const [editingDevice, setEditingDevice] = useState<WaFuDeviceItem | null>(null)
  const [scopeType, setScopeType] = useState<'advertiser' | 'product' | 'global'>('advertiser')
  const [advertiserCode, setAdvertiserCode] = useState('')
  const [productCode, setProductCode] = useState('')
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [saving, setSaving] = useState(false)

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
        if (cancelled) return
        setData(res)
        if (res.locked_advertiser_code) {
          setScopeType('advertiser')
          setAdvertiserCode(res.locked_advertiser_code)
        } else {
          setAdvertiserCode((prev) => prev || res.advertisers[0]?.code || '')
          setProductCode((prev) => prev || res.products[0]?.code || '')
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar device Fonnte.')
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
    const idText = device.device_number ? `${device.label} (${device.device_number})` : device.label
    if (!check) {
      return { message: `Nama nomor "${idText}" diperbarui.`, tone: 'success' }
    }
    if (!check.reachable) {
      return {
        message: `Nomor "${idText}" tersimpan, tetapi Fonnte tak terjangkau (${check.detail ?? check.error ?? 'NETWORK'}).`,
        tone: 'danger',
      }
    }
    if (check.error === 'TOKEN_UNREADABLE') {
      return {
        message: `Token "${idText}" tidak dapat dibaca (kunci enkripsi server berbeda). Simpan ulang Device Token.`,
        tone: 'danger',
      }
    }
    if (check.error) {
      return {
        message: `Nomor "${idText}" ditolak Fonnte: ${check.error}. Pastikan memakai Device Token (bukan Account Token).`,
        tone: 'danger',
      }
    }
    if (device.device_status === 'connect') {
      return {
        message: `Terhubung: ${idText}${device.device_package ? ` · Paket ${device.device_package}` : ''}.`,
        tone: 'success',
      }
    }
    return {
      message: `TERPUTUS: ${idText} berstatus "${device.device_status ?? 'disconnect'}". Scan ulang QR di HP terkait lewat fonnte.com.`,
      tone: 'danger',
    }
  }

  async function handleSave() {
    if (saving) return
    if (!label.trim()) return toast.show('Nama nomor WA (punya siapa) wajib diisi.', 'danger')
    if (scopeType === 'advertiser' && !advertiserCode) return toast.show('Pilih pengiklan terlebih dahulu.', 'danger')
    if (scopeType === 'product' && !productCode) return toast.show('Pilih produk terlebih dahulu.', 'danger')
    if (editingDevice === null && !token.trim()) {
      return toast.show('Device Token Fonnte wajib diisi saat menambah nomor baru.', 'danger')
    }

    setSaving(true)
    try {
      const res = await saveFollowUpDevice({
        scope_type: scopeType,
        advertiser_code: scopeType === 'advertiser' ? advertiserCode : undefined,
        product_code: scopeType === 'product' ? productCode : undefined,
        label: label.trim(),
        fonnte_token: token.trim() || undefined,
        is_active: true,
      })
      const feedback = describeCheckToast(res.device, res.check)
      toast.show(feedback.message, feedback.tone)
      setEditingDevice(null)
      setToken('')
      setLabel('')
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menyimpan koneksi Fonnte.', 'danger')
    } finally {
      setSaving(false)
    }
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
        toast.show(`Pesan tes terkirim ke ${res.phone}.`, 'success')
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
      toast.show(`Device "${deletingDevice.label}" dihapus.`, 'success')
      setDeletingDevice(null)
      setReloadTick((t) => t + 1)
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menghapus device.', 'danger')
    } finally {
      setBusyId(null)
    }
  }

  function loadToEdit(device: WaFuDeviceItem) {
    setEditingDevice(device)
    setScopeType(device.scope_type)
    if (device.advertiser_code) setAdvertiserCode(device.advertiser_code)
    if (device.product_code) setProductCode(device.product_code)
    setLabel(device.label)
    setToken('')
    toast.show(`Mengubah "${device.label}". Kosongkan token jika hanya mengubah nama nomor.`, 'success')
  }

  function cancelEdit() {
    setEditingDevice(null)
    setLabel('')
    setToken('')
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
        message={error ?? 'Gagal memuat koneksi Fonnte.'}
        action={
          <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
            Coba lagi
          </Button>
        }
      />
    )
  }

  const isLockedAdv = Boolean(data.locked_advertiser_code)
  const scopeOptions = isLockedAdv
    ? [{ value: 'advertiser', label: `Khusus Pengiklan (${data.locked_advertiser_code})` }]
    : [
        { value: 'advertiser', label: 'Per Pengiklan (Prioritas 1)' },
        { value: 'product', label: 'Default Produk (Prioritas 2)' },
        ...(data.can_manage_all ? [{ value: 'global', label: 'Fallback Global (Prioritas 3)' }] : []),
      ]

  const problematicDevices = data.devices.filter(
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
                  ? 'Kunci enkripsi server berbeda (simpan ulang token)'
                  : d.last_error
                    ? d.last_error
                    : `Terputus (${d.device_status ?? 'disconnect'}) — scan ulang QR di HP tersebut`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Card className="flex flex-col gap-4">
        <CardHeader
          title={editingDevice ? `Edit Nomor WA — ${editingDevice.label}` : 'Tambah Nomor WA (Fonnte)'}
          description="Setiap nomor WA wajib diberi nama pemilik/HP agar langsung ketahuan jika putus. Gunakan Device Token per nomor di fonnte.com (bukan Account Token)."
          action={
            editingDevice ? (
              <Button variant="ghost" size="sm" onClick={cancelEdit}>
                Batal Edit
              </Button>
            ) : undefined
          }
        />

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <TextInput
            id="fu-dev-label"
            label="Nama Nomor WA (Punya Siapa)"
            value={label}
            placeholder="mis. WA CS Dina — HP Kantor 1"
            maxLength={100}
            disabled={saving}
            onChange={setLabel}
          />

          <TextInput
            id="fu-dev-token"
            label={editingDevice ? 'Ganti Device Token (opsional)' : 'Device Token Fonnte'}
            type="password"
            autoComplete="new-password"
            value={token}
            placeholder={editingDevice ? 'Kosongkan jika hanya ubah nama nomor' : 'Tempel Device Token dari fonnte.com'}
            disabled={saving}
            onChange={setToken}
          />

          <Select
            id="fu-dev-scope"
            label="Dipakai Untuk (Cakupan)"
            value={scopeType}
            disabled={saving || isLockedAdv}
            options={scopeOptions}
            onChange={(val) => setScopeType(val as 'advertiser' | 'product' | 'global')}
          />

          {scopeType === 'advertiser' ? (
            isLockedAdv ? (
              <div>
                <FieldLabel htmlFor="fu-dev-adv-locked">Pengiklan</FieldLabel>
                <div
                  id="fu-dev-adv-locked"
                  className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
                >
                  {data.locked_advertiser_code}
                </div>
              </div>
            ) : (
              <Select
                id="fu-dev-adv"
                label="Pengiklan"
                value={advertiserCode}
                placeholder="Pilih pengiklan"
                disabled={saving}
                options={data.advertisers.map((a) => ({ value: a.code, label: `${a.code} — ${a.name}` }))}
                onChange={setAdvertiserCode}
              />
            )
          ) : scopeType === 'product' ? (
            <Select
              id="fu-dev-prod"
              label="Produk"
              value={productCode}
              placeholder="Pilih produk"
              disabled={saving}
              options={data.products.map((p) => ({ value: p.code, label: `${p.code} — ${p.name}` }))}
              onChange={setProductCode}
            />
          ) : (
            <div>
              <FieldLabel htmlFor="fu-dev-global-info">Target</FieldLabel>
              <div
                id="fu-dev-global-info"
                className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[12px] text-ink-soft"
              >
                Fallback semua produk &amp; pengiklan
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-ink-soft">
            Prioritas otomatis kirim FU: <strong>Nomor Pengiklan</strong> → <strong>Nomor Produk</strong> →{' '}
            <strong>Fallback Global</strong>. Status langsung dicek otomatis ke Fonnte saat disimpan.
          </p>
          <Button variant="primary" size="sm" loading={saving} onClick={() => void handleSave()}>
            {editingDevice && token.trim() === '' ? 'Simpan Nama Nomor' : 'Simpan & Cek Koneksi'}
          </Button>
        </div>
      </Card>

      <Card className="flex flex-col gap-3">
        <CardHeader
          title={`Daftar Nomor WA Pengirim (${data.devices.length})`}
          action={
            data.devices.length > 0 ? (
              <Button variant="secondary" size="sm" loading={checkingAll} disabled={busyId !== null} onClick={() => void handleVerifyAll()}>
                Cek Semua
              </Button>
            ) : undefined
          }
        />

        {data.devices.length === 0 ? (
          <EmptyState
            title="Belum ada Nomor WA terhubung di WA Gateway"
            description="Isi Nama Nomor WA (punya siapa) dan tempel Device Token dari fonnte.com di formulir atas untuk mengaktifkan pengiriman Follow-Up."
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            {data.devices.map((dev) => {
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
                  ? { tone: 'danger' as const, label: dev.last_error === 'TOKEN_UNREADABLE' ? 'Kunci Enkripsi Beda' : 'Token Bermasalah' }
                  : dev.device_status
                    ? { tone: 'danger' as const, label: `TERPUTUS (${dev.device_status})` }
                    : { tone: 'warning' as const, label: 'Belum Dicek' }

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
                      <Badge tone="primary">{scopeLabel}</Badge>
                      <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
                    </div>
                    <p className="mt-1 text-[12px] text-ink-soft">
                      Nomor WA: <strong className="font-mono text-ink">{dev.device_number ?? 'Belum terdeteksi'}</strong>
                      {dev.device_name && dev.device_name !== dev.label ? ` • Fonnte: ${dev.device_name}` : ''}
                      {dev.device_package ? ` • Paket: ${dev.device_package}` : ''}
                      {dev.device_quota ? ` • Kuota: ${dev.device_quota}` : ''}
                      {dev.device_expired ? ` • Exp: ${dev.device_expired}` : ''}
                    </p>
                    {hasProblem ? (
                      <p className="mt-1 text-[11px] font-medium text-danger">
                        {dev.last_error === 'TOKEN_UNREADABLE'
                          ? `Token "${dev.label}" tidak dapat dibaca (kunci enkripsi server berbeda). Klik Edit untuk menyimpan ulang Device Token.`
                          : dev.last_error
                            ? `Gagal koneksi pada "${dev.label}": ${dev.last_error}`
                            : `WhatsApp "${dev.label}"${dev.device_number ? ` (${dev.device_number})` : ''} sedang terputus. Scan ulang QR di HP tersebut lewat fonnte.com lalu klik Cek Status.`}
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
                        <Button variant="ghost" size="sm" onClick={() => loadToEdit(dev)}>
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
            Masukkan nomor WhatsApp Anda untuk memastikan Device Token Fonnte ini bisa mengirim pesan dari Apps.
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
        title="Hapus Koneksi Fonnte?"
        onClose={() => setDeletingDevice(null)}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDeletingDevice(null)}>
              Batal
            </Button>
            <Button variant="danger" size="sm" disabled={busyId !== null} onClick={() => void confirmDelete()}>
              {busyId ? 'Menghapus…' : 'Hapus Device'}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-soft">
          Koneksi <strong className="text-ink">{deletingDevice?.label}</strong> akan dihapus dari Apps (perangkat di fonnte.com tidak terhapus).
        </p>
      </Modal>
    </div>
  )
}
