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
  const [scopeType, setScopeType] = useState<'advertiser' | 'product' | 'global'>('advertiser')
  const [advertiserCode, setAdvertiserCode] = useState('')
  const [productCode, setProductCode] = useState('')
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [saving, setSaving] = useState(false)

  // Aksi per device
  const [busyId, setBusyId] = useState<string | null>(null)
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

  async function handleSave() {
    if (saving) return
    if (!label.trim()) return toast.show('Nama label device wajib diisi.', 'danger')
    if (scopeType === 'advertiser' && !advertiserCode) return toast.show('Pilih pengiklan terlebih dahulu.', 'danger')
    if (scopeType === 'product' && !productCode) return toast.show('Pilih produk terlebih dahulu.', 'danger')

    setSaving(true)
    try {
      await saveFollowUpDevice({
        scope_type: scopeType,
        advertiser_code: scopeType === 'advertiser' ? advertiserCode : undefined,
        product_code: scopeType === 'product' ? productCode : undefined,
        label: label.trim(),
        fonnte_token: token.trim() || undefined,
        is_active: true,
      })
      toast.show('Koneksi Device Token Fonnte disimpan (terenkripsi). Klik "Cek Status" untuk verifikasi.', 'success')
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
    if (busyId) return
    setBusyId(device.id)
    try {
      const res = await verifyFollowUpDevice(device.id)
      if (!res.check.reachable) {
        toast.show(`Fonnte tidak dapat dijangkau (${res.check.detail ?? res.check.error ?? 'NETWORK'}).`, 'danger')
      } else if (res.check.error) {
        toast.show(`Token ditolak Fonnte: ${res.check.error}`, 'danger')
      } else {
        const connected = res.device.device_status === 'connect'
        toast.show(
          connected
            ? `Terhubung ke ${res.device.device_number ?? res.device.label} (${res.device.device_package ?? 'aktif'}).`
            : `Token valid, tetapi perangkat berstatus "${res.device.device_status ?? 'disconnect'}". Scan QR ulang di fonnte.com.`,
          connected ? 'success' : 'danger',
        )
      }
      setData((prev) =>
        prev ? { ...prev, devices: prev.devices.map((d) => (d.id === device.id ? res.device : d)) } : prev,
      )
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal mengecek status device Fonnte.', 'danger')
    } finally {
      setBusyId(null)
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
    setScopeType(device.scope_type)
    if (device.advertiser_code) setAdvertiserCode(device.advertiser_code)
    if (device.product_code) setProductCode(device.product_code)
    setLabel(device.label)
    setToken('')
    toast.show(`Memuat "${device.label}" ke form. Kosongkan token jika hanya mengubah nama label.`, 'success')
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

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <CardHeader
          title="Hubungkan Device Token Fonnte"
          description="Scan QR WhatsApp tetap dilakukan di dashboard fonnte.com. Salin Device Token perangkat lalu tempel di bawah (disimpan terenkripsi di server)."
        />

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <Select
            id="fu-dev-scope"
            label="Cakupan Device"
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

          <TextInput
            id="fu-dev-label"
            label="Nama Label Device"
            value={label}
            placeholder="mis. WA CS Zul"
            maxLength={100}
            disabled={saving}
            onChange={setLabel}
          />

          <TextInput
            id="fu-dev-token"
            label="Device Token Fonnte"
            value={token}
            placeholder="Tempel token dari fonnte.com"
            disabled={saving}
            onChange={setToken}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-ink-soft">
            Urutan prioritas otomatis saat kirim FU: <strong>Device Pengiklan</strong> → <strong>Device Produk</strong> →{' '}
            <strong>Fallback Global</strong>.
          </p>
          <Button variant="primary" size="sm" loading={saving} onClick={() => void handleSave()}>
            Simpan Koneksi Fonnte
          </Button>
        </div>
      </Card>

      <Card className="flex flex-col gap-3">
        <CardHeader title={`Daftar Device Terhubung (${data.devices.length})`} />

        {data.devices.length === 0 ? (
          <EmptyState
            title="Belum ada Device Fonnte terhubung"
            description="Tempel Device Token dari fonnte.com di formulir atas untuk mengaktifkan pengiriman Follow-Up 1-klik langsung dari Apps."
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            {data.devices.map((dev) => {
              const connected = dev.device_status === 'connect'
              const scopeLabel =
                dev.scope_type === 'advertiser'
                  ? `Pengiklan ${dev.advertiser_code ?? ''}${dev.advertiser_name ? ` — ${dev.advertiser_name}` : ''}`
                  : dev.scope_type === 'product'
                    ? `Produk ${dev.product_code ?? ''}${dev.product_name ? ` — ${dev.product_name}` : ''}`
                    : 'Fallback Global'

              return (
                <div
                  key={dev.id}
                  className="flex flex-col gap-2.5 rounded-lg border border-line bg-soft/30 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[14px] font-bold text-ink">{dev.label}</span>
                      <Badge tone="primary">{scopeLabel}</Badge>
                      <Badge tone={connected ? 'success' : dev.device_status ? 'danger' : 'warning'}>
                        {connected ? 'Connected' : dev.device_status ? `Disconnected (${dev.device_status})` : 'Belum Dicek'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[12px] text-ink-soft">
                      Nomor WA: <strong className="font-mono text-ink">{dev.device_number ?? '—'}</strong>
                      {dev.device_package ? ` • Paket: ${dev.device_package}` : ''}
                      {dev.device_quota ? ` • Kuota: ${dev.device_quota}` : ''}
                      {dev.device_expired ? ` • Exp: ${dev.device_expired}` : ''}
                    </p>
                    {dev.last_checked_at ? (
                      <p className="text-[11px] text-ink-muted">Dicek terakhir {formatDateTime(dev.last_checked_at)}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busyId === dev.id}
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
