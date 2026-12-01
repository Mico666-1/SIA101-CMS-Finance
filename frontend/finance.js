/* ==========================================================
   IDSC Finance (standalone). Student view only.
   Open finance.html. Screens (the URL after # picks one):
     #/          Finance menu (three buttons)
     #/balance   tuition balance dashboard
     #/history   payment history
     #/proof     submit proof of payment

   1) Helpers  2) Student & data  3) Finance screens  4) Router  5) Events
   ========================================================== */

/* Where "Back to Modules" goes. Change this to the portal's Modules page. */
const PORTAL_URL = '../index.html#/modules';

/* Live Render backend origin (no trailing slash) */
const RENDER_BACKEND_URL = 'https://your-backend-service.onrender.com';

/* ---------- 1) Helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = (iso) => String(iso || '').split('-').map(Number); // [year, month, day]
const fmtShort = (iso) => {
  const [y, m, d] = parts(iso);
  if (!y || !m || !d) return String(iso || '—');
  return `${MONTHS_SHORT[m - 1] || ''} ${d}, ${y}`;
};
const fmtLong = (iso) => {
  const [y, m, d] = parts(iso);
  if (!y || !m || !d) return String(iso || '—');
  return `${MONTHS_LONG[m - 1] || ''} ${d}, ${y}`;
};

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('idsc:' + key); return v ? JSON.parse(v) : fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('idsc:' + key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  },
};

let toastTimer;
function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

const tag = (label, cls) => `<span class="tag ${cls}">${label}</span>`;

/* ---------- 2) Student & data ---------- */
/* Runtime API origin from window.__API_BASE__, <meta name="api-base">, or Render backend */
const API_BASE = (
  window.__API_BASE__ ||
  $('meta[name="api-base"]')?.getAttribute('content') ||
  RENDER_BACKEND_URL ||
  ''
).replace(/\/+$/, '');

const apiUrl = (endpoint) => `${API_BASE}${endpoint}`;

const settings = store.get('settings', {});
let student = { name: settings.name || '' };

/* Light/dark follows the portal setting, or the device when none is saved */
const dark = settings.theme ? settings.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
document.documentElement.dataset.theme = dark ? 'dark' : 'light';

/* ---------- States (empty, success, red field errors) ---------- */
const stateCard = ({ ico, tone = '', title, text = '', actions = '' }) => `
  <div class="state-card" role="status">
    <span class="state-ico ${tone}">${ico}</span>
    <h2>${title}</h2>
    ${text ? `<p>${text}</p>` : ''}
    ${actions ? `<div class="state-actions">${actions}</div>` : ''}
  </div>`;

/* Pop-up (success) */
const modal = document.createElement('dialog');
modal.className = 'dlg state-dlg';
document.body.append(modal);

function showSuccess(title, text = '', href = '') {
  modal.innerHTML = stateCard({
    ico: icon('check-circle'), tone: 'ok', title, text,
    actions: `<button type="button" class="btn btn-sm" data-modal="close"${href ? ` data-href="${href}"` : ''}>Continue</button>`,
  });
  modal.showModal();
}

modal.addEventListener('click', (e) => {
  if (e.target === modal) { modal.close(); return; }
  const el = e.target.closest('[data-modal]');
  if (!el) return;
  modal.close();
  if (el.dataset.href) location.hash = el.dataset.href;
});

const msgSlot = '<small class="field-msg" role="alert"></small>';

/* Red validation messages under form fields */
function setFieldError(id, message) {
  const input = $('#' + id);
  if (!input) return;
  const box = input.closest('.input');
  const slot = box?.parentElement?.querySelector('.field-msg');
  if (box) box.classList.toggle('invalid', Boolean(message));
  input.setAttribute('aria-invalid', String(Boolean(message)));
  if (slot) slot.textContent = message ? '*' + message : '';
}

/* errors = { fieldId: 'message' or '' }. Returns true if any field is wrong. */
function showErrors(errors) {
  const ids = Object.keys(errors);
  ids.forEach((id) => setFieldError(id, errors[id]));
  const first = ids.find((id) => errors[id]);
  if (first) $('#' + first)?.focus();
  return Boolean(first);
}

/* ---------- 3) Finance screens ---------- */
const finBack = () => `<a class="back" href="#/">${icon('arrow-left')} Back to Finance</a>`;

/* The Finance menu: three buttons, one per screen */
function homeView() {
  const items = [
    ['View tuition balance', '#/balance'],
    ['Payment history', '#/history'],
    ['Submit proof of payment', '#/proof'],
  ];
  return `
    <a class="back" href="${PORTAL_URL}">${icon('arrow-left')} Back to Modules</a>
    <div class="detail">
      <div class="mod-head">
        <span class="module-ico">${icon('dollar')}</span>
        <div><h1 class="page-title">Finance</h1><p class="sub">Tuition &amp; payments</p></div>
      </div>
      <div class="mod-actions">
        ${items.map(([label, href]) => `<a class="card mod-action" href="${href}"><span>${label}</span>${icon('arrow-right')}</a>`).join('')}
      </div>
    </div>`;
}

const peso = (n, d = 2) => {
  const num = Number(n);
  const safe = Number.isFinite(num) ? num : 0;
  return '₱' + safe.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
};
const pesoK = (n) => {
  const num = Number(n);
  const safe = Number.isFinite(num) ? num : 0;
  return safe >= 1000 ? '₱' + (safe / 1000) + 'K' : '₱' + safe;
};
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const daysUntil = (iso) => {
  const [y, m, d] = parts(iso);
  if (!y || !m || !d) return 0;
  const t = new Date();
  return Math.round((new Date(y, m - 1, d) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000);
};

let finance = {
  term: '',
  fees: [],
  due: [],
  payments: [],
};

const TERM_MONTHS = [
  { key: '2026-06', label: 'Jun' }, { key: '2026-07', label: 'Jul' }, { key: '2026-08', label: 'Aug' },
  { key: '2026-09', label: 'Sep' }, { key: '2026-10', label: 'Oct' }, { key: '2026-11', label: 'Nov' },
  { key: '2026-12', label: 'Dec' },
];
const FEE_COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
let financeFilter = 'all';

const allPayments = () => [...(finance.payments || [])]
  .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.id || '').localeCompare(String(a.id || '')));

function financeTotals() {
  const pays = allPayments();
  const fees = Array.isArray(finance.fees) ? finance.fees : [];
  const total = fees.reduce((s, f) => s + (Number(f.amount) || 0), 0);
  const sum = (status) => pays.filter((p) => p.status === status).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const paid = sum('Paid');
  return {
    pays,
    total,
    paid,
    pending: sum('Pending'),
    balance: Math.max(total - paid, 0),
    pct: total > 0 ? Math.round((paid / total) * 100) : 0,
  };
}

/* running total of verified payments, month by month (up to the current month) */
function paymentSeries(pays) {
  const paid = pays.filter((p) => p.status === 'Paid');
  const lastPay = paid.reduce((m, p) => {
    const ym = String(p.date || '').slice(0, 7);
    return ym > m ? ym : m;
  }, '');
  const lastKey = [todayISO().slice(0, 7), lastPay].sort().pop();
  let lastIdx = 0;
  TERM_MONTHS.forEach((m, i) => { if (m.key <= lastKey) lastIdx = i; });
  let cum = paid.filter((p) => String(p.date || '').slice(0, 7) < TERM_MONTHS[0].key)
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  return TERM_MONTHS.slice(0, lastIdx + 1).map((m) => {
    const inMonth = paid.filter((p) => String(p.date || '').slice(0, 7) === m.key)
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    cum += inMonth;
    return { ...m, inMonth, cum };
  });
}

/* ---- the one shared hover tooltip (built with textContent, never innerHTML) ---- */
const tipEl = document.createElement('div');
tipEl.className = 'viz-tip';
tipEl.setAttribute('role', 'tooltip');
tipEl.hidden = true;
document.body.append(tipEl);

function showTip(title, rows, x, y) {
  tipEl.replaceChildren();
  const head = document.createElement('div');
  head.className = 'tip-title';
  head.textContent = title;
  tipEl.append(head);
  rows.forEach((r) => {
    const row = document.createElement('div');
    row.className = 'tip-row';
    const key = document.createElement('i');
    key.style.background = r.color || 'transparent';
    row.append(key);
    const value = document.createElement('strong');
    value.textContent = r.value;
    const label = document.createElement('span');
    label.textContent = r.label;
    row.append(value, label);
    tipEl.append(row);
  });
  tipEl.hidden = false;
  const w = tipEl.offsetWidth;
  const h = tipEl.offsetHeight;
  tipEl.style.left = Math.min(Math.max(x - w / 2, 8), window.innerWidth - w - 8) + 'px';
  tipEl.style.top = Math.max(y - h - 14, 8) + 'px';
}
function hideTip() { tipEl.hidden = true; }

/* ---- area chart: payments added up over the term ---- */
const CH = { W: 640, H: 260, l: 56, r: 30, t: 22, b: 34 };
const chX = (i) => CH.l + (i * (CH.W - CH.l - CH.r)) / (TERM_MONTHS.length - 1);
const chY = (v, total) => {
  const denom = total > 0 ? total : 1;
  const val = Number.isFinite(Number(v)) ? Number(v) : 0;
  return CH.H - CH.b - (val / denom) * (CH.H - CH.t - CH.b);
};

function chartSVG(series, total) {
  const { W, H, l, r, b } = CH;
  if (!Array.isArray(series) || series.length === 0) {
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="No payment progress data available"></svg>`;
  }
  const safeTotal = total > 0 ? total : 1;
  const last = series[series.length - 1];
  const pts = series.map((p, i) => `${chX(i).toFixed(1)},${chY(p.cum, safeTotal).toFixed(1)}`);
  const base = chY(0, safeTotal).toFixed(1);
  const ticks = [0, 1, 2, 3].map((k) => ((total > 0 ? total : 0) * k) / 3);
  const endY = chY(last.cum, safeTotal);
  const labelBelow = endY < CH.t + 16;
  return `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Payments added up over the term: ${peso(last.cum, 0)} paid of ${peso(total, 0)} total tuition">
      ${ticks.map((v) => `<line class="ch-grid${v === 0 ? ' ch-base' : ''}" x1="${l}" x2="${W - r}" y1="${chY(v, safeTotal)}" y2="${chY(v, safeTotal)}"/>
        <text class="ch-tick" x="${l - 10}" y="${chY(v, safeTotal) + 4}" text-anchor="end">${pesoK(v)}</text>`).join('')}
      <text class="ch-note" x="${l}" y="${CH.t - 8}">Total tuition ${peso(total, 0)}</text>
      ${TERM_MONTHS.map((m, i) => `<text class="ch-tick${i >= series.length ? ' ch-future' : ''}" x="${chX(i)}" y="${H - b + 22}" text-anchor="middle">${m.label}</text>`).join('')}
      <path class="ch-area" d="M${chX(0)},${base} L${pts.join(' L')} L${chX(series.length - 1)},${base} Z"/>
      <polyline class="ch-line" points="${pts.join(' ')}"/>
      <line id="chX" class="ch-cross" x1="0" x2="0" y1="${CH.t}" y2="${H - b}" style="display:none"/>
      <circle id="chDot" class="ch-dot" r="5" cx="0" cy="0" style="display:none"/>
      <circle class="ch-dot" r="5" cx="${chX(series.length - 1)}" cy="${endY}"/>
      <text class="ch-end" x="${chX(series.length - 1) - 10}" y="${labelBelow ? endY + 22 : endY - 12}" text-anchor="end">${peso(last.cum, 0)} paid</text>
    </svg>`;
}

function initChart() {
  const wrap = $('#chartWrap');
  if (!wrap) return;
  const t = financeTotals();
  const series = paymentSeries(t.pays);
  if (!series.length) return;
  const svg = $('svg', wrap);
  const cross = $('#chX');
  const dot = $('#chDot');
  if (!svg || !cross || !dot) return;
  const safeTotal = t.total > 0 ? t.total : 1;
  const step = (CH.W - CH.l - CH.r) / (TERM_MONTHS.length - 1);
  let idx = series.length - 1;

  function show(i) {
    idx = i;
    const p = series[i];
    const sx = chX(i);
    const sy = chY(p.cum, safeTotal);
    cross.setAttribute('x1', sx); cross.setAttribute('x2', sx); cross.style.display = '';
    dot.setAttribute('cx', sx); dot.setAttribute('cy', sy); dot.style.display = '';
    const box = svg.getBoundingClientRect();
    if (!box.width || !box.height) return;
    showTip(`${p.label} 2026`, [
      { value: peso(p.cum, 0), label: 'Total paid so far', color: 'var(--viz-line)' },
      { value: peso(p.inMonth, 0), label: 'Paid this month' },
    ], box.left + (sx * box.width) / CH.W, box.top + (sy * box.height) / CH.H);
  }
  function hide() { cross.style.display = 'none'; dot.style.display = 'none'; hideTip(); }

  wrap.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    if (!box.width) return;
    const sx = ((e.clientX - box.left) * CH.W) / box.width;
    show(Math.min(Math.max(Math.round((sx - CH.l) / step), 0), series.length - 1));
  });
  wrap.addEventListener('pointerleave', hide);
  wrap.addEventListener('focus', () => show(series.length - 1));
  wrap.addEventListener('blur', hide);
  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(Math.max(idx - 1, 0)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); show(Math.min(idx + 1, series.length - 1)); }
  });

  /* fee breakdown bar: each part shows its amount on hover or keyboard focus */
  $$('.seg').forEach((seg) => {
    const fee = (finance.fees || [])[Number(seg.dataset.fee)];
    if (!fee || !t.total) return;
    const share = Math.round(((Number(fee.amount) || 0) / t.total) * 100);
    const open = (x, y) => showTip(fee.name, [{ value: peso(fee.amount, 0), label: `${share}% of tuition`, color: FEE_COLORS[Number(seg.dataset.fee)] }], x, y);
    seg.addEventListener('pointermove', (e) => open(e.clientX, e.clientY));
    seg.addEventListener('pointerleave', hideTip);
    seg.addEventListener('focus', () => { const b = seg.getBoundingClientRect(); open(b.left + b.width / 2, b.top); });
    seg.addEventListener('blur', hideTip);
  });
}

/* ---- the three screens ---- */

function balanceView() {
  const t = financeTotals();
  const series = paymentSeries(t.pays);
  const dues = Array.isArray(finance.due) ? finance.due : [];
  const fees = Array.isArray(finance.fees) ? finance.fees : [];
  const next = dues.find((d) => daysUntil(d.date) >= 0) || dues[dues.length - 1];
  const left = next ? daysUntil(next.date) : 0;
  const lastPaid = t.pays.find((p) => p.status === 'Paid');
  const dueLine = !next ? 'No scheduled payment due.'
    : t.balance === 0 ? 'Your tuition is fully paid. Thank you!'
    : left >= 0 ? `Next payment ${peso(next.amount, 0)} is due ${fmtLong(next.date)}`
    : `A payment of ${peso(next.amount, 0)} was due ${fmtLong(next.date)}`;

  const stats = [
    { label: 'Total tuition', value: peso(t.total, 0), ico: 'cap', pill: String(finance.term || '').split(' · ')[0] || 'Term', tone: '' },
    { label: 'Amount paid', value: peso(t.paid, 0), ico: 'check-circle', pill: `${t.pct}% paid`, tone: 'good' },
    { label: 'Balance', value: peso(t.balance, 0), ico: 'dollar', pill: t.balance ? `${100 - t.pct}% left` : 'All clear', tone: t.balance ? 'warn' : 'good' },
    { label: 'Next due', value: t.balance && next ? fmtShort(next.date).replace(/, \d{4}$/, '') : '—',
      ico: 'calendar', pill: !t.balance || !next ? 'No dues' : left >= 0 ? `${left} day${left === 1 ? '' : 's'} left` : 'Overdue', tone: !t.balance || !next ? 'good' : left >= 0 ? '' : 'bad' },
  ];

  const glance = [
    ['user', 'Student', student.name || 'Student'],
    ['calendar', 'Term', finance.term || '—'],
    ['dollar', 'Last payment', lastPaid ? `${peso(lastPaid.amount, 0)} · ${fmtShort(lastPaid.date)}` : 'None yet'],
    ['alert-square', 'Pending verification', t.pending ? peso(t.pending, 0) : 'None'],
  ];

  return `
    ${finBack()}
    <h1 class="page-title">Tuition Balance</h1>
    <p class="sub">${esc(finance.term)}</p>

    <div class="fin-top">
      <section class="fin-hero">
        <p class="fin-kicker">Outstanding balance</p>
        <p class="fin-amount">${peso(t.balance)}</p>
        <p class="fin-due">${dueLine}</p>
        <div class="meter" role="img" aria-label="${t.pct}% of tuition paid"><span style="width:${t.pct}%"></span></div>
        <p class="meter-note"><strong>${peso(t.paid, 0)}</strong> paid of ${peso(t.total, 0)} (${t.pct}%)</p>
        <div class="fin-actions">
          <a class="btn btn-sm btn-light" href="#/proof">Submit proof of payment</a>
          <a class="btn btn-sm btn-ghost" href="#/history">Payment history</a>
        </div>
      </section>

      <section class="card fin-card glance">
        <h2>Account summary</h2>
        <p class="sub">Your tuition account</p>
        <ul>${glance.map(([ico, label, value]) => `
          <li><span class="g-ico">${icon(ico)}</span><span class="g-label">${label}</span><strong>${esc(value)}</strong></li>`).join('')}
        </ul>
      </section>
    </div>

    <div class="fin-stats">${stats.map((s) => `
      <div class="card stat">
        <div class="stat-top"><span class="stat-label">${s.label}</span><span class="stat-ico">${icon(s.ico)}</span></div>
        <p class="stat-value">${s.value}</p>
        <span class="pill ${s.tone}">${s.pill}</span>
      </div>`).join('')}
    </div>

    <div class="fin-charts">
      <section class="card fin-card">
        <div class="fin-card-head">
          <div><h2>Payment progress</h2><p class="sub">Payments added up over the term</p></div>
          <div class="seg-toggle" role="group" aria-label="Show as">
            <button type="button" data-action="chart-view" data-mode="chart" aria-pressed="true">Chart</button>
            <button type="button" data-action="chart-view" data-mode="table" aria-pressed="false">Table</button>
          </div>
        </div>
        <div class="chart-wrap" id="chartWrap" tabindex="0" aria-label="Payment progress chart. Use the left and right arrow keys to read each month.">${chartSVG(series, t.total)}</div>
        <div id="chartTable" class="chart-table" hidden>
          <table>
            <thead><tr><th scope="col">Month</th><th scope="col">Paid this month</th><th scope="col">Total paid</th></tr></thead>
            <tbody>${series.map((p) => `<tr><th scope="row">${p.label} 2026</th><td>${peso(p.inMonth, 0)}</td><td>${peso(p.cum, 0)}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </section>

      <div class="fin-side">
      <section class="card fin-card">
        <h2>Fee breakdown</h2>
        <p class="sub">Total assessed ${peso(t.total, 0)}</p>
        <div class="segbar" role="img" aria-label="Fee breakdown: ${fees.map((f) => `${f.name} ${peso(f.amount, 0)}`).join(', ')}">
          ${fees.map((f, i) => `<span class="seg" tabindex="0" data-fee="${i}" style="flex:${Number(f.amount) || 0};background:${FEE_COLORS[i % FEE_COLORS.length]}" aria-label="${f.name} ${peso(f.amount, 0)}, ${t.total ? Math.round(((Number(f.amount) || 0) / t.total) * 100) : 0}%"></span>`).join('')}
        </div>
        <ul class="fee-list">${fees.map((f, i) => `
          <li><i class="sw" style="background:${FEE_COLORS[i % FEE_COLORS.length]}"></i><span class="fee-name">${esc(f.name)}</span><span class="fee-amt">${peso(f.amount, 0)}</span><span class="fee-pc">${t.total ? Math.round(((Number(f.amount) || 0) / t.total) * 100) : 0}%</span></li>`).join('')}
        </ul>
      </section>

      <section class="card fin-card">
      <h2>Upcoming dues</h2>
      <p class="sub">Your payment schedule</p>
      <ul class="due-list">${dues.map((d) => {
        const n = daysUntil(d.date);
        return `<li><span class="due-date">${icon('calendar')}${fmtLong(d.date)}</span><span class="due-name">${esc(d.label)}</span><strong>${peso(d.amount, 0)}</strong>
          <span class="pill ${n < 0 ? 'bad' : n <= 14 ? 'warn' : ''}">${n < 0 ? 'Overdue' : n === 0 ? 'Due today' : `${n} day${n === 1 ? '' : 's'} left`}</span></li>`;
      }).join('')}</ul>
      </section>
      </div>
    </div>`;
}

const payRow = (p) => `
  <div class="pay-row">
    <div class="pay-desc"><strong>${esc(p.desc || '')}</strong><small>${esc(p.ref || '')}<span class="only-phone"> · ${fmtShort(p.date)} · ${esc(p.method || '')}</span></small></div>
    <span class="pay-date">${fmtShort(p.date)}</span>
    <span class="pay-method">${esc(p.method || '')}</span>
    <span class="pay-amt">${peso(p.amount)}</span>
    <span class="pay-status">${tag(String(p.status || '').toUpperCase(), String(p.status || '').toLowerCase())}</span>
  </div>`;

function historyView() {
  return `
    ${finBack()}
    <h1 class="page-title">Payment History</h1>
    <p class="sub">Payments you have made and submitted for ${esc(finance.term)}.</p>
    <div class="chips" role="group" aria-label="Filter payments">
      ${['all', 'paid', 'pending'].map((k) => `<button type="button" class="chip" data-fstatus="${k}" aria-pressed="${k === financeFilter}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}
    </div>
    <section class="card fin-card pay-card">
      <div class="pay-row head" aria-hidden="true"><span>Payment</span><span>Date</span><span>Method</span><span>Amount</span><span>Status</span></div>
      <div id="payList" aria-live="polite"></div>
    </section>`;
}

function renderHistory() {
  const box = $('#payList');
  if (!box) return;
  const rows = financeTotals().pays.filter((p) => financeFilter === 'all' || String(p.status || '').toLowerCase() === financeFilter);
  box.innerHTML = rows.length ? rows.map(payRow).join('') : stateCard({
    ico: icon('file'), title: 'No payments found.', text: 'Payments you submit will show up here.',
    actions: '<a class="btn btn-sm" href="#/proof">Submit proof of payment</a>',
  });
}

function proofView() {
  const { balance, pending } = financeTotals();
  const owed = Math.max(balance - pending, 0);
  return `
    ${finBack()}
    <h1 class="page-title">Submit Proof of Payment</h1>
    <p class="sub">Paid already? Upload your receipt and we will verify it.</p>
    <div class="proof-grid">
      <section class="card fin-card">
        <form id="proofForm" novalidate>
          <label class="field"><span>Amount paid</span>
            <div class="input"><b class="prefix">₱</b><input id="pfAmount" inputmode="decimal" autocomplete="off" placeholder="0.00"></div>${msgSlot}</label>
          <label class="field"><span>Payment method</span>
            <div class="input"><select id="pfMethod">
              <option value="">Choose a method</option>
              <option>GCash</option><option>Bank transfer</option><option>Over the counter</option><option>Other</option>
            </select></div>${msgSlot}</label>
          <label class="field"><span>Reference number</span>
            <div class="input"><input id="pfRef" autocomplete="off" placeholder="As shown on your receipt"></div>${msgSlot}</label>
          <label class="field"><span>Date of payment</span>
            <div class="input"><input id="pfDate" type="date" max="${todayISO()}" value="${todayISO()}"></div>${msgSlot}</label>
          <label class="field"><span>Receipt (photo or PDF, up to 5 MB)</span>
            <div class="input file-input">${icon('file')}<input id="pfFile" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"></div>${msgSlot}</label>
          <div id="pfPreview" class="file-preview"></div>
          <button class="btn btn-block" type="submit">Submit proof</button>
        </form>
      </section>
      <aside class="card fin-card how">
        <h2>How it works</h2>
        <ol>
          <li>Pay through GCash, bank transfer, or at the cashier’s office.</li>
          <li>Keep your receipt and note the reference number.</li>
          <li>Fill in this form and upload the receipt.</li>
          <li>We verify it in 1–2 business days and update your balance.</li>
        </ol>
        <p class="sub">Balance you can still pay: <strong>${peso(owed)}</strong>${pending ? ` (${peso(pending)} is waiting for verification)` : ''}</p>
      </aside>
    </div>`;
}

/* ---------- 4) Router (the URL after # decides the screen) ---------- */
const view = $('#view');
const screens = { '': homeView, balance: balanceView, history: historyView, proof: proofView };

function route() {
  if (!view) return;
  const page = location.hash.replace(/^#\/?/, '');
  if (!(page in screens)) { location.replace('#/'); return; }

  view.innerHTML = screens[page]();
  hideTip();
  if (page === 'balance') initChart();
  if (page === 'history') renderHistory();

  window.scrollTo(0, 0);
}

/* ---------- 5) Events ---------- */
view?.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-fstatus]');
  if (chip) {
    financeFilter = chip.dataset.fstatus;
    $$('[data-fstatus]').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    renderHistory();
    return;
  }
  const el = e.target.closest('[data-action="chart-view"]');
  if (el) {
    const table = el.dataset.mode === 'table';
    $('#chartWrap').hidden = table;
    $('#chartTable').hidden = !table;
    $$('[data-action="chart-view"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    hideTip();
  }
});

view?.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'pfFile') {
    const box = $('#pfPreview');
    const file = t.files[0];
    if (box) {
      box.replaceChildren();
      if (file && file.type.startsWith('image/')) {
        const img = document.createElement('img');
        img.src = URL.createObjectURL(file);
        img.alt = 'Receipt preview';
        box.append(img);
      } else if (file) {
        box.textContent = file.name;
      }
    }
  }
  if (t.closest('.input.invalid')) setFieldError(t.id, '');
});

view?.addEventListener('input', (e) => {
  if (e.target.closest('.input.invalid')) setFieldError(e.target.id, '');
});

view?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id !== 'proofForm') return;

  const amountRaw = $('#pfAmount').value.replace(/,/g, '').trim();
  const amount = parseFloat(amountRaw);
  const method = $('#pfMethod').value;
  const ref = $('#pfRef').value.trim();
  const date = $('#pfDate').value;
  const file = $('#pfFile').files[0];
  const { balance, pending } = financeTotals();
  const owed = Math.max(balance - pending, 0);
  const okTypes = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];

  if (showErrors({
    pfAmount: !amountRaw ? 'Enter the amount you paid.'
      : !/^\d+(\.\d{1,2})?$/.test(amountRaw) || !(amount > 0) ? 'Enter a valid amount.'
      : amount > owed + 0.001 ? `Amount can’t be more than the balance you still owe (${peso(owed)}).` : '',
    pfMethod: method ? '' : 'Choose a payment method.',
    pfRef: /^[\w-]{6,}$/.test(ref) ? '' : 'Enter the reference number on your receipt (6 or more letters or numbers).',
    pfDate: !date ? 'Choose the payment date.' : date > todayISO() ? 'The date can’t be in the future.' : '',
    pfFile: !file ? 'Upload a photo or PDF of your receipt.'
      : !okTypes.includes(file.type) ? 'Only images (JPG, PNG, WebP) or PDF files are allowed.'
      : file.size > 5 * 1024 * 1024 ? 'The file is too large (5 MB maximum).' : '',
  })) return;

  const formData = new FormData();
  formData.append('amount', amount);
  formData.append('method', method);
  formData.append('ref', ref);
  formData.append('date', date);
  formData.append('receipt', file);

  try {
    const res = await fetch(apiUrl('/api/finance/proofs'), {
      method: 'POST',
      body: formData,
    });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }

    if (!res.ok) {
      toast(data.error || `Could not submit proof of payment (${res.status}).`);
      return;
    }

    const created = data.payment || data;
    finance.payments.unshift(created);
    showSuccess('Payment Proof Submitted', 'We will verify your payment within 1–2 business days.', '#/history');
  } catch (err) {
    console.error(err);
    toast('Network error while submitting proof.');
  }
});

async function loadFinanceData() {
  try {
    const [finRes, payRes] = await Promise.all([
      fetch(apiUrl('/api/finance')),
      fetch(apiUrl('/api/finance/payments')),
    ]);

    if (!finRes.ok || !payRes.ok) {
      throw new Error(`Failed to load finance records (${finRes.status}/${payRes.status}).`);
    }

    const finData = await finRes.json();
    const payData = await payRes.json();

    if (finData.student) {
      student = finData.student;
    }
    const rawFin = finData.finance || finData;
    finance = {
      term: rawFin.term || '',
      fees: Array.isArray(rawFin.fees) ? rawFin.fees : [],
      due: Array.isArray(rawFin.due) ? rawFin.due : [],
      payments: Array.isArray(payData.payments)
        ? payData.payments
        : Array.isArray(payData)
          ? payData
          : [],
    };
  } catch (err) {
    console.error(err);
    toast('Unable to connect to the finance server.');
  }
}

/* Start */
async function init() {
  await loadFinanceData();
  const userLabel = $('#userLabel');
  if (userLabel) {
    userLabel.textContent = (student.name || 'Student').trim().split(/\s+/)[0] || 'Student';
  }
  window.addEventListener('hashchange', route);
  route();
}

init();