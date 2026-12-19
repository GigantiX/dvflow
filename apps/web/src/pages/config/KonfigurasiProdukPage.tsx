import { useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { hasPermission } from '../../lib/roles'
import { useSession } from '../../lib/useSession'
import { PageHeader } from '../../layout/PageHeader'
import { Button } from '../../ui/Button'
import { ErrorState } from '../../ui/Feedback'
import { ConfigSection } from './ConfigSection'
import { ProductAliasSection } from './ProductAliasSection'
import { EVENT_TYPE_SPEC, PRODUCT_SPEC, SESSION_SPEC } from './specs'

type ProductConfigTab = 'produk' | 'jenis' | 'sesi' | 'alias'

const CONFIG_TABLE_MAX_ROWS = 15

/**
 * Konfigurasi Produk (PRD §57–§63, §162).
 *
 * Ditampilkan dalam bentuk tab (Produk, Jenis, Sesi, Daftar Alias) dengan
 * masing-masing tabel dibatasi 15 baris sebelum menggulir internal.
 */
export function KonfigurasiProdukPage() {
  const { profile } = useSession()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  // Pilihan kode di bagian alias ikut diperbarui setelah master berubah di tab sebelumnya.
  const [configVersion, setConfigVersion] = useState(0)
  const bump = () => setConfigVersion((v) => v + 1)

  const canConfigProduk = hasPermission(profile, 'config.produk')
  const canConfigAlias = hasPermission(profile, 'config.alias_produk')

  const tabs: Array<{ key: ProductConfigTab; label: string }> = [
    ...(canConfigProduk
      ? [
          { key: 'produk' as const, label: 'Produk' },
          { key: 'jenis' as const, label: 'Jenis' },
          { key: 'sesi' as const, label: 'Sesi' },
        ]
      : []),
    ...(canConfigAlias ? [{ key: 'alias' as const, label: 'Daftar Alias' }] : []),
  ]

  if (tabs.length === 0) {
    return <ErrorState title="Tidak punya akses" message="Menu ini tidak tersedia untuk role Anda." />
  }

  const requested = searchParams.get('tab')
  const hashRequestsAlias = requested === null && location.hash === '#daftar-alias'
  const candidate = hashRequestsAlias ? 'alias' : requested
  const activeTab: ProductConfigTab =
    tabs.some((tab) => tab.key === candidate)
      ? (candidate as ProductConfigTab)
      : tabs[0]!.key

  function selectTab(next: ProductConfigTab): void {
    setSearchParams({ tab: next }, { replace: true })
  }

  return (
    <>
      <PageHeader title="Konfigurasi Produk" />

      {tabs.length > 1 ? (
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Konfigurasi Produk">
          {tabs.map((tab) => (
            <Button
              key={tab.key}
              role="tab"
              aria-selected={activeTab === tab.key}
              variant={activeTab === tab.key ? 'primary' : 'secondary'}
              onClick={() => selectTab(tab.key)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
      ) : null}

      {activeTab === 'produk' ? (
        <ConfigSection key="products" spec={PRODUCT_SPEC} onChanged={bump} maxRows={CONFIG_TABLE_MAX_ROWS} />
      ) : activeTab === 'jenis' ? (
        <ConfigSection key="event-types" spec={EVENT_TYPE_SPEC} onChanged={bump} maxRows={CONFIG_TABLE_MAX_ROWS} />
      ) : activeTab === 'sesi' ? (
        <ConfigSection key="sessions" spec={SESSION_SPEC} onChanged={bump} maxRows={CONFIG_TABLE_MAX_ROWS} />
      ) : (
        <ProductAliasSection configVersion={configVersion} maxRows={CONFIG_TABLE_MAX_ROWS} />
      )}
    </>
  )
}
