import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useGuardedNavigate } from '../lib/unsaved-guard'
import { cn } from '../ui/cn'
import { useSession } from '../lib/useSession'
import { canAccessPath } from '../lib/roles'
import { NavIcon } from './NavIcon'
import { NAV_SECTIONS, type NavSection } from './navigation'
import { ProductSwitcher, useProductScope } from './ProductScope'

function sectionId(title: string): string {
  return `nav-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
}

function isPathMatch(pathname: string, itemPath: string): boolean {
  if (itemPath === '/') return pathname === '/'
  return pathname === itemPath || pathname.startsWith(`${itemPath}/`)
}

function findActiveSectionTitle(
  sections: Array<{ section: NavSection; items: NavSection['items'] }>,
  pathname: string,
): string | null {
  for (const { section, items } of sections) {
    if (section.title === undefined) continue
    if (items.some((item) => isPathMatch(pathname, item.path))) {
      return section.title
    }
  }
  return null
}

/**
 * Sidebar (guideline §7, CLAUDE.md §5, A103).
 *
 * - Scroll area menu terpisah dari scroll konten utama (`min-h-0 flex-1 overflow-y-auto`).
 * - Kategori menu bersifat accordion single-open: membuka satu kategori otomatis menutup
 *   kategori lain yang sedang terbuka.
 * - Setiap item menu menampilkan simbol (`NavIcon`) dengan jarak nyaman (`gap-3`) dari label.
 */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const session = useSession()
  const productScope = useProductScope()
  const location = useLocation()

  const visibleSections = NAV_SECTIONS.map((section) => ({
    section,
    items: session.profile
      ? section.items.filter((item) => canAccessPath(session.profile, item.path))
      : [],
  })).filter((entry) => entry.items.length > 0)

  const [openSection, setOpenSection] = useState<string | null>(() =>
    findActiveSectionTitle(visibleSections, location.pathname),
  )

  useEffect(() => {
    const activeTitle = findActiveSectionTitle(visibleSections, location.pathname)
    if (activeTitle !== null) {
      setOpenSection(activeTitle)
    }
    // Hanya sinkronkan ketika rute berubah agar user bebas menutup/membuka kategori secara manual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  return (
    <nav aria-label="Menu utama" className="flex h-full min-h-0 w-[230px] min-w-[230px] flex-col gap-4 bg-sidebar p-4">
      <div className="shrink-0 px-1">
        <p className="text-[15px] font-bold tracking-tight text-ink">DVFLOW</p>
        <p className="text-[11px] text-ink-muted">Operasional event</p>
      </div>

      {productScope === null ? null : (
        <div className="shrink-0 px-1">
          <ProductSwitcher onOpen={onNavigate} />
        </div>
      )}

      <div className="min-h-0 flex flex-1 flex-col overflow-y-auto pr-0.5">
        {visibleSections.map(({ section, items }, index) => {
          const title = section.title
          if (title === undefined) {
            return (
              <div key="pinned" className={index > 0 ? 'mt-3 border-t border-line pt-3' : undefined}>
                <NavItemList items={items} onNavigate={onNavigate} />
              </div>
            )
          }

          const id = sectionId(title)
          const panelId = `${id}-panel`
          const isOpen = openSection === title
          const hasActiveChild = items.some((item) => isPathMatch(location.pathname, item.path))

          return (
            <section
              key={title}
              className={index > 0 ? 'mt-2.5 border-t border-line pt-2.5' : undefined}
            >
              <button
                type="button"
                id={id}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenSection((current) => (current === title ? null : title))}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left text-[11px] font-bold uppercase tracking-[0.06em] transition-colors',
                  isOpen || hasActiveChild
                    ? 'bg-soft text-ink'
                    : 'text-ink-soft hover:bg-soft/70 hover:text-ink',
                )}
              >
                <span className="truncate">{title}</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-150',
                    isOpen && 'rotate-180 text-primary',
                  )}
                >
                  <path d="M5 7.5l5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>

              {isOpen ? (
                <div id={panelId} role="region" aria-labelledby={id} className="mt-1.5">
                  <NavItemList items={items} onNavigate={onNavigate} />
                </div>
              ) : null}
            </section>
          )
        })}
      </div>
    </nav>
  )
}

function NavItemList({
  items,
  onNavigate,
}: {
  items: NavSection['items']
  onNavigate?: () => void
}) {
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item) => (
        <li key={item.path} className={item.danger ? 'mt-1.5 border-t border-line pt-1.5' : undefined}>
          <NavItemLink item={item} onNavigate={onNavigate} />
        </li>
      ))}
    </ul>
  )
}

function NavItemLink({
  item,
  onNavigate,
}: {
  item: NavSection['items'][number]
  onNavigate?: () => void
}) {
  const { handleLinkClick } = useGuardedNavigate()
  return (
    <NavLink
      to={item.path}
      onClick={(event) => handleLinkClick(event, item.path, onNavigate)}
      end={item.path === '/'}
      className={({ isActive }) =>
        cn(
          'group flex min-h-9 items-center gap-3 rounded-[11px] px-2.5 py-2 text-[12px] font-medium leading-tight tracking-[-0.01em] transition-colors',
          isActive
            ? // A99: menu aktif lembut; aksen biru bold ada di nama produk.
              'bg-primary-soft text-ink'
            : item.danger
              ? 'text-danger hover:bg-danger/10'
              : 'text-ink hover:bg-primary/10',
        )
      }
    >
      {({ isActive }) => (
        <>
          <NavIcon
            name={item.icon}
            className={cn(
              'transition-colors',
              isActive
                ? 'text-primary'
                : item.danger
                  ? 'text-danger'
                  : 'text-ink-soft group-hover:text-ink',
            )}
          />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
        </>
      )}
    </NavLink>
  )
}
