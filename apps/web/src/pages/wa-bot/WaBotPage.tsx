import { useState } from 'react'
import { hasPermission } from '../../lib/roles'
import { authorizedRequest } from '../../lib/session'
import { useSession } from '../../lib/useSession'
import { useAsyncData } from '../../lib/useAsyncData'
import { PageHeader } from '../../layout/PageHeader'
import { Button } from '../../ui/Button'
import { ErrorState, SkeletonRows } from '../../ui/Feedback'
import { ConnectionSection } from './ConnectionSection'
import { LogSection } from './LogSection'
import { ProductSection } from './ProductSection'
import { ScheduleSection } from './ScheduleSection'
import { TemplateSection } from './TemplateSection'
import { AiCittaSection } from './AiCittaSection'
import type { WaOverview } from './types'

const TABS = [
  { id: 'connection', label: 'Koneksi Nomor WA' },
  { id: 'products', label: 'Produk & Grup' },
  { id: 'templates', label: 'Template Pengingat' },
  { id: 'schedules', label: 'Jadwal Pengingat' },
  { id: 'logs', label: 'Riwayat Kirim' },
] as const

type TabId = (typeof TABS)[number]['id'] | 'ai'

/**
 * Citta — Bot Grup WA Internal Tim (Fitur 3.0 + A82/A102).
 *
 * Menangani pengingat laporan iklan harian ke grup WA per produk dan asisten
 * AI jadwal (`//add`, `//delete`). Khusus grup internal tim — terpisah dari
 * menu WA Gateway yang menangani Follow-Up pendaftar/peserta order.
 * Permission `config.wa_bot` adalah gerbangnya, ditegakkan server-side.
 */
export function WaBotPage({ embedded = false }: { embedded?: boolean }) {
  const session = useSession()
  const canSend = hasPermission(session.profile, 'action.wa_bot_send')
  const canManageAi = hasPermission(session.profile, 'config.ai_citta')
  const { data, loading, error, reload } = useAsyncData(() => authorizedRequest<WaOverview>('/api/wa-bot'), [])
  const [tab, setTab] = useState<TabId>('connection')
  const tabs = canManageAi ? [...TABS, { id: 'ai' as const, label: 'Pengaturan AI' }] : TABS

  return (
    <>
      {embedded ? null : <PageHeader title="Citta" />}

      {error ? (
        <ErrorState message={error} action={<Button onClick={reload}>Coba lagi</Button>} />
      ) : loading && !data ? (
        <SkeletonRows rows={5} />
      ) : data ? (
        <div className="flex flex-col gap-4">
          <div role="tablist" aria-label="Bagian Citta" className="flex flex-wrap gap-1.5">
            {tabs.map((item) => (
              <Button
                key={item.id}
                role="tab"
                aria-selected={tab === item.id}
                variant={tab === item.id ? 'primary' : 'secondary'}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </div>

          {tab === 'connection' ? <ConnectionSection overview={data} reload={reload} canSend={canSend} /> : null}
          {tab === 'products' ? <ProductSection overview={data} reload={reload} /> : null}
          {tab === 'templates' ? <TemplateSection overview={data} reload={reload} /> : null}
          {tab === 'schedules' ? <ScheduleSection overview={data} reload={reload} /> : null}
          {tab === 'logs' ? <LogSection overview={data} canSend={canSend} /> : null}
          {tab === 'ai' ? <AiCittaSection /> : null}
        </div>
      ) : null}
    </>
  )
}
