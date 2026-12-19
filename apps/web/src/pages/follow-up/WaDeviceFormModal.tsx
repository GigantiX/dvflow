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
  onClose,
  onSaved,
}: {
  open: boolean
  editingDevice: WaFuDeviceItem | null
  data: WaFuDevicesResponse
  onClose: () => void
  onSaved: (result: DeviceSaveFeedback) => void
}) {
  const toast = useToast()
  const isLockedAdv = Boolean(data.locked_advertiser_code)

  const [provider, setProvider] = useState<WaGatewayProvider>('fonnte')
  const [scopeType, setScopeType] = useState<'advertiser' | 'product' | 'global'>('advertiser')
  const [advertiserCode, setAdvertiserCode] = useState('')
  const [productCode, setProductCode] = useState('')
  const [label, setLabel] = useState('')
  const [deviceNumber, setDeviceNumber] = useState('')
  const [token, setToken] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editingDevice) {
      setProvider(editingDevice.provider === 'woowa' ? 'woowa' : 'fonnte')
      setScopeType(editingDevice.scope_type)
      setAdvertiserCode(editingDevice.advertiser_code ?? data.advertisers[0]?.code ?? '')
      setProductCode(editingDevice.product_code ?? data.products[0]?.code ?? '')
      setLabel(editingDevice.label)
      setDeviceNumber(editingDevice.device_number ?? '')
      setBaseUrl(editingDevice.provider_base_url ?? '')
      setToken('')
      return
    }
    setProvider('fonnte')
    setScopeType(isLockedAdv ? 'advertiser' : 'product')
    setAdvertiserCode(data.locked_advertiser_code ?? data.advertisers[0]?.code ?? '')
    setProductCode(data.products[0]?.code ?? '')
    setLabel('')
    setDeviceNumber('')
    setBaseUrl('')
    setToken('')
  }, [open, editingDevice, data, isLockedAdv])

  const scopeOptions = isLockedAdv
    ? [{ value: 'advertiser', label: `Khusus Pengiklan (${data.locked_advertiser_code})` }]
    : [
        { value: 'advertiser', label: 'Per Pengiklan (Prioritas 1)' },
        { value: 'product', label: 'Default Produk (Prioritas 2)' },
        ...(data.can_manage_all ? [{ value: 'global', label: 'Fallback Global (Prioritas 3)' }] : []),
      ]

  const isWoowa = provider === 'woowa'
  const providerChanged = editingDevice !== null && (editingDevice.provider ?? 'fonnte') !== provider
  const mustProvideToken = editingDevice === null || providerChanged

  async function handleSubmit() {
    if (saving) return
    if (!label.trim()) return toast.show('Nama nomor WA (punya siapa) wajib diisi.', 'danger')
    if (scopeType === 'advertiser' && !advertiserCode) return toast.show('Pilih pengiklan terlebih dahulu.', 'danger')
    if (scopeType === 'product' && !productCode) return toast.show('Pilih produk terlebih dahulu.', 'danger')
    if (mustProvideToken && !token.trim()) {
      const labelToken = isWoowa ? 'API Key WooWA' : 'Device Token Fonnte'
      return toast.show(`${labelToken} wajib diisi.`, 'danger')
    }

    setSaving(true)
    try {
      const res = await saveFollowUpDevice({
        provider,
        provider_base_url: isWoowa ? baseUrl.trim() || null : null,
        scope_type: scopeType,
        advertiser_code: scopeType === 'advertiser' ? advertiserCode : undefined,
        product_code: scopeType === 'product' ? productCode : undefined,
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
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            id="fu-dev-provider"
            label="Provider WA Gateway"
            value={provider}
            disabled={saving}
            options={[
              { value: 'fonnte', label: 'Fonnte (api.fonnte.com)' },
              { value: 'woowa', label: 'WooWA (notifapi.com)' },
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
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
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
        </div>

        {isWoowa ? (
          <div>
            <TextInput
              id="fu-dev-base-url"
              label="Base URL Server WooWA (opsional)"
              value={baseUrl}
              placeholder="https://notifapi.com"
              maxLength={200}
              disabled={saving}
              onChange={setBaseUrl}
            />
            <p className="mt-1 text-[11px] text-ink-soft">
              Kosongkan untuk memakai default <code>https://notifapi.com</code>.
            </p>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            id="fu-dev-scope"
            label="Dipakai Untuk (Cakupan)"
            value={scopeType}
            disabled={saving || isLockedAdv || editingDevice !== null}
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
                disabled={saving || editingDevice !== null}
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
              disabled={saving || editingDevice !== null}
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

        <p className="text-[11px] leading-relaxed text-ink-soft">
          Prioritas otomatis kirim FU: <strong>Nomor Pengiklan</strong> → <strong>Nomor Produk</strong> →{' '}
          <strong>Fallback Global</strong>. Status langsung dicek ke {formatWaProviderLabel(provider)} saat disimpan.
        </p>
      </div>
    </Modal>
  )
}
