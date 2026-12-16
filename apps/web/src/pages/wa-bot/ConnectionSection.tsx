import { useCallback, useEffect, useMemo, useState } from 'react'
import { WA_EVENT_TYPES } from '@dvflow/shared'
import { authorizedRequest } from '../../lib/session'
import { formatDateTime } from '../../lib/format'
import { Badge, type BadgeTone } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Select, TextInput } from '../../ui/Field'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'
import type { WaDeviceCheck, WaOverview, WaPreview } from './types'

const MENTION_SCOPE_OPTIONS = [
  { value: 'all', label: 'Semua pengiklan yang beraktivitas' },
  { value: 'assigned', label: 'Semua pengiklan produk' },
  { value: 'missing', label: 'Hanya yang belum lapor' },
]

export function ConnectionSection({ overview, reload, canSend }: { overview: WaOverview; reload: () => void; canSend: boolean }) {
  const toast = useToast()
  const [deviceLabel, setDeviceLabel] = useState(() => overview.settings.device_label ?? '')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [check, setCheck] = useState<WaDeviceCheck | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkFailure, setCheckFailure] = useState<string | null>(null)
  const [testOpen, setTestOpen] = useState(false)
  const [productCode, setProductCode] = useState('')
  const [eventType, setEventType] = useState('Seminar Offline')
  const [mentionScope, setMentionScope] = useState<'all' | 'missing' | 'assigned'>('all')
  const [templateId, setTemplateId] = useState('')
  const [preview, setPreview] = useState<WaPreview | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [sendBusy, setSendBusy] = useState(false)

  useEffect(() => {
    setDeviceLabel(overview.settings.device_label ?? '')
  }, [overview.settings.device_label])

  const readyProducts = useMemo(
    () => overview.products.filter((product) => product.group !== null && product.group.is_active),
    [overview.products],
  )
  const runCheck = useCallback(async () => {
    setChecking(true)
    setCheckFailure(null)
    try {
      setCheck(await authorizedRequest<WaDeviceCheck>('/api/wa-bot/settings/verify', { method: 'POST' }))
    } catch (error) {
      setCheck(null)
      setCheckFailure(error instanceof Error ? error.message : 'Status koneksi tidak dapat diperiksa.')
    } finally {
      setChecking(false)
    }
  }, [])

  // Status device ikut diperiksa ulang setiap token berubah (termasuk setelah
  // "Simpan Token"): menyimpan token bukan bukti device terhubung.
  useEffect(() => {
    if (!overview.settings.has_token) {
      setCheck(null)
      setCheckFailure(null)
      return
    }
    void runCheck()
  }, [overview.settings.has_token, overview.settings.updated_at, runCheck])

  const connection = connectionState(overview.settings.has_token, checking, check, checkFailure)
  const device = check?.device ?? null
  const savedLabel = check?.device_label ?? overview.settings.device_label ?? null
  const knownNumber = device?.number ?? check?.last_known_number ?? overview.settings.device_number ?? null
  const knownFonnteName = device?.name ?? check?.last_known_name ?? overview.settings.device_name ?? null
  const identitySummary = [
    savedLabel,
    knownNumber,
    knownFonnteName && knownFonnteName !== savedLabel ? `Fonnte: ${knownFonnteName}` : null,
  ].filter((part): part is string => Boolean(part)).join(' · ')

  const statusDetail = (() => {
    if (!overview.settings.has_token) {
      return <p className="text-ink-soft">Isi <strong>Nama Nomor WA</strong> (punya siapa) dan tempel <strong>Device Token Fonnte</strong> lalu klik <strong>Simpan &amp; Cek Koneksi</strong>.</p>
    }
    if (checking && check === null) {
      return <p className="text-ink-soft">Memeriksa status nomor WA Citta ke Fonnte…</p>
    }
    if (checkFailure !== null) {
      return <p className="text-warning">Status tidak dapat diperiksa: {checkFailure}</p>
    }
    if (check === null) {
      return <p className="text-ink-soft">Token tersimpan, status device belum diperiksa.</p>
    }
    if (check.connected) {
      return (
        <div>
          <p className="font-semibold text-[#28a95b]">
            Terhubung ke WhatsApp {knownNumber ?? '(nomor tidak dilaporkan)'}
            {savedLabel ? ` — ${savedLabel}` : ''}
          </p>
          <p className="mt-0.5 text-ink-soft">
            {[
              knownFonnteName,
              device?.package === null || device?.package === undefined ? null : `Paket ${device.package}`,
              device?.quota === null || device?.quota === undefined ? null : `Kuota ${device.quota}`,
              device?.expired === null || device?.expired === undefined ? null : `Aktif s/d ${device.expired}`,
            ].filter((part) => part !== null && part !== undefined && part !== '').join(' · ')}
          </p>
          {!savedLabel ? (
            <p className="mt-1 text-[11px] text-warning">
              Nama pemilik nomor belum diisi — lengkapi di kolom <strong>Nama Nomor WA</strong> di bawah agar mudah dikenali jika terputus.
            </p>
          ) : null}
        </div>
      )
    }
    if (check.error === 'NETWORK') {
      return (
        <p className="text-warning">
          Fonnte tidak dapat dihubungi dari server{check.detail === null ? ' (jaringan/timeout)' : `: ${check.detail}`}.
          {identitySummary ? ` Nomor terdaftar: ${identitySummary}.` : ''}
          {' '}Token tetap tersimpan; klik <strong>Cek Ulang</strong> beberapa saat lagi.
        </p>
      )
    }
    if (check.error === null) {
      return (
        <div className="text-warning">
          <p className="font-semibold">
            TERPUTUS ({check.status ?? 'disconnect'})
            {identitySummary ? ` — ${identitySummary}` : ''}
          </p>
          <p className="mt-0.5">
            Token diterima, tetapi WhatsApp pada ponsel tersebut sedang logout/terputus. Sambungkan ulang QR di dashboard Fonnte, lalu klik <strong>Cek Ulang</strong>.
          </p>
        </div>
      )
    }
    if (check.error === 'TOKEN_UNREADABLE') {
      return (
        <div className="text-danger">
          <p className="font-semibold">
            Kunci enkripsi server berbeda{identitySummary ? ` (${identitySummary})` : ''}
          </p>
          <p className="mt-0.5">
            Token tersimpan di database tidak dapat dibaca karena <code>INTEGRATION_ENCRYPTION_KEY</code> server ini berbeda dengan server asal token.
            {' '}Jika domain lama masih aktif berbagi database yang sama, samakan secret <code>INTEGRATION_ENCRYPTION_KEY</code> di Cloudflare Pages agar kedua domain berjalan bersama tanpa saling putus.
          </p>
        </div>
      )
    }
    return (
      <p className="text-danger">
        Fonnte menolak token{identitySummary ? ` (${identitySummary})` : ''}: {describeFonnteError(check.error)}.
        {' '}Pastikan memakai <strong>Device Token</strong> (bukan Account Token) dari dashboard Fonnte, lalu simpan ulang di sini.
      </p>
    )
  })()

  async function saveToken() {
    if (busy) return
    const trimmedLabel = deviceLabel.trim()
    const trimmedToken = token.trim()
    if (trimmedLabel === '') {
      setFailure('Nama nomor WA wajib diisi agar jelas nomor ini milik siapa saat terputus.')
      return
    }
    if (!overview.settings.has_token && trimmedToken === '') {
      setFailure('Device Token Fonnte wajib diisi saat pertama kali menghubungkan nomor.')
      return
    }
    setBusy(true)
    setFailure(null)
    try {
      const payload: { device_label: string; fonnte_token?: string } = { device_label: trimmedLabel }
      if (trimmedToken !== '') payload.fonnte_token = trimmedToken
      await authorizedRequest('/api/wa-bot/settings', { method: 'PUT', body: payload })
      setToken('')
      reload()
      toast.show(
        trimmedToken !== ''
          ? `Nomor "${trimmedLabel}" disimpan. Memeriksa koneksi ke Fonnte…`
          : `Nama nomor diperbarui menjadi "${trimmedLabel}".`,
        'success',
      )
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Pengaturan nomor WA gagal disimpan.')
    } finally {
      setBusy(false)
    }
  }

  function openTest() {
    if (!overview.settings.has_token) {
      toast.show('Simpan token Fonnte dulu sebelum mengirim tes.', 'danger')
      return
    }
    if (readyProducts.length === 0) {
      toast.show('Belum ada produk dengan grup WhatsApp aktif. Atur di tab Produk & Grup.', 'danger')
      return
    }
    const firstProduct = readyProducts[0] ?? null
    setProductCode(firstProduct?.code ?? '')
    setEventType('Seminar Offline')
    setMentionScope('all')
    setTemplateId(overview.templates.find((template) => template.is_active)?.id ?? '')
    setPreview(null)
    setTestOpen(true)
  }

  function changeProduct(value: string) {
    setProductCode(value)
    setPreview(null)
  }

  function body() {
    return {
      product_code: productCode,
      template_id: templateId,
      event_type: eventType,
      mention_scope: mentionScope,
    }
  }

  async function loadPreview() {
    if (previewBusy) return
    if (productCode === '' || templateId === '') {
      toast.show('Pilih produk dan template terlebih dahulu.', 'danger')
      return
    }
    setPreviewBusy(true)
    try {
      const result = await authorizedRequest<WaPreview>('/api/wa-bot/test-preview', { method: 'POST', body: body() })
      setPreview(result)
    } catch (error) {
      setPreview(null)
      toast.show(error instanceof Error ? error.message : 'Preview gagal dibuat.', 'danger')
    } finally {
      setPreviewBusy(false)
    }
  }

  async function sendTest() {
    if (sendBusy) return
    if (productCode === '' || templateId === '') {
      toast.show('Pilih produk dan template terlebih dahulu.', 'danger')
      return
    }
    setSendBusy(true)
    try {
      const result = await authorizedRequest<{ sent: boolean; error: string | null; message: string; group_id: string }>('/api/wa-bot/test-send', {
        method: 'POST',
        body: body(),
      })
      toast.show(result.sent ? 'Pesan tes terkirim.' : `Gagal: ${result.error ?? 'tidak diketahui'}`, result.sent ? 'success' : 'danger')
      reload()
    } catch (error) {
      toast.show(error instanceof Error ? error.message : 'Pesan tes gagal dikirim.', 'danger')
    } finally {
      setSendBusy(false)
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-ink">Nomor WA Citta (Fonnte)</h2>
          <p className="mt-0.5 text-[12px] text-ink-soft">
            Satu nomor WA khusus grup internal Citta. Beri nama pemilik/HP agar langsung ketahuan jika sewaktu-waktu terputus.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Badge tone={connection.tone}>{connection.label}</Badge>
          {overview.settings.has_token ? (
            <Button size="sm" variant="ghost" loading={checking} onClick={() => void runCheck()}>Cek Ulang</Button>
          ) : null}
          {canSend ? <Button onClick={openTest}>Kirim Tes</Button> : null}
        </div>
      </div>

      <div className="mt-3 rounded-sm border border-line bg-soft px-3 py-2.5 text-[12px]">
        {overview.settings.has_token && (savedLabel || knownNumber) ? (
          <div className="mb-1.5 flex flex-wrap items-center gap-2 border-b border-line/70 pb-1.5 text-[12px]">
            <span className="font-semibold text-ink">{savedLabel ?? 'Nama nomor belum diatur'}</span>
            {knownNumber ? <span className="font-mono text-ink-soft">{knownNumber}</span> : null}
            {knownFonnteName && knownFonnteName !== savedLabel ? (
              <span className="text-[11px] text-ink-soft">({knownFonnteName})</span>
            ) : null}
          </div>
        ) : null}
        {statusDetail}
      </div>

      <div className="mt-3 grid grid-cols-1 items-end gap-2.5 md:grid-cols-[1fr_1fr_auto]">
        <TextInput
          id="wa-fonnte-label"
          label="Nama Nomor WA (Punya Siapa)"
          value={deviceLabel}
          maxLength={100}
          placeholder="mis. WA Citta — HP Galuh"
          disabled={busy}
          onChange={setDeviceLabel}
        />
        <TextInput
          id="wa-fonnte-token"
          label={overview.settings.has_token ? 'Ganti Device Token Fonnte (opsional)' : 'Device Token Fonnte'}
          type="password"
          value={token}
          autoComplete="new-password"
          placeholder={overview.settings.has_token ? 'Kosongkan jika hanya ubah nama nomor' : 'Tempel Device Token dari fonnte.com'}
          disabled={busy}
          onChange={setToken}
        />
        <Button variant="primary" loading={busy} onClick={() => void saveToken()}>
          {overview.settings.has_token && token.trim() === '' ? 'Simpan Nama' : 'Simpan & Cek Koneksi'}
        </Button>
      </div>
      <p className="mt-2 text-[11px] text-ink-soft">
        {overview.settings.updated_at
          ? `Terakhir diubah ${formatDateTime(overview.settings.updated_at)}.`
          : 'Belum pernah diubah dari dashboard.'}
        {' '}Gunakan <strong>Device Token</strong> per nomor di fonnte.com (bukan Account Token). Token disimpan terenkripsi dan tidak pernah dikirim ke browser.
      </p>
      {failure ? <p role="alert" className="mt-1 text-[12px] text-danger">{failure}</p> : null}
      {!canSend ? (
        <p className="mt-1 text-[11px] text-ink-soft">
          Akun ini tidak memegang izin <strong>Kirim Pesan WA</strong>, jadi tombol Kirim Tes tidak ditampilkan.
        </p>
      ) : null}
      {canSend && (!overview.settings.has_token || readyProducts.length === 0) ? (
        <p className="mt-1 text-[11px] text-warning">
          {!overview.settings.has_token
            ? 'Kirim Tes aktif setelah token Fonnte disimpan.'
            : 'Kirim Tes memerlukan minimal satu produk dengan grup WhatsApp aktif (tab Produk & Grup).'}
        </p>
      ) : null}

      <Modal
        open={testOpen}
        title="Kirim Pesan Tes"
        onClose={() => { if (!previewBusy && !sendBusy) setTestOpen(false) }}
        footer={
          <>
            <Button disabled={previewBusy || sendBusy} onClick={() => setTestOpen(false)}>Tutup</Button>
            <Button loading={previewBusy} onClick={() => void loadPreview()}>Preview</Button>
            <Button variant="primary" loading={sendBusy} onClick={() => void sendTest()}>Kirim ke Grup</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-ink-soft">
            Pesan memakai data kemarin yang sebenarnya. Preview tidak mengirim apa pun.
          </p>
          <Select
            id="wa-test-product"
            label="Produk"
            value={productCode}
            options={readyProducts.map((product) => ({
              value: product.code,
              label: `${product.code} — ${product.name}`,
            }))}
            placeholder="Pilih produk"
            disabled={previewBusy || sendBusy}
            onChange={changeProduct}
          />
          <Select
            id="wa-test-event-type"
            label="Jenis Acara"
            value={eventType}
            options={WA_EVENT_TYPES.map((type) => ({ value: type, label: type }))}
            disabled={previewBusy || sendBusy}
            onChange={(value) => { setEventType(value); setPreview(null) }}
          />
          <Select
            id="wa-test-mention-scope"
            label="Siapa yang disebut"
            value={mentionScope}
            options={MENTION_SCOPE_OPTIONS}
            disabled={previewBusy || sendBusy}
            onChange={(value) => { setMentionScope(value === 'missing' ? 'missing' : value === 'assigned' ? 'assigned' : 'all'); setPreview(null) }}
          />
          <Select
            id="wa-test-template"
            label="Template"
            value={templateId}
            options={overview.templates.map((template) => ({ value: template.id, label: template.name }))}
            placeholder="Pilih template"
            disabled={previewBusy || sendBusy}
            onChange={(value) => { setTemplateId(value); setPreview(null) }}
          />
          {overview.templates.length === 0 ? (
            <p className="text-[12px] text-warning">Belum ada template pesan. Tambahkan dulu di tab Template.</p>
          ) : null}
          {preview !== null ? (
            <div className="rounded-sm border border-line bg-soft p-2.5">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                Tujuan {preview.group_id} · {preview.event_type}
              </p>
              <p className="mb-1 text-[11px] text-ink-soft">
                Disebut: {preview.advertisers.map((row) => row.name).join(', ')}
              </p>
              <pre className="whitespace-pre-wrap text-[12px] text-ink">{preview.message}</pre>
            </div>
          ) : null}
        </div>
      </Modal>
    </Card>
  )
}

/**
 * Label status koneksi.
 *
 * "Token tersimpan" dan "device terhubung" sengaja dibedakan: token bisa valid
 * sementara WhatsApp di ponsel sudah logout, dan saat itu pengingat tidak akan
 * pernah sampai meski semuanya tampak hijau.
 */
function connectionState(
  hasToken: boolean,
  checking: boolean,
  check: WaDeviceCheck | null,
  failure: string | null,
): { tone: BadgeTone; label: string } {
  if (!hasToken) return { tone: 'warning', label: 'Token belum diatur' }
  if (checking && check === null) return { tone: 'neutral', label: 'Memeriksa…' }
  if (failure !== null) return { tone: 'warning', label: 'Status tidak diketahui' }
  if (check === null) return { tone: 'neutral', label: 'Token terpasang' }
  if (check.connected) return { tone: 'success', label: 'Terhubung' }
  if (check.error === null) return { tone: 'warning', label: 'Device terputus' }
  if (check.error === 'NETWORK') return { tone: 'warning', label: 'Fonnte tak terjangkau' }
  return { tone: 'danger', label: 'Token ditolak' }
}

function describeFonnteError(error: string): string {
  if (error === 'TOKEN_UNREADABLE') return 'token tersimpan tidak dapat dibaca (kunci enkripsi berubah)'
  return error
}
