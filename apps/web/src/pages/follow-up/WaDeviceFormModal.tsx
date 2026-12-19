import { useEffect, useState } from 'react'
import { ApiError } from '../../lib/api'
import {
  formatWaProviderLabel,
  saveFollowUpDevice,
  type WaFuDeviceItem,
  type WaFuDevicesResponse,
  type WaGatewayProvider,
} from '../../lib/follow-up'
import { Button } from '../../ui/Button'
import { FieldLabel, Select, TextInput } from '../../ui/Field'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'

export type DeviceSaveFeedback = {
  device: WaFuDeviceItem
  check: { reachable: boolean; error: string | null; detail: string | null } | null | undefined
}

export function WaDeviceFormModal({
  open,
  editingDevice,
  data,
  scopedProductCode = '',
  isProductLocked = false,
  onClose,
  onSaved,
}: {
  open: boolean
  editingDevice: WaFuDeviceItem | null
  data: WaFuDevicesResponse
  scopedProductCode?: string
  isProductLocked?: boolean
  onClose: () => void
  onSaved: (result: DeviceSaveFeedback) => void
}) {
  const toast = useToast()

  const [provider, setProvider] = useState<WaGatewayProvider>('fonnte')
  const [productCode, setProductCode] = useState('')
  const [label, setLabel] = useState('')
  const [deviceNumber, setDeviceNumber] = useState('')
  const [token, setToken] = useState('')
  const [saving, setSaving] = useState(false)

  const lockToScope = isProductLocked && scopedProductCode.trim() !== ''

  useEffect(() => {
    if (!open) return
    if (editingDevice) {
      setProvider(editingDevice.provider === 'woowa' ? 'woowa' : 'fonnte')
      setProductCode(editingDevice.product_code ?? (lockToScope ? scopedProductCode : data.products[0]?.code ?? ''))
      setLabel(editingDevice.label)
      setDeviceNumber(editingDevice.device_number ?? '')
      setToken('')
      return
    }
    setProvider('fonnte')
    setProductCode(lockToScope ? scopedProductCode : (data.products[0]?.code ?? ''))
    setLabel('')
    setDeviceNumber('')
    setToken('')
  }, [open, editingDevice, data, lockToScope, scopedProductCode])

  const isWoowa = provider === 'woowa'
  const providerChanged = editingDevice !== null && (editingDevice.provider ?? 'fonnte') !== provider
  const mustProvideToken = editingDevice === null || providerChanged
  const lockedProductLabel = (() => {
    const code = editingDevice?.product_code ?? productCode
    const matched = data.products.find((p) => p.code.toUpperCase() === code.toUpperCase())
    return matched ? `${matched.code} — ${matched.name}` : code
  })()
  const productLockedInForm = lockToScope || editingDevice !== null

  async function handleSubmit() {
    if (saving) return
    const targetProduct = lockToScope ? scopedProductCode : productCode
    if (!targetProduct) return toast.show('Pilih produk terlebih dahulu.', 'danger')
    if (!label.trim()) return toast.show('Nama nomor WA (punya siapa) wajib diisi.', 'danger')
    if (mustProvideToken && !token.trim()) {
      const labelToken = isWoowa ? 'API Key WooWA' : 'Device Token Fonnte'
      return toast.show(`${labelToken} wajib diisi.`, 'danger')
    }

    setSaving(true)
    try {
      const res = await saveFollowUpDevice({
        provider,
        provider_base_url: null,
        scope_type: 'product',
        product_code: targetProduct,
        label: label.trim(),
        device_number: deviceNumber.trim() || undefined,
        api_token: token.trim() || undefined,
        is_active: true,
      })
      onSaved({ device: res.device, check: res.check })
      onClose()
    } catch (err: unknown) {
      toast.show(
        err instanceof ApiError ? err.message : `Gagal menyimpan koneksi ${formatWaProviderLabel(provider)}.`,
        'danger',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title={editingDevice ? `Edit Nomor WA — ${editingDevice.label}` : 'Tambah Nomor WA'}
      onClose={() => { if (!saving) onClose() }}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={saving} onClick={onClose}>
            Batal
          </Button>
          <Button variant="primary" size="sm" loading={saving} onClick={() => void handleSubmit()}>
            {editingDevice && token.trim() === '' && !providerChanged ? 'Simpan Perubahan' : 'Simpan & Cek Koneksi'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {productLockedInForm ? (
          <div>
            <FieldLabel htmlFor="fu-dev-prod-locked">Produk</FieldLabel>
            <div
              id="fu-dev-prod-locked"
              className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
            >
              {lockedProductLabel}
            </div>
          </div>
        ) : (
          <Select
            id="fu-dev-prod"
            label="Produk"
            value={productCode}
            placeholder="Pilih produk"
            disabled={saving}
            options={data.products.map((p) => ({ value: p.code, label: `${p.code} — ${p.name}` }))}
            onChange={setProductCode}
          />
        )}

        <Select
          id="fu-dev-provider"
          label="Provider WA Gateway"
          value={provider}
          disabled={saving}
          options={[
            { value: 'fonnte', label: 'Fonnte' },
            { value: 'woowa', label: 'WooWA' },
          ]}
          onChange={(val) => setProvider(val === 'woowa' ? 'woowa' : 'fonnte')}
        />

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
          id="fu-dev-number"
          label="Nomor WA Pengirim (opsional)"
          value={deviceNumber}
          placeholder="mis. 081234567890"
          maxLength={25}
          disabled={saving}
          onChange={setDeviceNumber}
        />

        <TextInput
          id="fu-dev-token"
          label={
            mustProvideToken
              ? isWoowa ? 'API Key WooWA' : 'Device Token Fonnte'
              : isWoowa ? 'Ganti API Key WooWA (opsional)' : 'Ganti Device Token Fonnte (opsional)'
          }
          type="password"
          autoComplete="new-password"
          value={token}
          placeholder={
            mustProvideToken
              ? isWoowa ? 'Tempel API Key dari WooWA' : 'Tempel Device Token dari fonnte.com'
              : 'Kosongkan jika tidak mengganti key/token'
          }
          disabled={saving}
          onChange={setToken}
        />

        <p className="text-[11px] leading-relaxed text-ink-soft">
          Nomor ini dipakai untuk pengiriman Follow-Up &amp; Broadcast produk di atas. Status langsung dicek otomatis ke{' '}
          {formatWaProviderLabel(provider)} saat disimpan.
        </p>
      </div>
    </Modal>
  )
}
