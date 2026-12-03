import * as S from './store.js';
import { parseQuick, buildIndex } from './quick.js';

/* ---------- Утиліти ---------- */

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = S.fmt;

const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const MONTHS_SHORT = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
const dayFmt = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'long' });
const dateFmt = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });

const parseDate = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(y, m - 1, dd);
};
const fmtDate = (d) => dateFmt.format(parseDate(d)).replace(/\s*р\.$/, '');
const monthLabel = (m) => `${MONTHS[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
function shiftMonth(m, delta) {
  const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + delta, 1);
  return S.monthKey(d);
}
function dayLabel(d) {
  if (d === S.today()) return 'Сьогодні';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (d === S.isoDate(y)) return 'Вчора';
  const s = dayFmt.format(parseDate(d));
  return s[0].toUpperCase() + s.slice(1);
}
const byDateDesc = (a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0);

const ICONS = {
  wallet: '<path d="M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zm0 0V6a2 2 0 0 1 2-2h11"/><circle cx="16.5" cy="13.5" r="1.2"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  debts: '<path d="M7 7h13l-4-4M17 17H4l4 4"/>',
  chart: '<path d="M5 20V11M11 20V5M17 20v-6M3 20h18"/>',
  settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
};
const icon = (n) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

const view = $('#view');
const topbar = $('#topbar');
const tabbar = $('#tabbar');
const sheetRoot = $('#sheet-root');
const toastEl = $('#toast');

const EMPTY_FILTER = { account: '', category: '', tag: '', q: '' };
const ui = { month: S.monthKey(), filter: { ...EMPTY_FILTER }, persisted: null };

let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

async function commit(fn) {
  fn(S.state);
  try {
    await S.save();
  } catch (e) {
    console.error(e);
    toast('Не вдалося зберегти: ' + e.message);
  }
  render();
}

const maps = () => ({
  acc: new Map(S.state.accounts.map((a) => [a.id, a])),
  cat: new Map(S.state.categories.map((c) => [c.id, c])),
  debt: new Map(S.state.debts.map((d) => [d.id, d])),
});
const accIcon = (a) => S.ACCOUNT_TYPES[a?.type]?.icon ?? '💳';
const activeAccounts = () => S.state.accounts.filter((a) => !a.archived);
const radio = (f, name) => f.querySelector(`input[name="${name}"]:checked`)?.value ?? '';
function invalid(input, msg) {
  input.classList.add('err');
  input.focus();
  input.addEventListener('input', () => input.classList.remove('err'), { once: true });
  if (msg) toast(msg);
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------- Маршрутизація ---------- */

const VIEWS = { home: viewHome, txs: viewTxs, debts: viewDebts, reports: viewReports, settings: viewSettings };
const TITLES = { home: 'Огляд', txs: 'Операції', debts: 'Борги', reports: 'Звіти', settings: 'Налаштування' };
const TABS = [
  ['home', 'Огляд', 'wallet'],
  ['txs', 'Операції', 'list'],
  ['add'],
  ['debts', 'Борги', 'debts'],
  ['reports', 'Звіти', 'chart'],
];

const route = () => {
  const r = location.hash.slice(1);
  return VIEWS[r] ? r : 'home';
};
function go(r) {
  if (route() === r) render();
  else location.replace('#' + r);
}

function render() {
  const r = route();
  topbar.innerHTML = `<h1>${TITLES[r]}</h1>${
    r === 'settings'
      ? `<button class="icon-btn" data-act="go" data-to="home" aria-label="Закрити">✕</button>`
      : `<button class="icon-btn" data-act="go" data-to="settings" aria-label="Налаштування">${icon('settings')}</button>`
  }`;
  tabbar.innerHTML = TABS.map(([id, label, ic]) =>
    id === 'add'
      ? `<button class="fab" data-act="add-tx" aria-label="Додати операцію">${icon('plus')}</button>`
      : `<button class="tab ${r === id ? 'active' : ''}" data-act="go" data-to="${id}">${icon(ic)}<span>${label}</span></button>`,
  ).join('');
  view.innerHTML = VIEWS[r]();
  if (r === 'txs') renderTxList();
}

/* ---------- Спільні фрагменти ---------- */

const monthNav = () => `
  <div class="month-nav">
    <button class="icon-btn flat" data-act="month" data-d="-1" aria-label="Попередній місяць">${icon('left')}</button>
    <b>${monthLabel(ui.month)}</b>
    <button class="icon-btn flat" data-act="month" data-d="1" aria-label="Наступний місяць">${icon('right')}</button>
  </div>`;

function accountRow(a, bal) {
  const base = S.state.baseCurrency;
  let sub = S.ACCOUNT_TYPES[a.type]?.name ?? '';
  if (a.type === 'credit' && a.limit) sub += ` · доступно ${fmt(a.limit + bal, a.currency)}`;
  if (a.archived) sub += ' · в архіві';
  return `<button class="row" data-act="account" data-id="${a.id}">
    <span class="ico">${accIcon(a)}</span>
    <span class="grow"><span class="title">${esc(a.name)}</span><span class="sub">${esc(sub)}</span></span>
    <span class="amt ${bal < 0 ? 'neg' : ''}">${fmt(bal, a.currency)}${
      a.currency !== base ? `<small>≈ ${fmt(S.convert(bal, a.currency), base)}</small>` : ''
    }</span>
  </button>`;
}

function txRow(t, m) {
  const a = m.acc.get(t.accountId);
  const d = m.debt.get(t.debtId);
  const cur = a?.currency ?? d?.currency ?? S.state.baseCurrency;
  const c = m.cat.get(t.categoryId);
  let ico, title, cls = '', amt;
  switch (t.type) {
    case 'expense':
      ico = c?.icon ?? '📦';
      title = c?.name ?? 'Без категорії';
      cls = 'neg';
      amt = '−' + fmt(t.amount, cur);
      break;
    case 'income':
      ico = c?.icon ?? '💰';
      title = c?.name ?? 'Дохід';
      cls = 'pos';
      amt = '+' + fmt(t.amount, cur);
      break;
    case 'transfer': {
      const to = m.acc.get(t.toAccountId);
      ico = '⇄';
      title = 'Переказ';
      amt = fmt(t.amount, cur);
      if (to && to.currency !== cur) amt += `<small>→ ${fmt(t.toAmount ?? t.amount, to.currency)}</small>`;
      break;
    }
    case 'adjust':
      ico = '⚖️';
      title = 'Звірка балансу';
      cls = t.amount < 0 ? 'neg' : 'pos';
      amt = fmt(t.amount, cur, { sign: true });
      break;
    case 'debt': {
      ico = '🤝';
      title = `${S.debtActionLabel(d?.dir, t.debtAction)}: ${d?.person ?? '?'}`;
      if (t.accountId) {
        const out = S.debtMoneyOut(d?.dir, t.debtAction);
        cls = out ? 'neg' : 'pos';
        amt = (out ? '−' : '+') + fmt(t.amount, cur);
      } else amt = fmt(t.amount, cur);
      break;
    }
    default:
      ico = '❔';
      title = t.type;
      amt = fmt(t.amount, cur);
  }
  const accPart =
    t.type === 'transfer'
      ? `${a?.name ?? '?'} → ${m.acc.get(t.toAccountId)?.name ?? '?'}`
      : (a?.name ?? 'без руху коштів');
  const sub = [accPart, ...(t.tags || []).map((x) => '#' + x), t.note].filter(Boolean).join(' · ');
  return `<button class="row" data-act="edit-tx" data-id="${t.id}">
    <span class="ico">${ico}</span>
    <span class="grow"><span class="title">${esc(title)}</span><span class="sub">${esc(sub)}</span></span>
    <span class="amt ${cls}">${amt}</span>
  </button>`;
}

function catBars(entries, total, catMap, month, emptyText) {
  if (!entries.length) return `<p class="muted small">${emptyText}</p>`;
  const base = S.state.baseCurrency;
  const max = entries[0][1] || 1;
  return `<div class="bars">${entries
    .map(([id, v]) => {
      const c = catMap.get(id);
      const pct = total ? Math.round((v / total) * 100) : 0;
      return `<button class="bar-row" data-act="filter-cat" data-id="${id}" data-m="${month}">
        <span class="bar-label"><span>${c ? esc(`${c.icon} ${c.name}`) : 'Без категорії'}</span>
        <span>${fmt(v, base)} <span class="muted">${pct}%</span></span></span>
        <span class="bar"><i style="width:${(v / max) * 100}%"></i></span>
      </button>`;
    })
    .join('')}</div>`;
}

function accChips(list, name, sel) {
  const base = S.state.baseCurrency;
  return list
    .map(
      (a) => `<label class="chip"><input type="radio" name="${name}" value="${a.id}" ${a.id === sel ? 'checked' : ''}>
      <span>${accIcon(a)} ${esc(a.name)}${a.currency !== base ? ' · ' + esc(S.sym(a.currency)) : ''}</span></label>`,
    )
    .join('');
}

/* ---------- Екрани ---------- */

function viewHome() {
  const s = S.state;
  if (!s.accounts.length) {
    return `<div class="empty">
      <div class="empty-ico">👛</div>
      <h2>Почнімо з рахунків</h2>
      <p class="muted">Додай готівку, картки, накопичення — з поточними залишками.</p>
      <button class="btn primary" data-act="new-account">Додати рахунок</button>
      <p class="muted small">або <button class="link" data-act="import-json">віднови з резервної копії</button></p>
    </div>`;
  }
  const base = s.baseCurrency;
  const nw = S.netWorth();
  const bal = S.balances();
  const m = maps();
  const month = S.monthKey();
  const st = S.monthStats(month);
  const top = [...st.byCat].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const daysSinceBackup = s.lastBackup ? (Date.now() - parseDate(s.lastBackup)) / 864e5 : Infinity;
  const backupHint =
    s.txs.length >= 20 && daysSinceBackup > 30
      ? `<div class="hint">💾 Дані зберігаються лише на цьому телефоні. Давно не було резервної копії.
         <button class="link" data-act="export-json">Зберегти зараз</button></div>`
      : '';

  return `
    ${backupHint}
    <section class="card hero">
      <div class="muted small">Капітал</div>
      <div class="big ${nw.total < 0 ? 'neg' : ''}">${fmt(nw.total, base)}</div>
      <div class="hero-parts">
        <span>Рахунки <b>${fmt(nw.accounts, base)}</b></span>
        ${nw.lent ? `<span>Мені винні <b class="pos">${fmt(nw.lent, base)}</b></span>` : ''}
        ${nw.owe ? `<span>Я винен <b class="neg">${fmt(nw.owe, base)}</b></span>` : ''}
      </div>
    </section>
    <section class="card">
      <div class="card-head"><h3>Рахунки</h3><button class="link" data-act="new-account">+ Додати</button></div>
      <div class="list">${activeAccounts().map((a) => accountRow(a, bal[a.id])).join('')}</div>
    </section>
    <section class="card">
      <div class="card-head"><h3>${monthLabel(month)}</h3><button class="link" data-act="report-now">Звіт →</button></div>
      <div class="kpis">
        <div><div class="muted small">Витрати</div><div class="kpi neg">${fmt(st.expense, base)}</div></div>
        <div><div class="muted small">Доходи</div><div class="kpi pos">${fmt(st.income, base)}</div></div>
      </div>
      ${catBars(top, st.expense, m.cat, month, 'Цього місяця витрат ще немає. Натисни «+», щоб додати.')}
    </section>`;
}

function viewTxs() {
  const s = S.state;
  const f = ui.filter;
  const opt = (v, l, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`;
  const catOpts = (kind) =>
    s.categories.filter((c) => c.kind === kind).map((c) => opt(c.id, `${c.icon} ${c.name}`, f.category)).join('');
  return `${monthNav()}
    <div class="filters">
      <input type="search" placeholder="Пошук: коментар, #тег, категорія" data-filter="q" value="${esc(f.q)}" enterkeyhint="search">
      <select data-filter="account">${opt('', 'Усі рахунки', f.account)}${s.accounts.map((a) => opt(a.id, a.name, f.account)).join('')}</select>
      <select data-filter="category">${opt('', 'Усі категорії', f.category)}
        <optgroup label="Витрати">${catOpts('expense')}</optgroup>
        <optgroup label="Доходи">${catOpts('income')}</optgroup>
        ${opt('__none', 'Без категорії', f.category)}</select>
      <select data-filter="tag">${opt('', 'Усі теги', f.tag)}${S.allTags().map((t) => opt(t, '#' + t, f.tag)).join('')}</select>
    </div>
    <div id="txlist"></div>`;
}

function renderTxList() {
  const el = $('#txlist');
  if (!el) return;
  const s = S.state;
  const f = ui.filter;
  const m = maps();
  const q = f.q.trim().toLowerCase();
  const list = s.txs
    .filter((t) => {
      if (!t.date.startsWith(ui.month)) return false;
      if (f.account && t.accountId !== f.account && t.toAccountId !== f.account) return false;
      if (f.category === '__none') {
        if (!(t.type === 'expense' || t.type === 'income') || t.categoryId) return false;
      } else if (f.category && t.categoryId !== f.category) return false;
      if (f.tag && !(t.tags || []).includes(f.tag)) return false;
      if (q) {
        const hay = [
          t.note,
          ...(t.tags || []).map((x) => '#' + x),
          m.cat.get(t.categoryId)?.name,
          m.debt.get(t.debtId)?.person,
          m.acc.get(t.accountId)?.name,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort(byDateDesc);

  const filtered = f.account || f.category || f.tag || q;
  if (!list.length) {
    el.innerHTML = `<div class="empty compact"><p class="muted">${
      filtered ? 'Нічого не знайдено' : 'Цього місяця операцій ще немає'
    }</p>${filtered ? '<button class="btn" data-act="clear-filter">Скинути фільтри</button>' : ''}</div>`;
    return;
  }

  const base = s.baseCurrency;
  const inBase = (t) => S.convert(t.amount, m.acc.get(t.accountId)?.currency ?? base);
  let exp = 0;
  let inc = 0;
  const groups = new Map();
  for (const t of list) {
    if (t.type === 'expense') exp += inBase(t);
    else if (t.type === 'income') inc += inBase(t);
    if (!groups.has(t.date)) groups.set(t.date, []);
    groups.get(t.date).push(t);
  }
  el.innerHTML =
    `<div class="totals">
      <span>Витрати <b class="neg">${fmt(exp, base)}</b></span>
      <span>Доходи <b class="pos">${fmt(inc, base)}</b></span>
      ${filtered ? '<button class="link" data-act="clear-filter">Скинути фільтри</button>' : ''}
    </div>` +
    [...groups]
      .map(([d, items]) => {
        const dayExp = items.filter((t) => t.type === 'expense').reduce((x, t) => x + inBase(t), 0);
        return `<div class="day"><span>${dayLabel(d)}</span><span>${dayExp ? '−' + fmt(dayExp, base) : ''}</span></div>
          <div class="card list">${items.map((t) => txRow(t, m)).join('')}</div>`;
      })
      .join('');
}

function viewDebts() {
  const s = S.state;
  if (!s.debts.length) {
    return `<div class="empty">
      <div class="empty-ico">🤝</div>
      <h2>Боргів немає</h2>
      <p class="muted">Тут будуть гроші, які ти позичив або взяв у борг, з частковими поверненнями і термінами.</p>
      <button class="btn primary" data-act="new-debt">Записати борг</button>
    </div>`;
  }
  const base = s.baseCurrency;
  const info = S.debtInfo();
  const active = s.debts.filter((d) => info[d.id].balance > 0);
  const closed = s.debts.filter((d) => info[d.id].balance <= 0);
  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
  const sum = (arr) => arr.reduce((x, d) => x + S.convert(info[d.id].balance, d.currency), 0);
  const section = (title, arr, cls) =>
    arr.length
      ? `<section class="card">
          <div class="card-head"><h3>${title}</h3><b class="${cls}">${fmt(sum(arr), base)}</b></div>
          <div class="list">${arr.sort(byDue).map((d) => debtRow(d, info[d.id])).join('')}</div>
        </section>`
      : '';
  const lent = active.filter((d) => d.dir === 'lent');
  const owe = active.filter((d) => d.dir === 'owe');
  return `
    <button class="btn primary block" data-act="new-debt">+ Новий борг</button>
    ${section('Мені винні', lent, 'pos')}
    ${section('Я винен', owe, 'neg')}
    ${!active.length ? '<p class="muted center">Активних боргів немає 🎉</p>' : ''}
    ${
      closed.length
        ? `<details class="card"><summary>Закриті (${closed.length})</summary>
            <div class="list">${closed.map((d) => debtRow(d, info[d.id])).join('')}</div></details>`
        : ''
    }`;
}

function debtRow(d, i) {
  const overdue = i.balance > 0 && d.due && d.due < S.today();
  const due = d.due && i.balance > 0 ? (overdue ? '⚠️ прострочено, ' : 'до ') + fmtDate(d.due) : '';
  const sub = [due, d.note].filter(Boolean).join(' · ');
  const pct = i.total ? Math.min(100, Math.round((i.repaid / i.total) * 100)) : 0;
  return `<button class="row" data-act="debt" data-id="${d.id}">
    <span class="ico">${d.dir === 'lent' ? '↗️' : '↙️'}</span>
    <span class="grow">
      <span class="title">${esc(d.person)}</span>
      ${sub ? `<span class="sub ${overdue ? 'neg' : ''}">${esc(sub)}</span>` : ''}
      ${i.repaid && i.balance > 0 ? `<span class="progress"><i style="width:${pct}%"></i></span>` : ''}
    </span>
    <span class="amt">${fmt(i.balance > 0 ? i.balance : i.total, d.currency)}${
      i.repaid && i.balance > 0 ? `<small>з ${fmt(i.total, d.currency)}</small>` : ''
    }</span>
  </button>`;
}

function viewReports() {
  const s = S.state;
  const base = s.baseCurrency;
  const m = maps();
  const st = S.monthStats(ui.month);
  const [y, mm] = ui.month.split('-').map(Number);
  const isCur = ui.month === S.monthKey();
  const days = isCur ? new Date().getDate() : new Date(y, mm, 0).getDate();
  const sorted = (map) => [...map].sort((a, b) => b[1] - a[1]);
  const tags = sorted(st.byTag);
  const maxTag = tags[0]?.[1] || 1;

  const months = [];
  for (let i = 5; i >= 0; i--) months.push(shiftMonth(ui.month, -i));
  const trend = months.map((k) => ({ k, ...S.monthStats(k) }));
  const max = Math.max(1, ...trend.map((x) => Math.max(x.expense, x.income)));

  return `${monthNav()}
    <section class="card">
      <div class="kpis">
        <div><div class="muted small">Витрати</div><div class="kpi neg">${fmt(st.expense, base)}</div></div>
        <div><div class="muted small">Доходи</div><div class="kpi pos">${fmt(st.income, base)}</div></div>
        <div><div class="muted small">Різниця</div><div class="kpi">${fmt(st.income - st.expense, base, { sign: true })}</div></div>
      </div>
      <p class="muted small">У середньому ${fmt(Math.round(st.expense / days), base)} на день</p>
    </section>
    <section class="card"><h3>Витрати за категоріями</h3>
      ${catBars(sorted(st.byCat), st.expense, m.cat, ui.month, 'Витрат за цей місяць немає')}</section>
    ${
      tags.length
        ? `<section class="card"><h3>Витрати за тегами</h3><div class="bars">${tags
            .map(
              ([t, v]) => `<button class="bar-row" data-act="filter-tag" data-tag="${esc(t)}">
                <span class="bar-label"><span>#${esc(t)}</span><span>${fmt(v, base)}</span></span>
                <span class="bar"><i class="alt" style="width:${(v / maxTag) * 100}%"></i></span></button>`,
            )
            .join('')}</div></section>`
        : ''
    }
    ${
      st.income
        ? `<section class="card"><h3>Доходи</h3>${catBars(sorted(st.incByCat), st.income, m.cat, ui.month, '')}</section>`
        : ''
    }
    <section class="card">
      <div class="card-head"><h3>Останні 6 місяців</h3>
        <div class="legend"><span><i class="neg-bg"></i>витрати</span><span><i class="pos-bg"></i>доходи</span></div></div>
      <div class="trend">${trend
        .map(
          (x) => `<button class="col ${x.k === ui.month ? 'cur' : ''}" data-act="set-month" data-m="${x.k}"
            aria-label="${monthLabel(x.k)}: витрати ${fmt(x.expense, base)}, доходи ${fmt(x.income, base)}">
            <span class="pair"><i style="height:${(x.expense / max) * 100}%"></i><i class="inc" style="height:${(x.income / max) * 100}%"></i></span>
            <span class="lbl">${MONTHS_SHORT[+x.k.slice(5) - 1]}</span></button>`,
        )
        .join('')}</div>
    </section>`;
}

function viewSettings() {
  const s = S.state;
  const used = [...new Set([s.baseCurrency, ...s.accounts.map((a) => a.currency), ...s.debts.map((d) => d.currency)])].filter(
    (c) => c !== 'UAH',
  );
  const bal = S.balances();
  const catChips = (kind) =>
    s.categories
      .filter((c) => c.kind === kind)
      .map((c) => `<button class="chip-btn" data-act="edit-cat" data-id="${c.id}">${esc(c.icon)} ${esc(c.name)}</button>`)
      .join('');
  return `
    <section class="card">
      <h3>Валюта</h3>
      <label class="field"><span class="label">Основна валюта (для капіталу і звітів)</span>
        <select data-set="baseCurrency">${Object.keys(S.CURRENCIES)
          .map((c) => `<option ${c === s.baseCurrency ? 'selected' : ''}>${c}</option>`)
          .join('')}</select></label>
      <div class="card-head mt"><span class="label">Курси, ₴ за одиницю</span><button class="link" data-act="fetch-rates">Оновити з НБУ</button></div>
      ${
        used.length
          ? used
              .map(
                (c) => `<label class="rate-row"><span>${c}</span>
                  <input data-rate="${c}" inputmode="decimal" value="${s.rates[c] ?? ''}"></label>`,
              )
              .join('')
          : '<p class="muted small">Усі рахунки в гривні — курси не потрібні.</p>'
      }
      <p class="muted small">${s.ratesDate ? 'Курс НБУ на ' + esc(s.ratesDate) : 'Курси ще не завантажувались'}</p>
    </section>
    <section class="card">
      <div class="card-head"><h3>Рахунки</h3><button class="link" data-act="new-account">+ Додати</button></div>
      <div class="list">${s.accounts.map((a) => accountRow(a, bal[a.id])).join('') || '<p class="muted small">Рахунків ще немає</p>'}</div>
    </section>
    <section class="card">
      <div class="card-head"><h3>Категорії витрат</h3><button class="link" data-act="new-cat" data-kind="expense">+ Додати</button></div>
      <div class="chips">${catChips('expense')}</div>
      <div class="card-head mt"><h3>Категорії доходів</h3><button class="link" data-act="new-cat" data-kind="income">+ Додати</button></div>
      <div class="chips">${catChips('income')}</div>
    </section>
    <section class="card">
      <h3>Дані</h3>
      <p class="muted small">Усе зберігається лише на цьому пристрої. Роби резервну копію хоча б раз на місяць.
        ${s.lastBackup ? 'Остання: ' + fmtDate(s.lastBackup) + '.' : 'Копій ще не було.'}</p>
      <div class="btn-col">
        <button class="btn" data-act="export-json">💾 Зберегти резервну копію</button>
        <button class="btn" data-act="import-json">📂 Відновити з копії</button>
        <button class="btn" data-act="export-csv">📄 Експорт операцій у CSV</button>
        <button class="btn danger" data-act="wipe">Видалити всі дані</button>
      </div>
      <p class="muted small">${s.txs.length} операцій · ${s.accounts.length} рахунків · ${s.debts.length} боргів${
        ui.persisted === true ? ' · сховище захищене від очищення' : ''
      }</p>
    </section>`;
}

/* ---------- Нижня шторка (sheet) ---------- */

let sheetOpen = false;
let popResolve = null;

function openSheet(title, body, mount) {
  sheetRoot.innerHTML = `<div class="backdrop" data-act="close-sheet"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-head"><h2>${esc(title)}</h2>
        <button class="icon-btn flat" data-act="close-sheet" aria-label="Закрити">✕</button></div>
      <div class="sheet-body">${body}</div>
    </div>`;
  document.body.classList.add('sheet-open');
  if (!sheetOpen) {
    history.pushState({ sheet: true }, '');
    sheetOpen = true;
  }
  mount?.($('.sheet', sheetRoot));
}

function hideSheet() {
  sheetRoot.innerHTML = '';
  document.body.classList.remove('sheet-open');
}

/** Закриває шторку і прибирає її запис з історії (кнопка «Назад» на Android теж її закриває). */
function closeSheet() {
  if (!sheetOpen) return Promise.resolve();
  sheetOpen = false;
  hideSheet();
  return new Promise((resolve) => {
    popResolve = resolve;
    history.back();
  });
}

window.addEventListener('popstate', () => {
  if (popResolve) {
    const r = popResolve;
    popResolve = null;
    r();
  } else if (sheetOpen) {
    sheetOpen = false;
    hideSheet();
  }
});

/* ---------- Операція ---------- */

function openTxForm(tx, preset = {}) {
  const s = S.state;
  if (!s.accounts.length) {
    toast('Спочатку додай рахунок');
    return openAccountForm();
  }
  if (tx?.type === 'debt') return openDebt(tx.debtId);
  if (tx?.type === 'adjust') return openAdjust(tx);

  const list = s.accounts.filter((a) => !a.archived || a.id === tx?.accountId || a.id === tx?.toAccountId);
  const t = tx
    ? { ...tx }
    : {
        type: preset.type || 'expense',
        date: S.today(),
        accountId:
          preset.accountId || (list.some((a) => a.id === s.lastAccountId) ? s.lastAccountId : list[0]?.id),
        categoryId: '',
        tags: [],
        note: '',
      };
  t.toAccountId ||= list.find((a) => a.id !== t.accountId)?.id || '';
  const cats = (kind) =>
    s.categories
      .filter((c) => c.kind === kind)
      .map(
        (c) => `<label class="cat"><input type="radio" name="cat-${kind}" value="${c.id}" ${c.id === t.categoryId ? 'checked' : ''}>
          <span><i>${esc(c.icon)}</i>${esc(c.name)}</span></label>`,
      )
      .join('');
  const sugg = S.topTags(12);
  const quick = tx
    ? ''
    : `<div class="quick">
        <input name="quick" placeholder="кава 85 моно #робота" enterkeyhint="done" autocapitalize="off" spellcheck="false" aria-label="Швидке введення">
        <div class="quick-preview" data-qp></div>
        <details class="quick-help"><summary>Як писати</summary>
          <p>Сума, на що, рахунок, #теги і дата — у будь-якому порядку. Решта слів стане коментарем.</p>
          <ul>
            <li><b>обід 230 моно</b> — витрата, категорія вгадається</li>
            <li><b>таксі 180 вчора #робота</b> — дата: вчора, позавчора, 28.11</li>
            <li><b>+45000 зп</b> — дохід (плюс перед сумою)</li>
            <li><b>моно &gt; готівка 2000</b> — переказ</li>
            <li><b>моно &gt; долари 20000 440</b> — обмін: скільки списано і зараховано</li>
            <li><b>кава 5$</b>, <b>1,5к</b>, <b>230+40</b> — валюта, тисячі, сума кількох</li>
          </ul>
          <p>Рахунок впізнається за будь-яким словом назви або скороченням з налаштувань рахунку. Категорії вчаться з твоїх попередніх записів.</p>
        </details>
      </div>`;
  const body = `<form class="form" data-type="${t.type}" novalidate autocomplete="off">
    ${quick}
    <div class="seg">${[
      ['expense', 'Витрата'],
      ['income', 'Дохід'],
      ['transfer', 'Переказ'],
    ]
      .map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${l}</span></label>`)
      .join('')}</div>
    <div class="amount-row"><input name="amount" class="amount" inputmode="decimal" placeholder="0" value="${tx ? S.centsToInput(tx.amount) : ''}"><span class="cur" data-cur></span></div>
    <div class="field"><span class="label"><span class="only-transfer">З рахунку</span><span class="not-transfer">Рахунок</span></span>
      <div class="chips scroll">${accChips(list, 'accountId', t.accountId)}</div></div>
    <div class="field only-transfer"><span class="label">На рахунок</span>
      <div class="chips scroll">${accChips(list, 'toAccountId', t.toAccountId)}</div></div>
    <label class="field only-transfer only-xcur"><span class="label">Зараховано <span data-tocur></span></span>
      <input name="toAmount" inputmode="decimal" placeholder="0" value="${tx?.toAmount != null ? S.centsToInput(tx.toAmount) : ''}"></label>
    <div class="field only-expense"><span class="label">Категорія</span><div class="cats">${cats('expense')}</div></div>
    <div class="field only-income"><span class="label">Категорія</span><div class="cats">${cats('income')}</div></div>
    <div class="field"><span class="label">Теги</span>
      <input name="tags" placeholder="#відпустка #робота" value="${esc(t.tags.map((x) => '#' + x).join(' '))}">
      ${
        sugg.length
          ? `<div class="chips scroll">${sugg
              .map((x) => `<button type="button" class="chip-btn ${t.tags.includes(x) ? 'on' : ''}" data-tag="${esc(x)}">#${esc(x)}</button>`)
              .join('')}</div>`
          : ''
      }</div>
    <div class="grid2">
      <label class="field"><span class="label">Дата</span><input type="date" name="date" value="${t.date}"></label>
      <label class="field"><span class="label">Коментар</span><input name="note" value="${esc(t.note)}"></label>
    </div>
    <div class="actions">
      ${tx ? '<button type="button" class="btn danger" data-del>Видалити</button>' : ''}
      <button class="btn primary grow">${tx ? 'Зберегти' : 'Додати'}</button>
    </div>
  </form>`;

  openSheet(tx ? 'Операція' : 'Нова операція', body, (el) => {
    const f = $('form', el);
    const accById = (id) => s.accounts.find((a) => a.id === id);
    const sync = () => {
      const type = radio(f, 'type');
      f.dataset.type = type;
      const from = accById(radio(f, 'accountId'));
      const to = accById(radio(f, 'toAccountId'));
      $('[data-cur]', f).textContent = from ? S.sym(from.currency) : '';
      const xcur = type === 'transfer' && from && to && from.currency !== to.currency;
      f.classList.toggle('xcur', !!xcur);
      if (xcur) $('[data-tocur]', f).textContent = `(${S.sym(to.currency)})`;
    };
    f.addEventListener('change', sync);
    sync();

    const syncTagChips = () => {
      const tags = S.parseTags(f.elements.tags.value);
      for (const b of f.querySelectorAll('[data-tag]')) b.classList.toggle('on', tags.includes(b.dataset.tag));
    };
    if (f.elements.quick) setupQuick(f, t, list, sync, syncTagChips);

    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tag]');
      if (!b) return;
      const tags = S.parseTags(f.elements.tags.value);
      const i = tags.indexOf(b.dataset.tag);
      if (i >= 0) tags.splice(i, 1);
      else tags.push(b.dataset.tag);
      f.elements.tags.value = tags.map((x) => '#' + x).join(' ');
      b.classList.toggle('on', i < 0);
    });

    $('[data-del]', f)?.addEventListener('click', () => {
      if (!confirm('Видалити цю операцію?')) return;
      commit((st) => (st.txs = st.txs.filter((x) => x.id !== tx.id)));
      closeSheet();
      toast('Видалено');
    });

    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const type = radio(f, 'type');
      const amount = S.parseAmount(f.elements.amount.value);
      if (!(amount > 0)) return invalid(f.elements.amount, 'Вкажи суму');
      const accountId = radio(f, 'accountId');
      if (!accountId) return toast('Обери рахунок');
      const rec = {
        id: tx?.id ?? S.uid(),
        created: tx?.created ?? Date.now(),
        type,
        amount,
        accountId,
        date: f.elements.date.value || S.today(),
        note: f.elements.note.value.trim(),
        tags: S.parseTags(f.elements.tags.value),
      };
      if (type === 'transfer') {
        const toId = radio(f, 'toAccountId');
        if (!toId || toId === accountId) return toast('Обери інший рахунок для зарахування');
        rec.toAccountId = toId;
        if (f.classList.contains('xcur')) {
          const ta = S.parseAmount(f.elements.toAmount.value);
          if (!(ta > 0)) return invalid(f.elements.toAmount, 'Вкажи, скільки зараховано');
          rec.toAmount = ta;
        }
      } else {
        rec.categoryId = radio(f, 'cat-' + type);
      }
      commit((st) => {
        const i = st.txs.findIndex((x) => x.id === rec.id);
        if (i >= 0) st.txs[i] = rec;
        else st.txs.push(rec);
        st.lastAccountId = accountId;
      });
      closeSheet();
      toast(tx ? 'Збережено' : 'Додано');
    });

    if (!tx) f.elements.quick.focus();
  });
}

/** Поле швидкого введення: кожен символ розбирається і заповнює форму нижче. */
function setupQuick(f, base, list, sync, syncTagChips) {
  const s = S.state;
  const input = f.elements.quick;
  const preview = $('[data-qp]', f);
  const index = buildIndex(s.txs);
  const accById = (id) => s.accounts.find((a) => a.id === id);
  const setRadio = (name, value) => {
    for (const r of f.querySelectorAll(`input[name="${name}"]`)) r.checked = r.value === value;
  };

  const draw = (r) => {
    if (!input.value.trim()) {
      preview.innerHTML = '<span class="muted">Напиши, як думаєш, — поля нижче заповняться самі</span>';
      return;
    }
    const type = radio(f, 'type');
    const from = accById(radio(f, 'accountId'));
    const to = accById(radio(f, 'toAccountId'));
    const cur = from?.currency ?? s.baseCurrency;
    const sign = type === 'income' ? '+' : type === 'expense' ? '−' : '';
    const cat = s.categories.find((c) => c.id === radio(f, 'cat-' + type));
    const date = f.elements.date.value;
    const parts = [
      r.amount
        ? `<b class="${type === 'income' ? 'pos' : type === 'expense' ? 'neg' : ''}">${sign}${fmt(r.amount, cur)}</b>`
        : '<b class="warn">сума?</b>',
      type === 'transfer'
        ? esc(`⇄ ${from?.name ?? '?'} → ${to?.name ?? '?'}`) + (f.classList.contains('xcur') && r.toAmount ? ` (${fmt(r.toAmount, to.currency)})` : '')
        : `${cat ? esc(`${cat.icon} ${cat.name}`) : '<span class="muted">без категорії</span>'} · ${esc(from?.name ?? '?')}`,
      ...r.tags.map((x) => esc('#' + x)),
      date && date !== S.today() ? esc(dayLabel(date)) : '',
    ].filter(Boolean);
    preview.innerHTML = parts.join(' · ');
  };

  const apply = () => {
    const r = parseQuick(input.value, { accounts: list, categories: s.categories, index });
    const type = r.type ?? base.type;
    const from = r.accountId ?? base.accountId;
    let to = r.toAccountId ?? base.toAccountId;
    if (to === from) to = list.find((a) => a.id !== from)?.id ?? '';
    setRadio('type', type);
    setRadio('accountId', from);
    setRadio('toAccountId', to);
    setRadio('cat-expense', type === 'expense' ? r.categoryId : '');
    setRadio('cat-income', type === 'income' ? r.categoryId : '');
    f.elements.amount.value = r.amount ? S.centsToInput(r.amount) : '';
    f.elements.toAmount.value = r.toAmount ? S.centsToInput(r.toAmount) : '';
    f.elements.tags.value = r.tags.map((x) => '#' + x).join(' ');
    f.elements.note.value = r.note;
    f.elements.date.value = r.date ?? base.date;
    sync();
    syncTagChips();
    draw(r);
  };

  input.addEventListener('input', apply);
  draw({ amount: null, tags: [] });
}

function openAdjust(t) {
  const a = S.state.accounts.find((x) => x.id === t.accountId);
  openSheet(
    'Звірка балансу',
    `<div class="acc-head"><div class="muted small">${fmtDate(t.date)} · ${esc(a?.name ?? '?')}</div>
      <div class="big ${t.amount < 0 ? 'neg' : 'pos'}">${fmt(t.amount, a?.currency ?? S.state.baseCurrency, { sign: true })}</div></div>
     <p class="muted small">Автоматичне коригування після звірки балансу. Якщо згадаєш пропущені операції — додай їх і видали це коригування.</p>
     <div class="actions"><button class="btn danger grow" data-del>Видалити коригування</button></div>`,
    (el) =>
      $('[data-del]', el).addEventListener('click', () => {
        if (!confirm('Видалити коригування?')) return;
        commit((st) => (st.txs = st.txs.filter((x) => x.id !== t.id)));
        closeSheet();
      }),
  );
}

/* ---------- Рахунки ---------- */

function openAccount(id) {
  const s = S.state;
  const a = s.accounts.find((x) => x.id === id);
  if (!a) return;
  const bal = S.balances()[a.id];
  const base = s.baseCurrency;
  const m = maps();
  const recent = s.txs.filter((t) => t.accountId === id || t.toAccountId === id).sort(byDateDesc).slice(0, 8);
  openSheet(
    a.name,
    `<div class="acc-head">
      <div class="muted small">${accIcon(a)} ${esc(S.ACCOUNT_TYPES[a.type]?.name)}${a.archived ? ' · в архіві' : ''}</div>
      <div class="big ${bal < 0 ? 'neg' : ''}">${fmt(bal, a.currency)}</div>
      ${a.currency !== base ? `<div class="muted small">≈ ${fmt(S.convert(bal, a.currency), base)}</div>` : ''}
      ${a.type === 'credit' && a.limit ? `<div class="muted small">Ліміт ${fmt(a.limit, a.currency)} · доступно ${fmt(a.limit + bal, a.currency)}</div>` : ''}
    </div>
    <div class="btn-grid">
      <button class="btn" data-a="expense"><b>−</b>Витрата</button>
      <button class="btn" data-a="income"><b>+</b>Дохід</button>
      <button class="btn" data-a="transfer"><b>⇄</b>Переказ</button>
      <button class="btn" data-a="reconcile"><b>⚖️</b>Звірити</button>
      <button class="btn" data-a="history"><b>☰</b>Операції</button>
      <button class="btn" data-a="edit"><b>✎</b>Змінити</button>
    </div>
    ${
      recent.length
        ? `<div class="label mt">Останні операції</div><div class="list">${recent.map((t) => txRow(t, m)).join('')}</div>`
        : '<p class="muted small center">Операцій ще немає</p>'
    }`,
    (el) =>
      el.addEventListener('click', (e) => {
        const act = e.target.closest('[data-a]')?.dataset.a;
        if (!act) return;
        if (['expense', 'income', 'transfer'].includes(act)) openTxForm(null, { type: act, accountId: id });
        else if (act === 'reconcile') openReconcile(a);
        else if (act === 'edit') openAccountForm(a);
        else if (act === 'history') {
          ui.filter = { ...EMPTY_FILTER, account: id };
          ui.month = S.monthKey();
          closeSheet().then(() => go('txs'));
        }
      }),
  );
}

function openReconcile(a) {
  const bal = S.balances()[a.id];
  openSheet(
    'Звірити баланс',
    `<form class="form" novalidate autocomplete="off">
      <p class="muted">У застосунку зараз <b>${fmt(bal, a.currency)}</b>. Введи, скільки фактично на «${esc(a.name)}», і різниця запишеться як коригування.</p>
      <div class="amount-row"><input name="actual" class="amount" inputmode="decimal" value="${S.centsToInput(bal)}"><span class="cur">${esc(S.sym(a.currency))}</span></div>
      <div class="actions"><button class="btn primary grow">Зберегти</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.elements.actual.select();
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = S.parseAmount(f.elements.actual.value || '0');
        if (Number.isNaN(v)) return invalid(f.elements.actual, 'Не вдалося розібрати суму');
        const diff = v - bal;
        if (!diff) {
          closeSheet();
          return toast('Баланс збігається 👍');
        }
        commit((st) =>
          st.txs.push({ id: S.uid(), created: Date.now(), type: 'adjust', amount: diff, accountId: a.id, date: S.today(), note: '', tags: [] }),
        );
        closeSheet();
        toast('Коригування ' + fmt(diff, a.currency, { sign: true }));
      });
    },
  );
}

function openAccountForm(a) {
  const s = S.state;
  const isNew = !a;
  const hasTx = !!a && s.txs.some((t) => t.accountId === a.id || t.toAccountId === a.id);
  const bal = a ? S.balances()[a.id] : 0;
  const cur = a?.currency ?? s.baseCurrency;
  const type = a?.type ?? 'card';
  openSheet(
    isNew ? 'Новий рахунок' : 'Змінити рахунок',
    `<form class="form" data-acctype="${type}" novalidate autocomplete="off">
      <label class="field"><span class="label">Назва</span>
        <input name="name" value="${esc(a?.name ?? '')}" placeholder="напр. Моно чорна"></label>
      <div class="field"><span class="label">Тип</span><div class="chips">${Object.entries(S.ACCOUNT_TYPES)
        .map(([k, v]) => `<label class="chip"><input type="radio" name="type" value="${k}" ${k === type ? 'checked' : ''}><span>${v.icon} ${v.name}</span></label>`)
        .join('')}</div></div>
      <label class="field"><span class="label">Валюта</span>
        <select name="currency" ${hasTx ? 'disabled' : ''}>${Object.keys(S.CURRENCIES)
          .map((c) => `<option ${c === cur ? 'selected' : ''}>${c}</option>`)
          .join('')}</select>
        ${hasTx ? '<span class="muted small">Валюту не змінити: по рахунку вже є операції</span>' : ''}</label>
      <label class="field"><span class="label">Поточний баланс</span>
        <input name="balance" inputmode="decimal" value="${a ? S.centsToInput(bal) : ''}" placeholder="0">
        <span class="muted small only-credit">Заборгованість по кредитці вводь з мінусом, напр. -3500</span></label>
      <label class="field only-credit"><span class="label">Кредитний ліміт</span>
        <input name="limit" inputmode="decimal" value="${a?.limit ? S.centsToInput(a.limit) : ''}" placeholder="0"></label>
      <label class="field"><span class="label">Скорочення для швидкого введення</span>
        <input name="aliases" value="${esc((a?.aliases ?? []).join(' '))}" placeholder="напр. пк чорна" autocapitalize="off">
        <span class="muted small">Необов'язково: будь-яке слово з назви теж спрацює.</span></label>
      ${a ? `<label class="check"><input type="checkbox" name="archived" ${a.archived ? 'checked' : ''}> В архів (сховати з вибору рахунків)</label>` : ''}
      <div class="actions">
        ${a && !hasTx ? '<button type="button" class="btn danger" data-del>Видалити</button>' : ''}
        <button class="btn primary grow">${isNew ? 'Додати' : 'Зберегти'}</button>
      </div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.addEventListener('change', () => (f.dataset.acctype = radio(f, 'type')));
      if (isNew) f.elements.name.focus();
      $('[data-del]', f)?.addEventListener('click', () => {
        if (!confirm(`Видалити рахунок «${a.name}»?`)) return;
        commit((st) => (st.accounts = st.accounts.filter((x) => x.id !== a.id)));
        closeSheet();
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = f.elements.name.value.trim();
        if (!name) return invalid(f.elements.name, 'Вкажи назву');
        const newBal = f.elements.balance.value.trim() ? S.parseAmount(f.elements.balance.value) : 0;
        if (Number.isNaN(newBal)) return invalid(f.elements.balance, 'Не вдалося розібрати баланс');
        const t = radio(f, 'type');
        const limit = t === 'credit' && f.elements.limit.value.trim() ? S.parseAmount(f.elements.limit.value) : 0;
        if (Number.isNaN(limit)) return invalid(f.elements.limit, 'Не вдалося розібрати ліміт');
        const currency = f.elements.currency.value;
        const aliases = S.parseTags(f.elements.aliases.value);
        commit((st) => {
          if (isNew) {
            st.accounts.push({ id: S.uid(), name, type: t, currency, initial: newBal, limit, aliases, archived: false, created: Date.now() });
          } else {
            const x = st.accounts.find((y) => y.id === a.id);
            Object.assign(x, { name, type: t, limit, aliases, archived: f.elements.archived.checked });
            if (!hasTx) x.currency = currency;
            x.initial = (x.initial || 0) + (newBal - bal);
          }
        });
        closeSheet();
        toast(isNew ? 'Рахунок додано' : 'Збережено');
      });
    },
  );
}

/* ---------- Борги ---------- */

function debtAccountsHtml(currency, sel) {
  const accs = activeAccounts().filter((a) => a.currency === currency);
  const chosen = accs.some((a) => a.id === sel) ? sel : sel === '' ? '' : (accs[0]?.id ?? '');
  return (
    accChips(accs, 'accountId', chosen) +
    `<label class="chip"><input type="radio" name="accountId" value="" ${chosen === '' ? 'checked' : ''}><span>Без руху коштів</span></label>`
  );
}

function openDebtForm() {
  const s = S.state;
  const people = [...new Set(s.debts.map((d) => d.person))];
  openSheet(
    'Новий борг',
    `<form class="form" novalidate autocomplete="off">
      <div class="seg">
        <label><input type="radio" name="dir" value="lent" checked><span>Я дав у борг</span></label>
        <label><input type="radio" name="dir" value="owe"><span>Я взяв у борг</span></label>
      </div>
      <label class="field"><span class="label">Хто</span>
        <input name="person" list="people" placeholder="Ім'я"><datalist id="people">${people.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
      <div class="amount-row"><input name="amount" class="amount" inputmode="decimal" placeholder="0">
        <select name="currency" class="cur-select">${Object.keys(S.CURRENCIES)
          .map((c) => `<option value="${c}" ${c === s.baseCurrency ? 'selected' : ''}>${esc(S.sym(c))}</option>`)
          .join('')}</select></div>
      <div class="field"><span class="label" data-acc-label>З рахунку</span><div class="chips scroll" data-accs></div>
        <span class="muted small">«Без руху коштів» — якщо гроші не проходили через твої рахунки (напр., хтось заплатив за тебе).</span></div>
      <div class="grid2">
        <label class="field"><span class="label">Дата</span><input type="date" name="date" value="${S.today()}"></label>
        <label class="field"><span class="label">Повернути до</span><input type="date" name="due"></label>
      </div>
      <label class="field"><span class="label">Коментар</span><input name="note"></label>
      <div class="actions"><button class="btn primary grow">Зберегти</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      const box = $('[data-accs]', f);
      const draw = () => {
        const prev = radio(f, 'accountId');
        box.innerHTML = debtAccountsHtml(f.elements.currency.value, prev || s.lastAccountId);
        $('[data-acc-label]', f).textContent = radio(f, 'dir') === 'lent' ? 'З рахунку' : 'На рахунок';
      };
      f.addEventListener('change', (e) => {
        if (e.target.name === 'currency' || e.target.name === 'dir') draw();
      });
      draw();
      f.elements.person.focus();
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const person = f.elements.person.value.trim();
        if (!person) return invalid(f.elements.person, 'Вкажи, хто');
        const amount = S.parseAmount(f.elements.amount.value);
        if (!(amount > 0)) return invalid(f.elements.amount, 'Вкажи суму');
        const debt = {
          id: S.uid(),
          person,
          dir: radio(f, 'dir'),
          currency: f.elements.currency.value,
          due: f.elements.due.value || '',
          note: f.elements.note.value.trim(),
          created: Date.now(),
        };
        const accountId = radio(f, 'accountId');
        commit((st) => {
          st.debts.push(debt);
          st.txs.push({
            id: S.uid(), created: Date.now(), type: 'debt', debtId: debt.id, debtAction: 'increase',
            amount, accountId, date: f.elements.date.value || S.today(), note: '', tags: [],
          });
        });
        closeSheet();
        toast('Борг записано');
      });
    },
  );
}

function openDebt(id) {
  const s = S.state;
  const d = s.debts.find((x) => x.id === id);
  if (!d) return;
  const i = S.debtInfo()[id];
  const m = maps();
  const hist = s.txs.filter((t) => t.type === 'debt' && t.debtId === id).sort(byDateDesc);
  const head =
    i.balance <= 0
      ? d.dir === 'lent' ? `${d.person} повернув борг` : `Ти повернув борг: ${d.person}`
      : d.dir === 'lent' ? `${d.person} винен тобі` : `Ти винен: ${d.person}`;
  const meta = [
    `усього ${fmt(i.total, d.currency)}`,
    i.repaid ? `повернено ${fmt(i.repaid, d.currency)}` : '',
    d.due ? `до ${fmtDate(d.due)}` : '',
  ].filter(Boolean).join(' · ');
  openSheet(
    d.person,
    `<div class="acc-head">
      <div class="muted small">${esc(head)}</div>
      <div class="big">${i.balance > 0 ? fmt(i.balance, d.currency) : 'Закрито ✓'}</div>
      <div class="muted small">${meta}</div>
      ${d.note ? `<p>${esc(d.note)}</p>` : ''}
    </div>
    <div class="btn-grid">
      <button class="btn" data-a="decrease"><b>↩︎</b>${d.dir === 'lent' ? 'Мені повернули' : 'Я повернув'}</button>
      <button class="btn" data-a="increase"><b>+</b>${d.dir === 'lent' ? 'Дав ще' : 'Взяв ще'}</button>
      <button class="btn" data-a="edit"><b>✎</b>Змінити</button>
    </div>
    <div class="label mt">Історія</div>
    <div class="list">${hist
      .map(
        (t) => `<div class="row static">
          <span class="ico">${t.debtAction === 'increase' ? '＋' : '↩︎'}</span>
          <span class="grow"><span class="title">${S.debtActionLabel(d.dir, t.debtAction)}</span>
            <span class="sub">${esc([fmtDate(t.date), m.acc.get(t.accountId)?.name ?? 'без руху коштів', t.note].filter(Boolean).join(' · '))}</span></span>
          <span class="amt">${fmt(t.amount, d.currency)}</span>
          <button class="icon-btn flat sm" data-del-ev="${t.id}" aria-label="Видалити запис">✕</button>
        </div>`,
      )
      .join('')}</div>
    <div class="actions"><button class="btn danger grow" data-a="delete">Видалити борг</button></div>`,
    (el) =>
      el.addEventListener('click', (e) => {
        const ev = e.target.closest('[data-del-ev]')?.dataset.delEv;
        if (ev) {
          if (!confirm('Видалити цей запис? Баланс рахунку теж зміниться.')) return;
          commit((st) => (st.txs = st.txs.filter((t) => t.id !== ev)));
          return openDebt(id);
        }
        const act = e.target.closest('[data-a]')?.dataset.a;
        if (act === 'increase' || act === 'decrease') openDebtEvent(d, act);
        else if (act === 'edit') openDebtEdit(d);
        else if (act === 'delete') {
          if (!confirm(`Видалити борг «${d.person}» разом з історією? Пов'язані зміни балансів рахунків теж зникнуть.`)) return;
          commit((st) => {
            st.debts = st.debts.filter((x) => x.id !== id);
            st.txs = st.txs.filter((t) => t.debtId !== id);
          });
          closeSheet();
        }
      }),
  );
}

function openDebtEvent(d, action) {
  const i = S.debtInfo()[d.id];
  const out = S.debtMoneyOut(d.dir, action);
  openSheet(
    S.debtActionLabel(d.dir, action),
    `<form class="form" novalidate autocomplete="off">
      <p class="muted">${esc(d.person)} · залишок ${fmt(Math.max(i.balance, 0), d.currency)}</p>
      <div class="amount-row"><input name="amount" class="amount" inputmode="decimal" placeholder="0"
        value="${action === 'decrease' && i.balance > 0 ? S.centsToInput(i.balance) : ''}"><span class="cur">${esc(S.sym(d.currency))}</span></div>
      <div class="field"><span class="label">${out ? 'З рахунку' : 'На рахунок'}</span>
        <div class="chips scroll">${debtAccountsHtml(d.currency, S.state.lastAccountId)}</div></div>
      <div class="grid2">
        <label class="field"><span class="label">Дата</span><input type="date" name="date" value="${S.today()}"></label>
        <label class="field"><span class="label">Коментар</span><input name="note"></label>
      </div>
      <div class="actions"><button class="btn primary grow">Зберегти</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.elements.amount.select();
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = S.parseAmount(f.elements.amount.value);
        if (!(amount > 0)) return invalid(f.elements.amount, 'Вкажи суму');
        if (action === 'decrease' && amount > i.balance && !confirm('Сума більша за залишок боргу. Все одно зберегти?')) return;
        commit((st) =>
          st.txs.push({
            id: S.uid(), created: Date.now(), type: 'debt', debtId: d.id, debtAction: action, amount,
            accountId: radio(f, 'accountId'), date: f.elements.date.value || S.today(), note: f.elements.note.value.trim(), tags: [],
          }),
        );
        toast(action === 'decrease' && amount >= i.balance ? 'Борг закрито 🎉' : 'Записано');
        openDebt(d.id);
      });
    },
  );
}

function openDebtEdit(d) {
  openSheet(
    'Змінити борг',
    `<form class="form" novalidate autocomplete="off">
      <label class="field"><span class="label">Хто</span><input name="person" value="${esc(d.person)}"></label>
      <label class="field"><span class="label">Повернути до</span><input type="date" name="due" value="${d.due || ''}"></label>
      <label class="field"><span class="label">Коментар</span><input name="note" value="${esc(d.note)}"></label>
      <div class="actions"><button class="btn primary grow">Зберегти</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const person = f.elements.person.value.trim();
        if (!person) return invalid(f.elements.person, 'Вкажи, хто');
        commit((st) =>
          Object.assign(st.debts.find((x) => x.id === d.id), { person, due: f.elements.due.value, note: f.elements.note.value.trim() }),
        );
        openDebt(d.id);
      });
    },
  );
}

/* ---------- Категорії ---------- */

function openCatForm(c, kind) {
  openSheet(
    c ? 'Категорія' : 'Нова категорія',
    `<form class="form" novalidate autocomplete="off">
      <div class="row-fields">
        <label class="field emoji-field"><span class="label">Іконка</span><input name="icon" value="${esc(c?.icon ?? '📦')}"></label>
        <label class="field grow"><span class="label">Назва</span><input name="name" value="${esc(c?.name ?? '')}"></label>
      </div>
      <div class="actions">
        ${c ? '<button type="button" class="btn danger" data-del>Видалити</button>' : ''}
        <button class="btn primary grow">Зберегти</button>
      </div>
    </form>`,
    (el) => {
      const f = $('form', el);
      if (!c) f.elements.name.focus();
      $('[data-del]', f)?.addEventListener('click', () => {
        const n = S.state.txs.filter((t) => t.categoryId === c.id).length;
        if (!confirm(`Видалити категорію «${c.name}»?${n ? ` ${n} операцій залишаться без категорії.` : ''}`)) return;
        commit((st) => {
          st.categories = st.categories.filter((x) => x.id !== c.id);
          for (const t of st.txs) if (t.categoryId === c.id) t.categoryId = '';
        });
        closeSheet();
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = f.elements.name.value.trim();
        if (!name) return invalid(f.elements.name, 'Вкажи назву');
        const ic = f.elements.icon.value.trim() || '📦';
        commit((st) => {
          if (c) Object.assign(st.categories.find((x) => x.id === c.id), { name, icon: ic });
          else st.categories.push({ id: S.uid(), kind, name, icon: ic });
        });
        closeSheet();
      });
    },
  );
}

/* ---------- Дії ---------- */

const findTx = (id) => S.state.txs.find((x) => x.id === id);

const ACTIONS = {
  go: (d) => go(d.to),
  'add-tx': () => openTxForm(),
  'edit-tx': (d) => findTx(d.id) && openTxForm(findTx(d.id)),
  account: (d) => openAccount(d.id),
  'new-account': () => openAccountForm(),
  month: (d) => {
    ui.month = shiftMonth(ui.month, +d.d);
    render();
  },
  'set-month': (d) => {
    ui.month = d.m;
    render();
  },
  'report-now': () => {
    ui.month = S.monthKey();
    go('reports');
  },
  'filter-cat': (d) => {
    ui.filter = { ...EMPTY_FILTER, category: d.id || '__none' };
    if (d.m) ui.month = d.m;
    go('txs');
  },
  'filter-tag': (d) => {
    ui.filter = { ...EMPTY_FILTER, tag: d.tag };
    go('txs');
  },
  'clear-filter': () => {
    ui.filter = { ...EMPTY_FILTER };
    render();
  },
  'new-debt': () => openDebtForm(),
  debt: (d) => openDebt(d.id),
  'close-sheet': () => closeSheet(),
  'new-cat': (d) => openCatForm(null, d.kind),
  'edit-cat': (d) => openCatForm(S.state.categories.find((c) => c.id === d.id)),
  'fetch-rates': async () => {
    toast('Оновлюю курси…');
    try {
      await S.updateRates();
      render();
      toast('Курси НБУ оновлено');
    } catch (e) {
      toast('Не вдалося отримати курси: ' + e.message);
    }
  },
  'export-json': () => {
    download(`budget-${S.today()}.json`, JSON.stringify(S.state), 'application/json');
    commit((st) => (st.lastBackup = S.today()));
  },
  'export-csv': () => download(`budget-operations-${S.today()}.csv`, S.toCSV(), 'text/csv;charset=utf-8'),
  'import-json': () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'application/json,.json';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      try {
        const data = S.validateImport(JSON.parse(await file.text()));
        if (!confirm(`Замінити поточні дані копією?\nУ копії: ${data.accounts.length} рахунків, ${data.txs.length} операцій.`)) return;
        await S.replaceState(data);
        render();
        toast('Дані відновлено');
      } catch (e) {
        toast('Помилка: ' + e.message);
      }
    };
    inp.click();
  },
  wipe: async () => {
    if (!confirm('Видалити ВСІ дані на цьому пристрої? Це не можна скасувати.')) return;
    if (!confirm('Точно? Спочатку краще зберегти резервну копію.')) return;
    await S.resetAll();
    ui.filter = { ...EMPTY_FILTER };
    go('home');
    toast('Дані видалено');
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  const fn = el && ACTIONS[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  fn(el.dataset, el);
});

view.addEventListener('input', (e) => {
  const k = e.target.dataset.filter;
  if (!k) return;
  ui.filter[k] = e.target.value;
  renderTxList();
});

view.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.set === 'baseCurrency') commit((st) => (st.baseCurrency = t.value));
  else if (t.dataset.rate) {
    const v = parseFloat(t.value.replace(',', '.'));
    if (v > 0) commit((st) => (st.rates[t.dataset.rate] = v));
    else toast('Некоректний курс');
  }
});

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});

/* ---------- Старт ---------- */

async function init() {
  await S.load();
  // Ярлик «Нова операція» з домашнього екрана відкриває застосунок з #add.
  const quickAdd = location.hash === '#add';
  if (quickAdd) history.replaceState(null, '', '#home');
  render();
  if (quickAdd) openTxForm();
  navigator.storage?.persist?.().then((p) => (ui.persisted = p)).catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
  // Курси НБУ — раз на день, тихо.
  if (navigator.onLine && S.state.ratesFetched !== S.today()) {
    S.updateRates()
      .then(() => route() !== 'txs' && !sheetOpen && render())
      .catch((e) => console.warn('Курси НБУ', e));
  }
}

init();
