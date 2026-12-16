/**
 * Katalog 3 template visual CTA Section + Pure Static CSS terisolasi (Shadow DOM).
 *
 * Dipakai bersama oleh:
 *   1. `buildCtaEmbedScriptSource()` -> `https://lp.divination.my.id/cta/embed.js`
 *      (aman ditempel di Scalev, OrderOnline, Berdu, WordPress, Wix, maupun HTML custom — 0 Tailwind, 0 font eksternal).
 *   2. `CtaLivePreview.tsx` di dashboard -> 100% WYSIWYG identik dengan hasil di LP.
 */

export type CtaTemplateKey = 'card-clean' | 'ticket-pass' | 'milestone'
export type CtaThemeMode = 'light' | 'dark'

export const CTA_DEFAULT_TEMPLATE_KEY: CtaTemplateKey = 'card-clean'
export const CTA_DEFAULT_THEME_MODE: CtaThemeMode = 'light'

export type CtaTemplateMeta = {
  key: CtaTemplateKey
  name: string
  tagline: string
  description: string
}

export const CTA_TEMPLATES: readonly CtaTemplateMeta[] = [
  {
    key: 'card-clean',
    name: 'Modern Pass',
    tagline: 'Rata Kiri • Kotak',
    description:
      'Kontainer kotak modern dengan info rata kiri (Judul, Tanggal, Jam, Lokasi), badge di atas tombol, dan tombol CTA penuh.',
  },
  {
    key: 'ticket-pass',
    name: 'Ticket Pass',
    tagline: 'Rata Tengah • Kupon',
    description:
      'Kontainer gaya kupon tiket dengan sobekan dashed, seluruh detail rata tengah, dan tombol CTA penuh di bawah sobekan.',
  },
  {
    key: 'milestone',
    name: 'Milestone',
    tagline: 'Timeline Terbuka • Tanpa Kotak',
    description:
      'Linimasa vertikal terbuka tanpa kontainer kotak kaku — titik & garis milestone di kiri, detail mengalir bersih rata kiri.',
  },
] as const

const VALID_TEMPLATES = new Set<string>(CTA_TEMPLATES.map((t) => t.key))

export function normalizeCtaTemplateKey(
  input: string | null | undefined,
  fallback: CtaTemplateKey = CTA_DEFAULT_TEMPLATE_KEY,
): CtaTemplateKey {
  const clean = (input ?? '').trim().toLowerCase()
  return VALID_TEMPLATES.has(clean) ? (clean as CtaTemplateKey) : fallback
}

export function normalizeCtaThemeMode(
  input: string | null | undefined,
  fallback: CtaThemeMode = CTA_DEFAULT_THEME_MODE,
): CtaThemeMode {
  const clean = (input ?? '').trim().toLowerCase()
  return clean === 'dark' || clean === 'light' ? clean : fallback
}

export function getCtaTemplateLabel(key: CtaTemplateKey): string {
  return CTA_TEMPLATES.find((t) => t.key === key)?.name ?? 'Modern Pass'
}

/** Hitung warna teks kontras tinggi (#0f172a atau #ffffff) untuk warna tombol hex. */
export function pickCtaButtonTextColor(hex: string): '#0f172a' | '#ffffff' {
  const clean = hex.replace('#', '').trim()
  let full = clean
  if (clean.length === 3) {
    full = `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
  }
  if (!/^[0-9a-f]{6}$/i.test(full)) return '#ffffff'
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  const yiq = (r * 299 + g * 587 + b * 114) / 1000
  return yiq >= 165 ? '#0f172a' : '#ffffff'
}

/**
 * Pure Static CSS untuk seluruh 3 template CTA Section (`card-clean`, `ticket-pass`, `milestone`)
 * serta Light/Dark Mode. Ditempel ke dalam Shadow DOM agar 100% terisolasi dari CSS LP luar.
 */
export const CTA_WIDGET_STATIC_CSS = `
:host {
  all: initial;
  display: block;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after { box-sizing: border-box; }
.dv-cta-root {
  --dv-cta-btn-bg: #16a34a;
  --dv-cta-btn-fg: #ffffff;
  --dv-bg: #eef2f6;
  --dv-card-bg: #ffffff;
  --dv-card-border: #cbd5e1;
  --dv-card-shadow: 0 4px 16px rgba(15, 23, 42, 0.07);
  --dv-divider: #cbd5e1;
  --dv-ink: #0f172a;
  --dv-ink-2: #1e293b;
  --dv-muted: #475569;
  --dv-meta-bg: #f8fafc;
  --dv-meta-border: #e2e8f0;
  --dv-badge-bg: #fef3c7;
  --dv-badge-border: #f59e0b;
  --dv-badge-fg: #92400e;
  --dv-sold-bg: #f8fafc;
  --dv-sold-badge-bg: #fee2e2;
  --dv-sold-badge-border: #fca5a5;
  --dv-sold-badge-fg: #b91c1c;
  --dv-sold-btn-bg: #cbd5e1;
  --dv-sold-btn-fg: #475569;
  color: var(--dv-ink);
  background: var(--dv-bg);
  border-radius: 16px;
  padding: 24px 16px 28px;
  max-width: 640px;
  margin: 0 auto;
  line-height: 1.45;
}
.dv-cta-root[data-theme="dark"] {
  --dv-bg: #0b1120;
  --dv-card-bg: #162033;
  --dv-card-border: #334155;
  --dv-card-shadow: 0 8px 22px rgba(0, 0, 0, 0.36);
  --dv-divider: #334155;
  --dv-ink: #ffffff;
  --dv-ink-2: #f1f5f9;
  --dv-muted: #cbd5e1;
  --dv-meta-bg: #0f172a;
  --dv-meta-border: #273549;
  --dv-badge-bg: rgba(245, 158, 11, 0.18);
  --dv-badge-border: rgba(251, 191, 36, 0.55);
  --dv-badge-fg: #fde68a;
  --dv-sold-bg: #111827;
  --dv-sold-badge-bg: rgba(239, 68, 68, 0.2);
  --dv-sold-badge-border: rgba(248, 113, 113, 0.55);
  --dv-sold-badge-fg: #fca5a5;
  --dv-sold-btn-bg: #334155;
  --dv-sold-btn-fg: #cbd5e1;
}
.dv-cta-head { text-align: center; margin-bottom: 22px; }
.dv-cta-head h2 {
  margin: 0; font-size: 20px; font-weight: 800; color: var(--dv-ink);
  letter-spacing: -0.01em; line-height: 1.28;
}
.dv-cta-head p {
  margin: 6px 0 0; font-size: 13.5px; color: var(--dv-muted); line-height: 1.45;
}
.dv-cta-list { display: flex; flex-direction: column; gap: 24px; }
.dv-empty {
  text-align: center; padding: 22px 16px; border-radius: 12px;
  background: var(--dv-card-bg); border: 1px dashed var(--dv-card-border);
  color: var(--dv-muted); font-size: 13.5px; font-weight: 600;
}
.dv-badge-wrap { margin-bottom: 9px; }
.dv-badge {
  display: inline-flex; align-items: center;
  font-size: 12px; font-weight: 700; padding: 4px 11px; border-radius: 999px;
  background: var(--dv-badge-bg); border: 1px solid var(--dv-badge-border); color: var(--dv-badge-fg);
  white-space: nowrap;
}
.dv-badge.is-sold {
  background: var(--dv-sold-badge-bg); border-color: var(--dv-sold-badge-border); color: var(--dv-sold-badge-fg);
}
.dv-title {
  margin: 0; font-size: 18px; font-weight: 800; color: var(--dv-ink); line-height: 1.3;
}
.dv-stack {
  margin-top: 12px; padding: 12px 14px; border-radius: 11px;
  background: var(--dv-meta-bg); border: 1px solid var(--dv-meta-border);
  display: flex; flex-direction: column; gap: 7px;
}
.dv-row {
  font-size: 14px; font-weight: 600; color: var(--dv-ink-2); line-height: 1.42;
  display: flex; align-items: flex-start; gap: 8px;
}
.dv-row-ico { flex-shrink: 0; width: 18px; text-align: center; }
.dv-btn {
  display: flex; width: 100%; align-items: center; justify-content: center; gap: 8px;
  min-height: 48px; padding: 12px 18px; border-radius: 11px; border: 0;
  font-size: 15px; font-weight: 800; text-decoration: none; cursor: pointer;
  color: var(--dv-cta-btn-fg); background: var(--dv-cta-btn-bg);
  box-shadow: 0 6px 14px rgba(15, 23, 42, 0.16);
  transition: transform 0.12s ease, filter 0.12s ease;
}
.dv-btn:hover { filter: brightness(0.95); }
.dv-btn:active { transform: translateY(1px); }
.dv-btn.is-sold {
  background: var(--dv-sold-btn-bg); color: var(--dv-sold-btn-fg);
  box-shadow: none; cursor: not-allowed; pointer-events: none;
}

/* 1. Modern Pass (card-clean, rata kiri) */
.dv-tpl-card .dv-item {
  background: var(--dv-card-bg); border: 1.5px solid var(--dv-card-border);
  border-radius: 16px; padding: 18px; box-shadow: var(--dv-card-shadow); text-align: left;
}
.dv-tpl-card .dv-item.is-sold { background: var(--dv-sold-bg); border-style: dashed; opacity: 0.78; }
.dv-tpl-card .dv-badge-wrap { text-align: left; }
.dv-tpl-card .dv-action { margin-top: 15px; }

/* 2. Ticket Pass (ticket-pass, rata tengah, kupon) */
.dv-tpl-ticket .dv-ticket {
  background: var(--dv-card-bg); border: 1.5px solid var(--dv-card-border);
  border-radius: 16px; box-shadow: var(--dv-card-shadow); overflow: hidden; text-align: center;
}
.dv-tpl-ticket .dv-ticket.is-sold { background: var(--dv-sold-bg); opacity: 0.78; }
.dv-tpl-ticket .dv-ticket-top {
  padding: 18px 18px 16px; display: flex; flex-direction: column; align-items: center;
}
.dv-tpl-ticket .dv-stack { width: 100%; align-items: center; text-align: center; }
.dv-tpl-ticket .dv-row { justify-content: center; text-align: center; }
.dv-tpl-ticket .dv-ticket-tear {
  position: relative; border-top: 2px dashed var(--dv-divider); margin: 0 12px; height: 1px;
}
.dv-tpl-ticket .dv-ticket-tear::before,
.dv-tpl-ticket .dv-ticket-tear::after {
  content: ""; position: absolute; top: -10px; width: 18px; height: 18px;
  border-radius: 999px; background: var(--dv-bg); border: 1.5px solid var(--dv-card-border);
}
.dv-tpl-ticket .dv-ticket-tear::before { left: -22px; }
.dv-tpl-ticket .dv-ticket-tear::after { right: -22px; }
.dv-tpl-ticket .dv-ticket-bottom { padding: 15px 18px 18px; }
.dv-tpl-ticket .dv-badge-wrap { margin-bottom: 10px; text-align: center; }

/* 3. Milestone (milestone, timeline terbuka tanpa kotak kaku, rata kiri) */
.dv-tpl-milestone .dv-cta-list { gap: 0; }
.dv-tpl-milestone .dv-ms-item {
  position: relative; display: flex; align-items: stretch; gap: 14px; padding-bottom: 24px;
}
.dv-tpl-milestone .dv-ms-item:last-child { padding-bottom: 0; }
.dv-tpl-milestone .dv-ms-rail {
  position: relative; width: 22px; flex-shrink: 0; display: flex; flex-direction: column; align-items: center;
}
.dv-tpl-milestone .dv-ms-dot {
  position: relative; z-index: 1; margin-top: 5px; width: 16px; height: 16px; border-radius: 999px;
  background: var(--dv-bg); border: 4px solid var(--dv-ink); box-shadow: 0 0 0 3px var(--dv-bg);
}
.dv-tpl-milestone .dv-ms-item.is-sold .dv-ms-dot { border-color: var(--dv-sold-btn-bg); }
.dv-tpl-milestone .dv-ms-line {
  position: absolute; top: 21px; bottom: -5px; left: 50%; width: 2px;
  transform: translateX(-50%); background: var(--dv-divider);
}
.dv-tpl-milestone .dv-ms-item:last-child .dv-ms-line { display: none; }
.dv-tpl-milestone .dv-ms-body {
  flex: 1; min-width: 0; text-align: left; padding-bottom: 20px; border-bottom: 1px dashed var(--dv-divider);
}
.dv-tpl-milestone .dv-ms-item:last-child .dv-ms-body { padding-bottom: 0; border-bottom: 0; }
.dv-tpl-milestone .dv-ms-item.is-sold .dv-ms-body { opacity: 0.72; }
.dv-tpl-milestone .dv-ms-stack { margin-top: 8px; display: flex; flex-direction: column; gap: 5px; }
.dv-tpl-milestone .dv-badge-wrap { text-align: left; }
.dv-tpl-milestone .dv-action { margin-top: 14px; }
`.trim()

/**
 * Menghasilkan skrip statis `cta/embed.js` (~6 KB, 0 dependency, 0 Tailwind, Shadow DOM terisolasi)
 * yang di-deploy ke `https://lp.divination.my.id/cta/embed.js`.
 * Aman ditempel di Scalev, OrderOnline, Berdu, WordPress, Wix, maupun HTML custom.
 */
export function buildCtaEmbedScriptSource(mediaBaseUrl = 'https://cdn.divination.my.id'): string {
  const base = mediaBaseUrl.replace(/\/+$/, '')
  return `(() => {
  const MEDIA_BASE = ${JSON.stringify(base)};
  const STATIC_CSS = ${JSON.stringify(CTA_WIDGET_STATIC_CSS)};
  const TRACK_PREFIXES = ['utm_', 'fbclid', 'ttclid', 'gclid', 'msclkid'];
  const OO_UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id'];

  function decodeSafe(value) {
    if (!value) return '';
    try {
      return decodeURIComponent(String(value).replace(/%(?![0-9a-fA-F]{2})/g, '%25'));
    } catch {
      return String(value);
    }
  }

  function cleanTrackVal(value) {
    if (!value) return '';
    return String(value).replace(/[&<>";\\r\\n]/g, '').trim();
  }

  function getQueryParam(name) {
    try {
      const want = String(name).toLowerCase();
      const sp = new URLSearchParams(window.location.search);
      for (const [k, v] of sp.entries()) {
        if (k.toLowerCase() === want && v) return cleanTrackVal(decodeSafe(v));
      }
    } catch {}
    return '';
  }

  function getCookieVal(name) {
    try {
      const target = name + '=';
      const parts = (document.cookie || '').split(';');
      for (let i = 0; i < parts.length; i += 1) {
        const c = parts[i].trim();
        if (c.indexOf(target) === 0) {
          return cleanTrackVal(decodeSafe(c.slice(target.length)));
        }
      }
    } catch {}
    return '';
  }

  function collectOrderOnlineParams() {
    const out = {};
    const fbclid = getQueryParam('fbclid');
    if (fbclid) out.fbclid = fbclid;

    const fbp = getCookieVal('_fbp') || getCookieVal('fbp') || getQueryParam('fbp');
    if (fbp) out.fbp = fbp;

    let fbc = getCookieVal('_fbc') || getCookieVal('fbc') || getQueryParam('fbc');
    if (!fbc && fbclid) {
      fbc = 'fb.1.' + Date.now() + '.' + fbclid;
    }
    if (fbc) out.fbc = fbc;

    for (let i = 0; i < OO_UTM_KEYS.length; i += 1) {
      const k = OO_UTM_KEYS[i];
      const v = getQueryParam(k);
      if (v) out[k] = v;
    }
    return out;
  }

  function buildOrderOnlineUrl(targetUrl) {
    try {
      const dest = new URL(targetUrl, window.location.href);
      const params = collectOrderOnlineParams();
      const keys = Object.keys(params);
      for (let i = 0; i < keys.length; i += 1) {
        dest.searchParams.set(keys[i], params[keys[i]]);
      }
      return dest.toString();
    } catch {
      return targetUrl;
    }
  }

  function forwardParams(targetUrl) {
    try {
      const pageParams = new URLSearchParams(window.location.search);
      if (!pageParams.toString()) return targetUrl;
      const dest = new URL(targetUrl);
      pageParams.forEach((val, key) => {
        const low = key.toLowerCase();
        const shouldPass = TRACK_PREFIXES.some((p) => (p.endsWith('_') ? low.startsWith(p) : low === p));
        if (shouldPass && !dest.searchParams.has(key)) dest.searchParams.set(key, val);
      });
      return dest.toString();
    } catch {
      return targetUrl;
    }
  }

  function contrastText(hex) {
    let clean = String(hex || '').replace('#', '').trim();
    if (clean.length === 3) clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    if (!/^[0-9a-f]{6}$/i.test(clean)) return '#ffffff';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 >= 165 ? '#0f172a' : '#ffffff';
  }

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function buildInfoRows(session) {
    const rows = [];
    if (session.date_label) rows.push({ ico: '📅', text: session.date_label });
    if (session.time_label) rows.push({ ico: '⏰', text: session.time_label });
    if (session.location) rows.push({ ico: '📍', text: session.location });
    if (rows.length === 0 && session.subtitle) {
      const parts = String(session.subtitle).split('•').map((p) => p.trim()).filter(Boolean);
      parts.forEach((part, idx) => rows.push({ ico: idx === 0 ? '⏰' : '📍', text: part }));
    }
    return rows;
  }

  function appendBadge(container, session, isSold) {
    const label = isSold ? 'SOLD OUT' : (session.badge_text || '').trim();
    if (!label) return;
    const wrap = el('div', { class: 'dv-badge-wrap' });
    wrap.appendChild(el('span', { class: isSold ? 'dv-badge is-sold' : 'dv-badge' }, label));
    container.appendChild(wrap);
  }

  function appendButton(container, session, isSold, batchKey) {
    if (isSold) {
      container.appendChild(el('span', { class: 'dv-btn is-sold', 'aria-disabled': 'true' }, 'Kuota Penuh'));
    } else {
      const isOo = session.is_orderonline === true;
      const label = (session.button_text || 'Daftar Sekarang').trim() + ' →';
      const initialHref = isOo ? buildOrderOnlineUrl(session.checkout_url) : forwardParams(session.checkout_url);
      const attrs = {
        class: isOo ? 'dv-btn oo-link' : 'dv-btn',
        href: initialHref,
      };
      if (isOo) attrs['data-oo-link'] = 'true';
      const link = el('a', attrs, label);

      if (isOo) {
        const syncOoHref = () => {
          const next = buildOrderOnlineUrl(session.checkout_url);
          if (next) link.setAttribute('href', next);
        };
        link.addEventListener('pointerdown', syncOoHref, { passive: true });
        link.addEventListener('touchstart', syncOoHref, { passive: true });
        link.addEventListener('auxclick', syncOoHref, { passive: true });
        link.addEventListener('contextmenu', syncOoHref, { passive: true });
        window.setTimeout(syncOoHref, 300);
        window.setTimeout(syncOoHref, 1200);
      }

      link.addEventListener('click', () => {
        if (isOo) {
          const next = buildOrderOnlineUrl(session.checkout_url);
          if (next) link.setAttribute('href', next);
        }
        try {
          window.dispatchEvent(new CustomEvent('dv-cta-click', { detail: { batchKey: batchKey || '', sessionId: session.id || '', checkoutUrl: link.getAttribute('href') || session.checkout_url || '', isOrderOnline: isOo } }));
        } catch {}
      });
      container.appendChild(link);
    }
  }

  function buildStackNode(rows, className) {
    if (rows.length === 0) return null;
    const box = el('div', { class: className });
    for (const r of rows) {
      const row = el('div', { class: 'dv-row' });
      row.appendChild(el('span', { class: 'dv-row-ico', 'aria-hidden': 'true' }, r.ico));
      row.appendChild(el('span', null, r.text));
      box.appendChild(row);
    }
    return box;
  }

  function renderWidget(host, data) {
    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    shadow.textContent = '';

    const accent = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(data.accent_color || '') ? data.accent_color : '#16a34a';
    const btnFg = contrastText(accent);
    const tpl = data.template_key === 'ticket-pass' || data.template_key === 'milestone' ? data.template_key : 'card-clean';
    const theme = data.theme_mode === 'dark' ? 'dark' : 'light';
    const tplClass = tpl === 'ticket-pass' ? 'dv-tpl-ticket' : tpl === 'milestone' ? 'dv-tpl-milestone' : 'dv-tpl-card';

    shadow.appendChild(el('style', null, STATIC_CSS));

    const root = el('section', {
      class: 'dv-cta-root ' + tplClass,
      'data-theme': theme,
      style: '--dv-cta-btn-bg:' + accent + ';--dv-cta-btn-fg:' + btnFg + ';',
    });

    const head = el('div', { class: 'dv-cta-head' });
    head.appendChild(el('h2', null, data.heading || 'Pilih Jadwal yang Tersedia'));
    if (data.subheading) head.appendChild(el('p', null, data.subheading));
    root.appendChild(head);

    const sessions = Array.isArray(data.sessions) ? data.sessions : [];
    if (sessions.length === 0) {
      root.appendChild(el('div', { class: 'dv-empty' }, 'Saat ini belum ada jadwal yang dibuka.'));
    } else {
      const list = el('div', { class: 'dv-cta-list' });
      for (const s of sessions) {
        const isSold = s.status === 'sold_out';
        const rows = buildInfoRows(s);

        if (tpl === 'ticket-pass') {
          const ticket = el('article', { class: isSold ? 'dv-ticket is-sold' : 'dv-ticket' });
          const top = el('div', { class: 'dv-ticket-top' });
          top.appendChild(el('h3', { class: 'dv-title' }, s.title));
          const stack = buildStackNode(rows, 'dv-stack');
          if (stack) top.appendChild(stack);
          ticket.appendChild(top);
          ticket.appendChild(el('div', { class: 'dv-ticket-tear', 'aria-hidden': 'true' }));
          const bottom = el('div', { class: 'dv-ticket-bottom' });
          appendBadge(bottom, s, isSold);
          appendButton(bottom, s, isSold, data.batch_key);
          ticket.appendChild(bottom);
          list.appendChild(ticket);
        } else if (tpl === 'milestone') {
          const item = el('div', { class: isSold ? 'dv-ms-item is-sold' : 'dv-ms-item' });
          const rail = el('div', { class: 'dv-ms-rail', 'aria-hidden': 'true' });
          rail.appendChild(el('span', { class: 'dv-ms-dot' }));
          rail.appendChild(el('span', { class: 'dv-ms-line' }));
          item.appendChild(rail);
          const body = el('div', { class: 'dv-ms-body' });
          body.appendChild(el('h3', { class: 'dv-title' }, s.title));
          const stack = buildStackNode(rows, 'dv-ms-stack');
          if (stack) body.appendChild(stack);
          const action = el('div', { class: 'dv-action' });
          appendBadge(action, s, isSold);
          appendButton(action, s, isSold, data.batch_key);
          body.appendChild(action);
          item.appendChild(body);
          list.appendChild(item);
        } else {
          const card = el('article', { class: isSold ? 'dv-item is-sold' : 'dv-item' });
          card.appendChild(el('h3', { class: 'dv-title' }, s.title));
          const stack = buildStackNode(rows, 'dv-stack');
          if (stack) card.appendChild(stack);
          const action = el('div', { class: 'dv-action' });
          appendBadge(action, s, isSold);
          appendButton(action, s, isSold, data.batch_key);
          card.appendChild(action);
          list.appendChild(card);
        }
      }
      root.appendChild(list);
    }

    shadow.appendChild(root);

    if (host.getAttribute('data-dv-sticky') === 'true' && sessions.some((s) => s.status === 'open')) {
      mountSticky(host, accent, btnFg);
    }
  }

  function mountSticky(targetHost, accent, btnFg) {
    if (document.getElementById('dv-cta-sticky-bar')) return;
    const bar = el('div', { id: 'dv-cta-sticky-bar' });
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));background:rgba(255,255,255,0.96);border-top:1px solid #e2e8f0;box-shadow:0 -4px 16px rgba(15,23,42,0.08);display:flex;justify-content:center;';
    const btn = el('button', { type: 'button' }, 'Pilih Jadwal Sekarang');
    btn.style.cssText = 'width:100%;max-width:480px;padding:12px 18px;border:0;border-radius:10px;font-family:system-ui,sans-serif;font-size:15px;font-weight:800;color:' + btnFg + ';cursor:pointer;background:' + accent + ';';
    btn.addEventListener('click', () => targetHost.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    bar.appendChild(btn);
    document.body.appendChild(bar);
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        bar.style.display = visible ? 'none' : 'flex';
      }, { threshold: 0.15 });
      io.observe(targetHost);
    }
  }

  function boot() {
    const nodes = document.querySelectorAll('[data-dv-cta]');
    nodes.forEach((host) => {
      if (host.getAttribute('data-dv-cta-mounted') === '1') return;
      const key = (host.getAttribute('data-dv-cta') || '').trim();
      if (!key) return;
      host.setAttribute('data-dv-cta-mounted', '1');
      const src = host.getAttribute('data-dv-src') || (MEDIA_BASE + '/cta/' + encodeURIComponent(key) + '.json');
      fetch(src)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => { if (data) renderWidget(host, data); })
        .catch(() => {});
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
`
}
