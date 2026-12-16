(() => {
  const MEDIA_BASE = "https://media.divination.my.id";
  const TRACK_PREFIXES = ['utm_', 'fbclid', 'ttclid', 'gclid', 'msclkid'];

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

  function renderWidget(host, data) {
    const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
    shadow.textContent = '';
    const accent = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(data.accent_color || '') ? data.accent_color : '#2563eb';
    const style = el('style', null, `
      :host { display: block; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; }
      .wrap { padding: 20px 16px 28px; max-width: 640px; margin: 0 auto; box-sizing: border-box; }
      .head { text-align: center; margin-bottom: 16px; }
      .head h2 { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 800; color: #0f172a; }
      .head p { margin: 6px 0 0; font-size: 13px; color: #475569; line-height: 1.45; }
      .list { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 14px; padding: 14px 16px; box-shadow: 0 2px 10px rgba(15,23,42,0.04); }
      .card.sold { opacity: 0.68; background: #f8fafc; border-style: dashed; }
      .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
      .title { margin: 0; font-size: 15px; font-weight: 700; color: #0f172a; line-height: 1.35; }
      .badge { flex-shrink: 0; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 999px; background: #eff6ff; color: ${accent}; }
      .badge.sold { background: #fee2e2; color: #b91c1c; }
      .sub { margin: 4px 0 0; font-size: 13px; color: #475569; line-height: 1.4; }
      .price-row { display: flex; align-items: baseline; gap: 8px; margin-top: 8px; }
      .price { font-size: 16px; font-weight: 800; color: #0f172a; }
      .orig { font-size: 12px; color: #94a3b8; text-decoration: line-through; }
      .btn { display: block; width: 100%; margin-top: 12px; padding: 12px 16px; border-radius: 10px; text-align: center; text-decoration: none; font-size: 14px; font-weight: 700; color: #ffffff; background: ${accent}; box-sizing: border-box; transition: opacity .15s ease; }
      .btn:hover { opacity: 0.92; }
      .btn.sold { background: #cbd5e1; color: #475569; cursor: not-allowed; pointer-events: none; }
      .empty { text-align: center; padding: 20px; border-radius: 12px; background: #f8fafc; border: 1px solid #e2e8f0; color: #64748b; font-size: 13px; }
    `);
    shadow.appendChild(style);

    const wrap = el('section', { class: 'wrap' });
    const head = el('div', { class: 'head' });
    head.appendChild(el('h2', null, data.heading || 'Pilih Jadwal yang Tersedia'));
    if (data.subheading) head.appendChild(el('p', null, data.subheading));
    wrap.appendChild(head);

    const sessions = Array.isArray(data.sessions) ? data.sessions : [];
    if (sessions.length === 0) {
      wrap.appendChild(el('div', { class: 'empty' }, 'Saat ini belum ada jadwal yang dibuka.'));
    } else {
      const list = el('div', { class: 'list' });
      for (const s of sessions) {
        const isSold = s.status === 'sold_out';
        const card = el('article', { class: isSold ? 'card sold' : 'card' });
        const top = el('div', { class: 'top' });
        top.appendChild(el('h3', { class: 'title' }, s.title));
        if (isSold) {
          top.appendChild(el('span', { class: 'badge sold' }, 'SOLD OUT'));
        } else if (s.badge_text) {
          top.appendChild(el('span', { class: 'badge' }, s.badge_text));
        }
        card.appendChild(top);
        if (s.subtitle) card.appendChild(el('p', { class: 'sub' }, s.subtitle));
        if (s.price_label || s.original_price_label) {
          const pr = el('div', { class: 'price-row' });
          if (s.price_label) pr.appendChild(el('span', { class: 'price' }, s.price_label));
          if (s.original_price_label) pr.appendChild(el('span', { class: 'orig' }, s.original_price_label));
          card.appendChild(pr);
        }
        if (isSold) {
          card.appendChild(el('span', { class: 'btn sold', 'aria-disabled': 'true' }, 'Kuota Penuh (Sold Out)'));
        } else {
          card.appendChild(el('a', { class: 'btn', href: forwardParams(s.checkout_url) }, s.button_text || 'Daftar Sekarang'));
        }
        list.appendChild(card);
      }
      wrap.appendChild(list);
    }
    shadow.appendChild(wrap);

    if (host.getAttribute('data-dv-sticky') === 'true' && sessions.some((s) => s.status === 'open')) {
      mountSticky(host, accent);
    }
  }

  function mountSticky(targetHost, accent) {
    if (document.getElementById('dv-cta-sticky-bar')) return;
    const bar = el('div', { id: 'dv-cta-sticky-bar' });
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));background:rgba(255,255,255,0.96);border-top:1px solid #e2e8f0;box-shadow:0 -4px 16px rgba(15,23,42,0.08);display:flex;justify-content:center;';
    const btn = el('button', { type: 'button' }, 'Pilih Jadwal Sekarang');
    btn.style.cssText = 'width:100%;max-width:480px;padding:12px 18px;border:0;border-radius:10px;font-family:system-ui,sans-serif;font-size:15px;font-weight:700;color:#fff;cursor:pointer;background:' + accent + ';';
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
