import { useEffect, useState } from 'react'
import {
  FOLLOW_UP_MAX_BANK_ACCOUNTS,
  formatFollowUpBankAccounts,
  validateProductBankAccounts,
  type OrderOnlineBankAccount,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { saveProductBankAccounts } from '../../lib/follow-up'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { TextInput } from '../../ui/Field'
import { useToast } from '../../ui/Toast'

function emptyAccountRow(): OrderOnlineBankAccount {
  return { bank: '', account_number: '', account_name: '' }
}

/**
 * Pengaturan Rekening Bank level Produk (`{bank_accounts}`).
 * Terstruktur per baris (`Nama Bank`, `No. Rekening`, `Atas Nama`) dengan fallback otomatis
 * ke cache toko OrderOnline bila daftar rekening produk dibiarkan kosong.
 */
export function ProductBankAccountsCard({
  productCode,
  productName,
  accounts,
  fallbackAccounts = [],
  readOnly = false,
  onSaved,
}: {
  productCode: string
  productName: string
  accounts: readonly OrderOnlineBankAccount[]
  fallbackAccounts?: readonly OrderOnlineBankAccount[]
  readOnly?: boolean
  onSaved: (saved: OrderOnlineBankAccount[]) => void
}) {
  const toast = useToast()
  const [expanded, setExpanded] = useState(false)
  const [drafts, setDrafts] = useState<OrderOnlineBankAccount[]>(() =>
    accounts.length > 0 ? accounts.map((a) => ({ ...a })) : [emptyAccountRow()],
  )
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setDrafts(accounts.length > 0 ? accounts.map((a) => ({ ...a })) : [emptyAccountRow()])
  }, [productCode, accounts])

  const effectiveAccounts = accounts.length > 0 ? accounts : fallbackAccounts
  const summaryText = formatFollowUpBankAccounts(effectiveAccounts)

  function updateRow(index: number, patch: Partial<OrderOnlineBankAccount>) {
    setDrafts((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  }

  function addRow() {
    if (drafts.length >= FOLLOW_UP_MAX_BANK_ACCOUNTS) return
    setDrafts((prev) => [...prev, emptyAccountRow()])
  }

  function removeRow(index: number) {
    setDrafts((prev) => {
      const next = prev.filter((_, idx) => idx !== index)
      return next.length > 0 ? next : [emptyAccountRow()]
    })
  }

  function importFromFallback() {
    if (fallbackAccounts.length === 0) return
    setDrafts(fallbackAccounts.map((a) => ({ ...a })))
    toast.show('Rekening dari cache OrderOnline disalin ke draft. Klik Simpan untuk menerapkan ke produk.', 'success')
  }

  async function save() {
    if (saving || readOnly) return
    const check = validateProductBankAccounts(drafts)
    if (!check.ok) {
      toast.show(check.message, 'danger')
      return
    }
    setSaving(true)
    try {
      const res = await saveProductBankAccounts({
        product_code: productCode,
        bank_accounts: check.value,
      })
      onSaved(res.bank_accounts)
      toast.show(
        res.bank_accounts.length > 0
          ? `Rekening bank ${productCode} disimpan (${res.bank_accounts.length} rekening).`
          : `Rekening bank khusus ${productCode} dikosongkan (menggunakan fallback toko jika ada).`,
        'success',
      )
      setExpanded(false)
    } catch (failure) {
      toast.show(failure instanceof ApiError ? failure.message : 'Gagal menyimpan rekening bank produk.', 'danger')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[14px] font-bold text-ink">
              Rekening Bank Produk ({productCode})
            </h3>
            <span className="font-mono text-[11px] text-ink-soft">{'{bank_accounts}'}</span>
            {accounts.length > 0 ? (
              <Badge tone="success">{accounts.length} Rekening Produk</Badge>
            ) : fallbackAccounts.length > 0 ? (
              <Badge tone="neutral">Fallback OrderOnline ({fallbackAccounts.length})</Badge>
            ) : (
              <Badge tone="warning">Belum diatur</Badge>
            )}
          </div>
          {summaryText ? (
            <pre className="mt-1.5 whitespace-pre-wrap break-words font-sans text-[12px] leading-relaxed text-ink-soft">
              {summaryText}
            </pre>
          ) : (
            <p className="mt-1 text-[12px] text-ink-soft">
              Belum ada rekening transfer untuk <strong>{productName}</strong>. Isi di sini agar placeholder{' '}
              <code>{'{bank_accounts}'}</code> otomatis tampil pada pesan Follow-Up.
            </p>
          )}
        </div>
        {readOnly ? null : (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? 'Tutup' : accounts.length > 0 ? 'Ubah Rekening' : 'Atur Rekening'}
          </Button>
        )}
      </div>

      {expanded && !readOnly ? (
        <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
          {drafts.map((row, index) => (
            <div
              key={index}
              className="grid grid-cols-1 gap-2 rounded-md border border-line bg-soft/30 p-2.5 sm:grid-cols-[140px_180px_1fr_auto] sm:items-end"
            >
              <TextInput
                id={`prod-bank-name-${index}`}
                label="Nama Bank"
                value={row.bank}
                maxLength={80}
                placeholder="mis. BCA"
                disabled={saving}
                onChange={(val) => updateRow(index, { bank: val })}
              />
              <TextInput
                id={`prod-bank-num-${index}`}
                label="No. Rekening"
                value={row.account_number}
                maxLength={80}
                placeholder="mis. 1234567890"
                disabled={saving}
                onChange={(val) => updateRow(index, { account_number: val })}
              />
              <TextInput
                id={`prod-bank-holder-${index}`}
                label="Atas Nama"
                value={row.account_name}
                maxLength={120}
                placeholder="mis. PT Divination"
                disabled={saving}
                onChange={(val) => updateRow(index, { account_name: val })}
              />
              <Button
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() => removeRow(index)}
                aria-label={`Hapus rekening baris ${index + 1}`}
              >
                Hapus
              </Button>
            </div>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={saving || drafts.length >= FOLLOW_UP_MAX_BANK_ACCOUNTS}
                onClick={addRow}
              >
                + Tambah Rekening
              </Button>
              {fallbackAccounts.length > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={saving}
                  onClick={importFromFallback}
                >
                  Salin dari Cache OrderOnline
                </Button>
              ) : null}
            </div>
            <Button variant="primary" size="sm" loading={saving} onClick={() => void save()}>
              Simpan Rekening Produk
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  )
}
