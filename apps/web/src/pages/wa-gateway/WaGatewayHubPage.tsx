import { useSearchParams } from 'react-router-dom'
import { hasPermission } from '../../lib/roles'
import { useSession } from '../../lib/useSession'
import { PageHeader } from '../../layout/PageHeader'
import { ErrorState } from '../../ui/Feedback'
import { cn } from '../../ui/cn'
import { FollowUpTemplatePage } from '../follow-up/FollowUpTemplatePage'
import { WaBotPage } from '../wa-bot/WaBotPage'

type WaGatewayTab = 'citta' | 'fu'

/**
 * Hub WA Gateway (`/wa-gateway`): 2 tab utama — `Citta` dan `FU & Broadcast`.
 *
 * Izin tetap mengikuti kunci RBAC masing-masing (`config.wa_bot` untuk Citta,
 * `operasional.order` untuk FU & Broadcast).
 */
export function WaGatewayHubPage() {
  const { profile } = useSession()
  const [searchParams, setSearchParams] = useSearchParams()

  const canCitta = hasPermission(profile, 'config.wa_bot')
  const canFu = hasPermission(profile, 'operasional.order')

  const tabs: Array<{ key: WaGatewayTab; label: string }> = [
    ...(canCitta ? [{ key: 'citta' as const, label: 'Citta' }] : []),
    ...(canFu ? [{ key: 'fu' as const, label: 'FU & Broadcast' }] : []),
  ]

  if (tabs.length === 0) {
    return <ErrorState title="Tidak punya akses" message="Menu ini tidak tersedia untuk role Anda." />
  }

  const requested = searchParams.get('tab')
  const activeTab: WaGatewayTab =
    requested === 'fu' && canFu
      ? 'fu'
      : requested === 'citta' && canCitta
        ? 'citta'
        : tabs[0]!.key

  function selectTab(next: WaGatewayTab): void {
    setSearchParams({ tab: next }, { replace: true })
  }

  return (
    <>
      <PageHeader title="WA Gateway" />

      {tabs.length > 1 ? (
        <div
          role="tablist"
          aria-label="WA Gateway"
          className="mb-4 flex gap-1 border-b border-line"
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => selectTab(tab.key)}
                className={cn(
                  '-mb-px border-b-2 px-4 py-2 text-[13px] font-semibold transition-colors',
                  selected
                    ? 'border-primary text-primary'
                    : 'border-transparent text-ink-soft hover:border-line hover:text-ink',
                )}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      ) : null}

      {activeTab === 'citta' ? <WaBotPage embedded /> : <FollowUpTemplatePage embedded />}
    </>
  )
}
