import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'

/**
 * Kartu kontrol Master Switch ON/OFF pengiriman Auto-FU WhatsApp (seluruh produk).
 * Ditampilkan di bagian atas Tab Template & Jadwal dan Tab Antrean.
 */
export function FollowUpMasterToggleBanner({
  enabled,
  busy = false,
  disabled = false,
  onToggle,
}: {
  enabled: boolean
  busy?: boolean
  disabled?: boolean
  onToggle: (nextEnabled: boolean) => void
}) {
  return (
    <div
      className={cn(
        'mb-4 flex flex-col gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center sm:justify-between',
        enabled
          ? 'border-success/40 bg-success-soft/40'
          : 'border-warning/40 bg-warning-soft/40',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-bold text-ink">Pengiriman Auto-FU WhatsApp</span>
          <Badge tone={enabled ? 'success' : 'warning'}>
            {enabled ? 'ON · Aktif' : 'OFF · Nonaktif'}
          </Badge>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
          {enabled
            ? 'Order baru & perubahan status otomatis masuk antrean sesuai aturan slot produk (Welcome, Paid, FU-1–FU-4) dan dikirim worker tepat sesuai jadwal.'
            : 'Mode aman aktif: order baru tidak dimasukkan ke antrean otomatis dan worker tidak mengirim pesan ke Fonnte. Anda tetap bebas menyusun template, preview, & kirim manual 1-klik.'}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant={enabled ? 'secondary' : 'primary'}
          size="sm"
          loading={busy}
          disabled={disabled || busy}
          onClick={() => onToggle(!enabled)}
        >
          {enabled ? 'Matikan Auto-FU (OFF)' : 'Aktifkan Auto-FU (ON)'}
        </Button>
      </div>
    </div>
  )
}
