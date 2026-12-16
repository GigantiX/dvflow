import { useEffect, useRef, useState } from 'react'
import {
  CTA_DEFAULT_ACCENT_COLOR,
  CTA_DEFAULT_BUTTON_TEXT,
  CTA_DEFAULT_HEADING,
  CTA_WIDGET_STATIC_CSS,
  normalizeCtaAccentColor,
  normalizeCtaTemplateKey,
  normalizeCtaThemeMode,
  pickCtaButtonTextColor,
  type CtaSessionStatus,
  type CtaTemplateKey,
  type CtaThemeMode,
} from '@dvflow/shared'

export type CtaPreviewSession = {
  title: string
  date_label?: string | null
  time_label?: string | null
  location?: string | null
  subtitle?: string | null
  badge_text?: string | null
  button_text?: string | null
  status: CtaSessionStatus
}

export type CtaLivePreviewProps = {
  heading: string
  subheading?: string | null
  defaultButtonText?: string
  accentColor?: string
  templateKey: CtaTemplateKey
  themeMode: CtaThemeMode
  sessions: CtaPreviewSession[]
  showViewportToggle?: boolean
  defaultViewport?: 'mobile' | 'full'
}

function createEl(tag: string, attrs: Record<string, string> | null, text?: string): HTMLElement {
  const node = document.createElement(tag)
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v)
    }
  }
  if (text !== undefined) node.textContent = text
  return node
}

function buildInfoRows(session: CtaPreviewSession): Array<{ ico: string; text: string }> {
  const rows: Array<{ ico: string; text: string }> = []
  const date = (session.date_label ?? '').trim()
  const time = (session.time_label ?? '').trim()
  const loc = (session.location ?? '').trim()
  if (date) rows.push({ ico: '📅', text: date })
  if (time) rows.push({ ico: '⏰', text: time })
  if (loc) rows.push({ ico: '📍', text: loc })
  if (rows.length === 0 && session.subtitle) {
    const parts = session.subtitle
      .split('•')
      .map((p) => p.trim())
      .filter(Boolean)
    parts.forEach((part, idx) => rows.push({ ico: idx === 0 ? '⏰' : '📍', text: part }))
  }
  return rows
}

/**
 * Live Preview CTA Section yang merender 100% identik dengan `embed.js` publik
 * menggunakan Shadow DOM + `CTA_WIDGET_STATIC_CSS` murni (tanpa Tailwind).
 */
export function CtaLivePreview({
  heading,
  subheading,
  defaultButtonText = CTA_DEFAULT_BUTTON_TEXT,
  accentColor = CTA_DEFAULT_ACCENT_COLOR,
  templateKey,
  themeMode,
  sessions,
  showViewportToggle = true,
  defaultViewport = 'mobile',
}: CtaLivePreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState<'mobile' | 'full'>(defaultViewport)

  const safeTpl = normalizeCtaTemplateKey(templateKey)
  const safeTheme = normalizeCtaThemeMode(themeMode)
  const safeAccent = normalizeCtaAccentColor(accentColor, CTA_DEFAULT_ACCENT_COLOR)
  const btnFg = pickCtaButtonTextColor(safeAccent)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const rootNode: ParentNode =
      typeof host.attachShadow === 'function' ? host.shadowRoot || host.attachShadow({ mode: 'open' }) : host
    rootNode.textContent = ''

    rootNode.appendChild(createEl('style', null, CTA_WIDGET_STATIC_CSS))

    const tplClass =
      safeTpl === 'ticket-pass'
        ? 'dv-tpl-ticket'
        : safeTpl === 'milestone'
          ? 'dv-tpl-milestone'
          : 'dv-tpl-card'

    const section = createEl('section', {
      class: `dv-cta-root ${tplClass}`,
      'data-theme': safeTheme,
      style: `--dv-cta-btn-bg:${safeAccent};--dv-cta-btn-fg:${btnFg};`,
    })

    const head = createEl('div', { class: 'dv-cta-head' })
    head.appendChild(createEl('h2', null, heading.trim() || CTA_DEFAULT_HEADING))
    if (subheading && subheading.trim() !== '') {
      head.appendChild(createEl('p', null, subheading.trim()))
    }
    section.appendChild(head)

    const visibleSessions = sessions.filter((s) => s.status !== 'hidden')
    if (visibleSessions.length === 0) {
      section.appendChild(createEl('div', { class: 'dv-empty' }, 'Saat ini belum ada jadwal yang dibuka.'))
    } else {
      const list = createEl('div', { class: 'dv-cta-list' })
      for (const s of visibleSessions) {
        const isSold = s.status === 'sold_out'
        const rows = buildInfoRows(s)
        const titleText = s.title.trim() || 'Judul Jadwal (Belum Diisi)'
        const badgeLabel = isSold ? 'SOLD OUT' : (s.badge_text ?? '').trim()
        const buttonLabel = ((s.button_text ?? '').trim() || defaultButtonText || CTA_DEFAULT_BUTTON_TEXT) + ' →'

        const buildStack = (cls: string) => {
          if (rows.length === 0) return null
          const box = createEl('div', { class: cls })
          for (const r of rows) {
            const row = createEl('div', { class: 'dv-row' })
            row.appendChild(createEl('span', { class: 'dv-row-ico', 'aria-hidden': 'true' }, r.ico))
            row.appendChild(createEl('span', null, r.text))
            box.appendChild(row)
          }
          return box
        }

        const appendBadgeAndBtn = (parent: HTMLElement) => {
          if (badgeLabel) {
            const wrap = createEl('div', { class: 'dv-badge-wrap' })
            wrap.appendChild(createEl('span', { class: isSold ? 'dv-badge is-sold' : 'dv-badge' }, badgeLabel))
            parent.appendChild(wrap)
          }
          if (isSold) {
            parent.appendChild(createEl('span', { class: 'dv-btn is-sold', 'aria-disabled': 'true' }, 'Kuota Penuh'))
          } else {
            parent.appendChild(createEl('button', { type: 'button', class: 'dv-btn' }, buttonLabel))
          }
        }

        if (safeTpl === 'ticket-pass') {
          const ticket = createEl('article', { class: isSold ? 'dv-ticket is-sold' : 'dv-ticket' })
          const top = createEl('div', { class: 'dv-ticket-top' })
          top.appendChild(createEl('h3', { class: 'dv-title' }, titleText))
          const stack = buildStack('dv-stack')
          if (stack) top.appendChild(stack)
          ticket.appendChild(top)
          ticket.appendChild(createEl('div', { class: 'dv-ticket-tear', 'aria-hidden': 'true' }))
          const bottom = createEl('div', { class: 'dv-ticket-bottom' })
          appendBadgeAndBtn(bottom)
          ticket.appendChild(bottom)
          list.appendChild(ticket)
        } else if (safeTpl === 'milestone') {
          const item = createEl('div', { class: isSold ? 'dv-ms-item is-sold' : 'dv-ms-item' })
          const rail = createEl('div', { class: 'dv-ms-rail', 'aria-hidden': 'true' })
          rail.appendChild(createEl('span', { class: 'dv-ms-dot' }))
          rail.appendChild(createEl('span', { class: 'dv-ms-line' }))
          item.appendChild(rail)
          const body = createEl('div', { class: 'dv-ms-body' })
          body.appendChild(createEl('h3', { class: 'dv-title' }, titleText))
          const stack = buildStack('dv-ms-stack')
          if (stack) body.appendChild(stack)
          const action = createEl('div', { class: 'dv-action' })
          appendBadgeAndBtn(action)
          body.appendChild(action)
          item.appendChild(body)
          list.appendChild(item)
        } else {
          const card = createEl('article', { class: isSold ? 'dv-item is-sold' : 'dv-item' })
          card.appendChild(createEl('h3', { class: 'dv-title' }, titleText))
          const stack = buildStack('dv-stack')
          if (stack) card.appendChild(stack)
          const action = createEl('div', { class: 'dv-action' })
          appendBadgeAndBtn(action)
          card.appendChild(action)
          list.appendChild(card)
        }
      }
      section.appendChild(list)
    }

    rootNode.appendChild(section)
  }, [heading, subheading, defaultButtonText, safeAccent, btnFg, safeTpl, safeTheme, sessions])

  return (
    <div className="flex flex-col gap-2">
      {showViewportToggle ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
            Live Preview Hasil di LP (CSS Statis)
          </span>
          <div className="inline-flex rounded-sm border border-line bg-soft p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`rounded-xs px-2.5 py-1 font-semibold transition-colors ${
                viewport === 'mobile' ? 'bg-card text-ink shadow-xs' : 'text-ink-soft hover:text-ink'
              }`}
            >
              HP (390px)
            </button>
            <button
              type="button"
              onClick={() => setViewport('full')}
              className={`rounded-xs px-2.5 py-1 font-semibold transition-colors ${
                viewport === 'full' ? 'bg-card text-ink shadow-xs' : 'text-ink-soft hover:text-ink'
              }`}
            >
              Lebar Penuh
            </button>
          </div>
        </div>
      ) : null}

      <div
        className={`flex justify-center rounded-xl border border-line p-3 ${
          safeTheme === 'dark' ? 'bg-[#020617]' : 'bg-[#e2e8f0]/70'
        }`}
      >
        <div className={viewport === 'mobile' ? 'w-full max-w-[390px]' : 'w-full'}>
          <div ref={hostRef} data-testid="cta-live-preview-host" />
        </div>
      </div>
    </div>
  )
}
