import { Link } from 'react-router-dom'
import { PageHeader } from '../../layout/PageHeader'
import { CtaBatchesTab } from './CtaBatchesTab'

/**
 * Halaman khusus pengaturan CTA Jadwal / CTA Section (`/cta-jadwal`).
 * Memudahkan akses langsung dari menu (termasuk lewat HP) untuk:
 *   1. Cek Kalender Event -> lihat seluruh jadwal terbaru;
 *   2. Buat CTA Section (grup bagi banyak kontainer sesi jadwal);
 *   3. Toggle 1-klik Buka / Sold Out / Hide tanpa bongkar kode LP.
 */
export function CtaJadwalPage() {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="CTA Jadwal"
        description="Cek jadwal terbaru dari Kalender Event, kelompokkan menjadi CTA Section, dan ubah status Buka / Sold Out / Hide kapan saja tanpa bongkar kode LP."
        action={
          <Link
            to="/landing-page"
            className="inline-flex min-h-9 items-center justify-center rounded-sm border border-line bg-card px-3 text-[13px] font-semibold text-ink hover:bg-soft"
          >
            Buka Daftar LP →
          </Link>
        }
      />
      <CtaBatchesTab />
    </div>
  )
}
