import * as S from './store.js';
import { parseQuick, buildIndex } from './quick.js';
import * as M from './mono.js';
// T — переклад (у файлі `t` — це зазвичай операція), tp — переклад із множиною.
import { t as T, tp, lang, locale, LANGS, setLang } from './i18n.js';

/* ---------- Утиліти ---------- */

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = S.fmt;

const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'].map(
  (m) => T(m),
);
const MONTHS_SHORT = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'].map((m) => T(m));
const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long' });
const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' });
const catName = S.catName;

const parseDate = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(y, m - 1, dd);
};
const fmtDate = (d) => dateFmt.format(parseDate(d)).replace(/\s*р\.$/, '');
// Англійські назви місяців довші за українські в родовому відмінку — «7 Dec», а не «7 December».
const shortFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: lang === 'en' ? 'short' : 'long' });
const fmtShort = (d) => shortFmt.format(parseDate(d));
/** «прострочено · 1 грудня», «сьогодні», «завтра», «через 5 дн. · 9 грудня» */
function dueLabel(d) {
  const t = S.today();
  if (d < t) return { text: T('прострочено · {date}', { date: fmtShort(d) }), cls: 'neg' };
  if (d === t) return { text: T('сьогодні'), cls: 'neg' };
  const n = Math.round((parseDate(d) - parseDate(t)) / 864e5);
  if (n === 1) return { text: T('завтра'), cls: '' };
  return { text: n <= 7 ? tp(n, 'через {n} день|через {n} дні|через {n} днів') + ' · ' + fmtShort(d) : fmtShort(d), cls: '' };
}
const monthLabel = (m) => `${MONTHS[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
function shiftMonth(m, delta) {
  const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + delta, 1);
  return S.monthKey(d);
}
function dayLabel(d) {
  if (d === S.today()) return T('Сьогодні');
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (d === S.isoDate(y)) return T('Вчора');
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
let toastUndo = null;
function toast(msg, undo) {
  toastUndo = undo ?? null;
  toastEl.innerHTML = esc(msg) + (undo ? ` <button class="toast-undo" data-act="undo">${T('Скасувати')}</button>` : '');
  toastEl.classList.toggle('undo', !!undo);
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
    toastUndo = null;
  }, undo ? 5000 : 2400);
}

async function commit(fn) {
  fn(S.state);
  try {
    await S.save();
  } catch (e) {
    console.error(e);
    toast(T('Не вдалося зберегти: {err}', { err: e.message }));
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

/* ---------- Резервна копія ---------- */

/**
 * Файл копії для меню «Поділитися». Chrome на Android ділиться не будь-якими файлами (JSON може не пройти),
 * тож за потреби той самий вміст іде як .txt — відновлення приймає обидва.
 */
function backupFile(text) {
  const name = `budget-${S.today()}`;
  if (!navigator.canShare) return null;
  return [new File([text], `${name}.json`, { type: 'application/json' }), new File([text], `${name}.txt`, { type: 'text/plain' })].find(
    (f) => navigator.canShare({ files: [f] }),
  );
}
const canShareBackup = () => !!backupFile('{}');

async function saveBackup() {
  const text = JSON.stringify(S.state);
  const file = backupFile(text);
  if (!file) {
    download(`budget-${S.today()}.json`, text, 'application/json');
  } else {
    try {
      await navigator.share({ files: [file], title: T('Резервна копія бюджету') });
    } catch (e) {
      if (e.name !== 'AbortError') toast(T('Не вдалося поділитися: {err}', { err: e.message }));
      return;
    }
  }
  await commit((st) => (st.lastBackup = S.today()));
  toast(T('Копію збережено'));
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
const TITLES = { home: T('Огляд'), txs: T('Операції'), debts: T('Борги'), reports: T('Звіти'), settings: T('Налаштування') };
const TABS = [
  ['home', TITLES.home, 'wallet'],
  ['txs', TITLES.txs, 'list'],
  ['add'],
  ['debts', TITLES.debts, 'debts'],
  ['reports', TITLES.reports, 'chart'],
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
      ? `<button class="icon-btn" data-act="go" data-to="home" aria-label="${T('Закрити')}">✕</button>`
      : `<button class="icon-btn" data-act="go" data-to="settings" aria-label="${TITLES.settings}">${icon('settings')}</button>`
  }`;
  tabbar.innerHTML = TABS.map(([id, label, ic]) =>
    id === 'add'
      ? `<button class="fab" data-act="add-tx" aria-label="${T('Додати операцію')}">${icon('plus')}</button>`
      : `<button class="tab ${r === id ? 'active' : ''}" data-act="go" data-to="${id}">${icon(ic)}<span>${label}</span></button>`,
  ).join('');
  view.innerHTML = VIEWS[r]();
  if (r === 'txs') renderTxList();
}

/* ---------- Спільні фрагменти ---------- */

const monthNav = () => `
  <div class="month-nav">
    <button class="icon-btn flat" data-act="month" data-d="-1" aria-label="${T('Попередній місяць')}">${icon('left')}</button>
    <b>${monthLabel(ui.month)}</b>
    <button class="icon-btn flat" data-act="month" data-d="1" aria-label="${T('Наступний місяць')}">${icon('right')}</button>
  </div>`;

function accountRow(a, bal) {
  const base = S.state.baseCurrency;
  let sub = S.ACCOUNT_TYPES[a.type]?.name ?? '';
  if (a.type === 'credit' && a.limit) sub += ' · ' + T('доступно {sum}', { sum: fmt(a.limit + bal, a.currency) });
  if (a.archived) sub += ' · ' + T('в архіві');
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
      title = c ? catName(c) : T('Без категорії');
      cls = 'neg';
      amt = '−' + fmt(t.amount, cur);
      break;
    case 'income':
      ico = c?.icon ?? '💰';
      title = c ? catName(c) : T('Дохід');
      cls = 'pos';
      amt = '+' + fmt(t.amount, cur);
      break;
    case 'transfer': {
      const to = m.acc.get(t.toAccountId);
      ico = '⇄';
      title = T('Переказ');
      amt = fmt(t.amount, cur);
      if (to && to.currency !== cur) amt += `<small>→ ${fmt(t.toAmount ?? t.amount, to.currency)}</small>`;
      break;
    }
    case 'adjust':
      ico = '⚖️';
      title = T('Звірка балансу');
      cls = t.amount < 0 ? 'neg' : 'pos';
      amt = fmt(t.amount, cur, { sign: true });
      break;
    case 'debt': {
      ico = d?.kind === 'loan' ? '🏦' : '🤝';
      title = `${S.debtActionLabel(d?.dir, t.debtAction, d?.kind)}: ${d?.person ?? '?'}`;
      const v = t.amount + (t.fee || 0);
      if (t.accountId) {
        const out = S.debtMoneyOut(d?.dir, t.debtAction);
        cls = out ? 'neg' : 'pos';
        amt = (out ? '−' : '+') + fmt(v, cur);
      } else amt = fmt(v, cur);
      if (t.fee) amt += `<small>${T('комісія {sum}', { sum: fmt(t.fee, cur) })}</small>`;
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
      : (a?.name ?? (t.type === 'expense' && d ? T('частинами') + ' · ' + d.person : T('без руху коштів')));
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
        <span class="bar-label"><span>${c ? esc(`${c.icon} ${catName(c)}`) : T('Без категорії')}</span>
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

/* ---------- Встановлення на телефон ---------- */

const INSTALL_HINT_KEY = 'balance.installHintClosed';
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// iPadOS видає себе за Mac, тож відрізняємо його за сенсорним екраном.
const isIOS = () => /iP(hone|od|ad)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const SHARE_ICON =
  '<svg class="share-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M7 11H5.5v9.5h13V11H17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const iosInstallText = () => T('Натисни «Поділитися» {icon}, потім «На початковий екран».', { icon: SHARE_ICON });

// Android/Chrome: системну пропозицію не ховаємо, але зберігаємо подію, щоб показати й свою кнопку.
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  installPrompt = e;
  if (route() === 'settings' && !sheetOpen) render();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  toast(T('Застосунок встановлено'));
  render();
});

/** На iPhone браузер сам не пропонує встановлення, а дані у вкладці Safari можуть стертися — підказуємо. */
function installHint() {
  if (!isIOS() || isStandalone() || localStorage.getItem(INSTALL_HINT_KEY)) return '';
  return `<div class="hint install-hint">
    <button class="icon-btn flat sm" data-act="install-hint-close" aria-label="${T('Закрити')}">✕</button>
    <b>📲 ${T('Встанови на початковий екран')}</b>
    <span>${iosInstallText()}</span>
    <span class="muted small">${T('У вкладці Safari дані можуть стертися, якщо тиждень не відкривати сайт. Встановленого застосунку це не стосується.')}</span>
  </div>`;
}

function installRow() {
  if (isStandalone()) return '';
  if (installPrompt) return `<button class="btn block mt" data-act="install">📲 ${T('Встановити застосунок')}</button>`;
  if (isIOS()) return `<p class="muted small mt">📲 ${T('Щоб встановити застосунок:')} ${iosInstallText()}</p>`;
  return '';
}

function viewHome() {
  const s = S.state;
  if (!s.accounts.length) {
    return `${installHint()}<div class="empty">
      <div class="empty-ico">👛</div>
      <h2>${T('Почнімо з рахунків')}</h2>
      <p class="muted">${T('Додай готівку, картки, накопичення — з поточними залишками.')}</p>
      <button class="btn primary" data-act="new-account">${T('Додати рахунок')}</button>
      <p class="muted small">${T('або')} <button class="link" data-act="import-json">${T('віднови з резервної копії')}</button></p>
      <p class="muted small">${langSwitch()}</p>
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
    s.txs.length >= 5 && daysSinceBackup >= 7
      ? `<div class="hint backup-hint"><span>💾 ${
          s.lastBackup
            ? tp(Math.floor(daysSinceBackup), 'Остання копія — {n} день тому.|Остання копія — {n} дні тому.|Остання копія — {n} днів тому.')
            : T('Копії ще не було.')
        } ${T('Дані зберігаються лише на цьому телефоні.')}</span>
         <button class="btn sm" data-act="backup">${canShareBackup() ? T('Зберегти в Google Drive') : T('Зберегти копію')}</button></div>`
      : '';

  const due = S.dueRecurring();
  return `
    ${installHint()}
    ${backupHint}
    <section class="card hero">
      <div class="muted small">${T('Капітал')}</div>
      <div class="big ${nw.total < 0 ? 'neg' : ''}">${fmt(nw.total, base)}</div>
      <div class="hero-parts">
        <span>${T('Рахунки')} <b>${fmt(nw.accounts, base)}</b></span>
        ${nw.lent ? `<span>${T('Мені винні')} <b class="pos">${fmt(nw.lent, base)}</b></span>` : ''}
        ${nw.owe ? `<span>${T('Я винен')} <b class="neg">${fmt(nw.owe, base)}</b></span>` : ''}
      </div>
    </section>
    ${due.length ? recurringCard(due) : ''}
    <section class="card">
      <div class="card-head"><h3>${T('Рахунки')}</h3><span class="head-links">${
        monoReady() ? `<button class="link" data-act="mono-import">⇣ ${T('Моно')}</button>` : ''
      }<button class="link" data-act="new-account">${T('+ Додати')}</button></span></div>
      <div class="list">${activeAccounts().map((a) => accountRow(a, bal[a.id])).join('')}</div>
    </section>
    <section class="card">
      <div class="card-head"><h3>${monthLabel(month)}</h3><button class="link" data-act="report-now">${T('Звіт →')}</button></div>
      <div class="kpis">
        <div><div class="muted small">${T('Витрати')}</div><div class="kpi neg">${fmt(st.expense, base)}</div></div>
        <div><div class="muted small">${T('Доходи')}</div><div class="kpi pos">${fmt(st.income, base)}</div></div>
      </div>
      ${catBars(top, st.expense, m.cat, month, T('Цього місяця витрат ще немає. Натисни «+», щоб додати.'))}
    </section>
    ${limitsCard(month, 4)}
    ${due.length ? '' : recurringCard(due)}`;
}

/* ---------- Ліміти ---------- */

const wholeUnits = (c) => Math.floor(c / 100) * 100;

function limitNote(x) {
  const base = S.state.baseCurrency;
  if (x.left < 0) return T('перевищено на {sum}', { sum: fmt(-x.left, base) });
  const perDay = wholeUnits(x.perDay);
  return T('лишилось {sum}', { sum: fmt(x.left, base) }) + (perDay ? ' · ' + T('≈ {sum} на день', { sum: fmt(perDay, base) }) : '');
}

function limitRow(x, month) {
  const base = S.state.baseCurrency;
  const pace = x.elapsed > 0 && x.elapsed < 1 ? `<b class="pace" style="left:${(x.elapsed * 100).toFixed(1)}%"></b>` : '';
  return `<button class="bar-row limit ${x.status}" data-act="filter-cat" data-id="${x.cat.id}" data-m="${month}">
    <span class="bar-label"><span>${esc(`${x.cat.icon} ${catName(x.cat)}`)}</span>
      <span>${fmt(x.spent, base)} <span class="muted">${T('з {sum}', { sum: fmt(x.limit, base) })}</span></span></span>
    <span class="bar"><i style="width:${Math.min(100, x.ratio * 100).toFixed(1)}%"></i>${pace}</span>
    <span class="limit-note">${esc(limitNote(x))}</span>
  </button>`;
}

/** Картка лімітів за місяць. На головній — кілька найбільш використаних, у звіті — усі. */
function limitsCard(month, max = Infinity, { empty = false } = {}) {
  const list = S.limitsFor(month);
  if (!list.length) {
    return empty
      ? `<section class="card"><div class="card-head"><h3>${T('Ліміти')}</h3><button class="link" data-act="limits">${T('Задати')}</button></div>
          <p class="muted small">${T('Задай місячні ліміти для категорій — тут буде видно, скільки ще можна витратити і чи не забагато йде.')}</p></section>`
      : '';
  }
  const shown = list.slice(0, max);
  const over = list.filter((x) => x.status === 'over').length;
  return `<section class="card">
    <div class="card-head"><h3>${T('Ліміти')}${over ? ` <span class="neg small">· ${T('перевищено {n}', { n: over })}</span>` : ''}</h3>
      <button class="link" data-act="limits">${T('Змінити')}</button></div>
    <div class="bars">${shown.map((x) => limitRow(x, month)).join('')}</div>
    ${list.length > shown.length ? `<button class="link" data-act="report-now">${T('Усі ліміти ({n}) →', { n: list.length })}</button>` : ''}
  </section>`;
}

function openLimits() {
  const s = S.state;
  const base = s.baseCurrency;
  const avg = S.avgSpend(3);
  const cats = s.categories.filter((c) => c.kind === 'expense');
  openSheet(
    T('Ліміти на місяць'),
    `<form class="form" novalidate autocomplete="off">
      <p class="muted small">${T('Скільки готовий витрачати на категорію щомісяця, у {cur}. Порожнє поле — без ліміту. Сіра підказка — скільки в середньому йшло за останні 3 місяці.', { cur: esc(S.sym(base)) })}</p>
      <div class="limit-list">${cats
        .map(
          (c) => `<label class="limit-field"><span>${esc(c.icon)} ${esc(catName(c))}</span>
            <input name="l-${c.id}" inputmode="decimal" value="${S.centsToInput(c.limit)}"
              placeholder="${avg.get(c.id) ? '≈ ' + esc(fmt(wholeUnits(avg.get(c.id)), base)) : '—'}"></label>`,
        )
        .join('')}</div>
      <div class="actions"><button class="btn primary grow">${T('Зберегти')}</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const limits = new Map();
        for (const c of cats) {
          const inp = f.elements['l-' + c.id];
          const v = inp.value.trim() ? S.parseAmount(inp.value) : 0;
          if (Number.isNaN(v) || v < 0) return invalid(inp, T('Не вдалося розібрати ліміт «{name}»', { name: catName(c) }));
          limits.set(c.id, v);
        }
        commit((st) => {
          for (const c of st.categories) {
            if (!limits.has(c.id)) continue;
            if (limits.get(c.id)) c.limit = limits.get(c.id);
            else delete c.limit;
          }
        });
        closeSheet();
        toast(T('Ліміти збережено'));
      });
    },
  );
}

/** Як показати шаблон регулярного платежу: іконка, назва, валюта, сума. */
function recInfo(r, m, info) {
  if (r.type === 'debt') {
    const d = m.debt.get(r.debtId);
    const body = Math.min(r.amount, Math.max(info[r.debtId]?.balance ?? 0, 0));
    return { ico: '🏦', title: d?.person ?? T('Кредит'), cur: d?.currency, amount: body + (r.fee || 0), sign: '−', cls: 'neg' };
  }
  const a = m.acc.get(r.accountId);
  const cur = a?.currency ?? S.state.baseCurrency;
  if (r.type === 'transfer') {
    const to = m.acc.get(r.toAccountId);
    return { ico: '⇄', title: r.note || `${a?.name ?? '?'} → ${to?.name ?? '?'}`, cur, amount: r.amount, sign: '', cls: '' };
  }
  const c = m.cat.get(r.categoryId);
  const inc = r.type === 'income';
  return {
    ico: c?.icon ?? (inc ? '💰' : '📦'),
    title: r.note || catName(c) || (inc ? T('Дохід') : T('Витрата')),
    cur, amount: r.amount, sign: inc ? '+' : '−', cls: inc ? 'pos' : 'neg',
  };
}

function dueRow(r, m, info) {
  const x = recInfo(r, m, info);
  const dl = dueLabel(r.next);
  const acc = m.acc.get(r.accountId)?.name;
  return `<div class="row rec">
    <button class="row-main" data-act="pay-rec" data-id="${r.id}">
      <span class="ico">${esc(x.ico)}</span>
      <span class="grow"><span class="title">${esc(x.title)}</span>
        <span class="sub ${dl.cls}">${esc([dl.text, acc].filter(Boolean).join(' · '))}</span></span>
      <span class="amt ${x.cls}">${x.sign}${fmt(x.amount, x.cur)}</span>
    </button>
    <button class="icon-btn flat sm ok" data-act="pay-rec-now" data-id="${r.id}" aria-label="${esc(T('Сплачено: {name}', { name: x.title }))}">✓</button>
  </div>`;
}

function recurringCard(due) {
  const s = S.state;
  const m = maps();
  const info = S.debtInfo();
  const active = s.recurring.filter((r) => r.next && S.recurringActive(r, info));
  let body;
  if (due.length) body = `<div class="list">${due.map((r) => dueRow(r, m, info)).join('')}</div>`;
  else if (active.length) {
    const next = active.reduce((a, b) => (b.next < a.next ? b : a));
    body = `<p class="muted small">${esc(T('Найближчого тижня платежів немає. Далі: {name}, {date}.', { name: recInfo(next, m, info).title, date: fmtShort(next.next) }))}</p>`;
  } else {
    body = `<p class="muted small">${T('Підписки, комуналка, оренда, розстрочки — додай їх, і тут буде видно, що й коли платити.')}</p>`;
  }
  return `<section class="card">
    <div class="card-head"><h3>${due.length ? T('Найближчі платежі') : T('Регулярні платежі')}</h3>
      <button class="link" data-act="recurring">${active.length ? T('Усі →') : T('+ Додати')}</button></div>
    ${body}
  </section>`;
}

function viewTxs() {
  const s = S.state;
  const f = ui.filter;
  const opt = (v, l, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`;
  const catOpts = (kind) =>
    s.categories.filter((c) => c.kind === kind).map((c) => opt(c.id, `${c.icon} ${catName(c)}`, f.category)).join('');
  return `${monthNav()}
    <div class="filters">
      <input type="search" placeholder="${T('Пошук: коментар, #тег, категорія')}" data-filter="q" value="${esc(f.q)}" enterkeyhint="search">
      <select data-filter="account">${opt('', T('Усі рахунки'), f.account)}${s.accounts.map((a) => opt(a.id, a.name, f.account)).join('')}</select>
      <select data-filter="category">${opt('', T('Усі категорії'), f.category)}
        <optgroup label="${T('Витрати')}">${catOpts('expense')}</optgroup>
        <optgroup label="${T('Доходи')}">${catOpts('income')}</optgroup>
        ${opt('__none', T('Без категорії'), f.category)}</select>
      <select data-filter="tag">${opt('', T('Усі теги'), f.tag)}${S.allTags().map((t) => opt(t, '#' + t, f.tag)).join('')}</select>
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
          catName(m.cat.get(t.categoryId)),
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
      filtered ? T('Нічого не знайдено') : T('Цього місяця операцій ще немає')
    }</p>${filtered ? `<button class="btn" data-act="clear-filter">${T('Скинути фільтри')}</button>` : ''}</div>`;
    return;
  }

  const base = s.baseCurrency;
  const curOf = S.currencyOf();
  const expBase = (t) => S.convert(S.expenseOf(t), curOf(t));
  let exp = 0;
  let inc = 0;
  const groups = new Map();
  for (const t of list) {
    exp += expBase(t);
    if (t.type === 'income') inc += S.convert(t.amount, curOf(t));
    if (!groups.has(t.date)) groups.set(t.date, []);
    groups.get(t.date).push(t);
  }
  el.innerHTML =
    `<div class="totals">
      <span>${T('Витрати')} <b class="neg">${fmt(exp, base)}</b></span>
      <span>${T('Доходи')} <b class="pos">${fmt(inc, base)}</b></span>
      ${filtered ? `<button class="link" data-act="clear-filter">${T('Скинути фільтри')}</button>` : ''}
    </div>` +
    [...groups]
      .map(([d, items]) => {
        const dayExp = items.reduce((x, t) => x + expBase(t), 0);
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
      <h2>${T('Боргів немає')}</h2>
      <p class="muted">${T('Тут будуть гроші, які ти позичив або взяв у борг, а також покупки частинами й розстрочки.')}</p>
      <button class="btn primary" data-act="new-debt">${T('Записати борг')}</button>
      <button class="btn" data-act="new-loan">${T('Кредит або розстрочка')}</button>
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
  const loans = active.filter((d) => d.kind === 'loan');
  const lent = active.filter((d) => d.dir === 'lent' && d.kind !== 'loan');
  const owe = active.filter((d) => d.dir === 'owe' && d.kind !== 'loan');
  const recs = new Map(s.recurring.filter((r) => r.debtId).map((r) => [r.debtId, r]));
  return `
    <div class="grid2">
      <button class="btn primary" data-act="new-debt">${T('+ Борг')}</button>
      <button class="btn primary" data-act="new-loan">${T('+ Кредит')}</button>
    </div>
    ${
      loans.length
        ? `<section class="card">
            <div class="card-head"><h3>${T('Кредити й розстрочки')}</h3><b class="neg">${fmt(sum(loans), base)}</b></div>
            <div class="list">${loans
              .sort((a, b) => (recs.get(a.id)?.next || '9').localeCompare(recs.get(b.id)?.next || '9'))
              .map((d) => loanRow(d, info[d.id], recs.get(d.id)))
              .join('')}</div>
          </section>`
        : ''
    }
    ${section(T('Мені винні'), lent, 'pos')}
    ${section(T('Я винен'), owe, 'neg')}
    ${!active.length ? `<p class="muted center">${T('Активних боргів немає 🎉')}</p>` : ''}
    ${
      closed.length
        ? `<details class="card"><summary>${T('Закриті ({n})', { n: closed.length })}</summary>
            <div class="list">${closed.map((d) => (d.kind === 'loan' ? loanRow(d, info[d.id]) : debtRow(d, info[d.id]))).join('')}</div></details>`
        : ''
    }`;
}

function debtRow(d, i) {
  const overdue = i.balance > 0 && d.due && d.due < S.today();
  const due = d.due && i.balance > 0 ? (overdue ? T('⚠️ прострочено, {date}', { date: fmtDate(d.due) }) : T('до {date}', { date: fmtDate(d.due) })) : '';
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
      i.repaid && i.balance > 0 ? `<small>${T('з {sum}', { sum: fmt(i.total, d.currency) })}</small>` : ''
    }</span>
  </button>`;
}

function loanRow(d, i, r) {
  const open = i.balance > 0;
  const dl = open && r?.next ? dueLabel(r.next) : null;
  const pay = r ? Math.min(r.amount, Math.max(i.balance, 0)) + (r.fee || 0) : 0;
  const sub = [
    dl ? `${r.next <= S.today() ? dl.text : fmtShort(r.next)}: ${fmt(pay, d.currency)}` : '',
    d.parts ? T('{n} з {total}', { n: i.payments, total: d.parts }) : '',
  ].filter(Boolean).join(' · ');
  const pct = i.total ? Math.min(100, Math.round((i.repaid / i.total) * 100)) : 0;
  return `<button class="row" data-act="debt" data-id="${d.id}">
    <span class="ico">🏦</span>
    <span class="grow">
      <span class="title">${esc(d.person)}</span>
      ${sub ? `<span class="sub ${dl?.cls ?? ''}">${esc(sub)}</span>` : ''}
      ${open ? `<span class="progress"><i style="width:${pct}%"></i></span>` : ''}
    </span>
    <span class="amt">${open ? fmt(i.balance, d.currency) : T('Закрито ✓')}${
      open && i.repaid ? `<small>${T('з {sum}', { sum: fmt(i.total, d.currency) })}</small>` : ''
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
        <div><div class="muted small">${T('Витрати')}</div><div class="kpi neg">${fmt(st.expense, base)}</div></div>
        <div><div class="muted small">${T('Доходи')}</div><div class="kpi pos">${fmt(st.income, base)}</div></div>
        <div><div class="muted small">${T('Різниця')}</div><div class="kpi">${fmt(st.income - st.expense, base, { sign: true })}</div></div>
      </div>
      <p class="muted small">${T('У середньому {sum} на день', { sum: fmt(Math.round(st.expense / days), base) })}</p>
    </section>
    ${
      st.loanPaid
        ? `<section class="card"><div class="card-head"><h3>${T('Платежі по кредитах')}</h3><b>${fmt(st.loanPaid, base)}</b></div>
            <p class="muted small">${st.loanFees ? T('З них комісії й відсотки {sum} — вони у витратах.', { sum: fmt(st.loanFees, base) }) + ' ' : ''}${T(
              'Решта — повернення боргу: покупки частинами вже пораховані у витратах у день покупки.',
            )}</p></section>`
        : ''
    }
    ${limitsCard(ui.month, Infinity, { empty: true })}
    <section class="card"><h3>${T('Витрати за категоріями')}</h3>
      ${catBars(sorted(st.byCat), st.expense, m.cat, ui.month, T('Витрат за цей місяць немає'))}</section>
    ${
      tags.length
        ? `<section class="card"><h3>${T('Витрати за тегами')}</h3><div class="bars">${tags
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
        ? `<section class="card"><h3>${T('Доходи')}</h3>${catBars(sorted(st.incByCat), st.income, m.cat, ui.month, '')}</section>`
        : ''
    }
    <section class="card">
      <div class="card-head"><h3>${T('Останні 6 місяців')}</h3>
        <div class="legend"><span><i class="neg-bg"></i>${T('витрати')}</span><span><i class="pos-bg"></i>${T('доходи')}</span></div></div>
      <div class="trend">${trend
        .map(
          (x) => `<button class="col ${x.k === ui.month ? 'cur' : ''}" data-act="set-month" data-m="${x.k}"
            aria-label="${monthLabel(x.k)}: ${T('витрати')} ${fmt(x.expense, base)}, ${T('доходи')} ${fmt(x.income, base)}">
            <span class="pair"><i style="height:${(x.expense / max) * 100}%"></i><i class="inc" style="height:${(x.income / max) * 100}%"></i></span>
            <span class="lbl">${MONTHS_SHORT[+x.k.slice(5) - 1]}</span></button>`,
        )
        .join('')}</div>
    </section>`;
}

const langSwitch = () =>
  `<select data-set="lang" aria-label="${T('Мова')}">${Object.entries(LANGS)
    .map(([k, v]) => `<option value="${k}" ${k === lang ? 'selected' : ''}>${v}</option>`)
    .join('')}</select>`;

function viewSettings() {
  const s = S.state;
  const used = [...new Set([s.baseCurrency, ...s.accounts.map((a) => a.currency), ...s.debts.map((d) => d.currency)])].filter(
    (c) => c !== 'UAH',
  );
  const bal = S.balances();
  const catChips = (kind) =>
    s.categories
      .filter((c) => c.kind === kind)
      .map((c) => `<button class="chip-btn" data-act="edit-cat" data-id="${c.id}">${esc(c.icon)} ${esc(catName(c))}</button>`)
      .join('');
  return `
    <section class="card">
      <label class="field"><span class="label">${T('Мова')}${lang === 'en' ? '' : ' · Language'}</span>${langSwitch()}</label>
      ${installRow()}
    </section>
    <section class="card">
      <h3>${T('Валюта')}</h3>
      <label class="field"><span class="label">${T('Основна валюта (для капіталу і звітів)')}</span>
        <select data-set="baseCurrency">${Object.keys(S.CURRENCIES)
          .map((c) => `<option ${c === s.baseCurrency ? 'selected' : ''}>${c}</option>`)
          .join('')}</select></label>
      <div class="card-head mt"><span class="label">${T('Курси, ₴ за одиницю')}</span><button class="link" data-act="fetch-rates">${T('Оновити з НБУ')}</button></div>
      ${
        used.length
          ? used
              .map(
                (c) => `<label class="rate-row"><span>${c}</span>
                  <input data-rate="${c}" inputmode="decimal" value="${s.rates[c] ?? ''}"></label>`,
              )
              .join('')
          : `<p class="muted small">${T('Усі рахунки в гривні — курси не потрібні.')}</p>`
      }
      <p class="muted small">${s.ratesDate ? T('Курс НБУ на {date}', { date: esc(s.ratesDate) }) : T('Курси ще не завантажувались')}</p>
    </section>
    <section class="card">
      <div class="card-head"><h3>${T('Рахунки')}</h3><span class="head-links">${
        monoReady() ? `<button class="link" data-act="mono-import">⇣ ${T('Моно')}</button>` : ''
      }<button class="link" data-act="new-account">${T('+ Додати')}</button></span></div>
      <div class="list">${s.accounts.map((a) => accountRow(a, bal[a.id])).join('') || `<p class="muted small">${T('Рахунків ще немає')}</p>`}</div>
    </section>
    ${monoSection()}
    <section class="card">
      <div class="card-head"><h3>${T('Категорії витрат')}</h3><button class="link" data-act="new-cat" data-kind="expense">${T('+ Додати')}</button></div>
      <div class="chips">${catChips('expense')}</div>
      <button class="btn block mt" data-act="limits">🎯 ${T('Ліміти на місяць')}</button>
      <div class="card-head mt"><h3>${T('Категорії доходів')}</h3><button class="link" data-act="new-cat" data-kind="income">${T('+ Додати')}</button></div>
      <div class="chips">${catChips('income')}</div>
    </section>
    <section class="card">
      <h3>${T('Дані')}</h3>
      <p class="muted small">${T('Усе зберігається лише на цьому пристрої. Зберігай копію в Google Drive хоча б раз на тиждень.')}
        ${s.lastBackup ? T('Остання: {date}.', { date: fmtDate(s.lastBackup) }) : T('Копій ще не було.')}</p>
      <div class="btn-col">
        ${
          canShareBackup()
            ? `<button class="btn primary" data-act="backup">📤 ${T('Поділитися копією')}<small>${T('Google Drive, Telegram, пошта…')}</small></button>
               <button class="btn" data-act="export-json">💾 ${T('Завантажити файл копії')}</button>`
            : `<button class="btn" data-act="export-json">💾 ${T('Зберегти резервну копію')}</button>`
        }
        <button class="btn" data-act="import-json">📂 ${T('Відновити з копії')}</button>
        <button class="btn" data-act="snapshots">🕘 ${T('Знімки на телефоні')}</button>
        <button class="btn" data-act="export-csv">📄 ${T('Експорт операцій у CSV')}</button>
        <button class="btn danger" data-act="wipe">${T('Видалити всі дані')}</button>
      </div>
      <p class="muted small">${[
        tp(s.txs.length, '{n} операція|{n} операції|{n} операцій'),
        tp(s.accounts.length, '{n} рахунок|{n} рахунки|{n} рахунків'),
        tp(s.debts.length, '{n} борг|{n} борги|{n} боргів'),
      ].join(' · ')}${ui.persisted === true ? ' · ' + T('сховище захищене від очищення') : ''}</p>
    </section>`;
}

/* ---------- Нижня шторка (sheet) ---------- */

let sheetOpen = false;
let popResolve = null;

function openSheet(title, body, mount) {
  sheetRoot.innerHTML = `<div class="backdrop" data-act="close-sheet"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-head"><h2>${esc(title)}</h2>
        <button class="icon-btn flat" data-act="close-sheet" aria-label="${T('Закрити')}">✕</button></div>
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

/**
 * Форма операції.
 * opts.template — шаблон регулярного платежу ({} — новий): форма зберігає шаблон, а не операцію.
 * opts.due — шаблон, за яким зараз платимо: після збереження графік зсувається.
 */
function openTxForm(tx, preset = {}, opts = {}) {
  const s = S.state;
  if (!s.accounts.length) {
    toast(T('Спочатку додай рахунок'));
    return openAccountForm();
  }
  if (tx?.type === 'debt' || (tx?.type === 'expense' && tx.debtId)) return openDebt(tx.debtId);
  if (tx?.type === 'adjust') return openAdjust(tx);

  const tpl = opts.template;
  const due = opts.due;
  const src = tpl?.id ? { ...tpl, date: tpl.next } : tx;
  const list = s.accounts.filter((a) => !a.archived || a.id === src?.accountId || a.id === src?.toAccountId);
  const t = src
    ? { ...src, tags: src.tags || [], note: src.note || '', categoryId: src.categoryId || '' }
    : {
        type: preset.type || 'expense',
        date: preset.date || S.today(),
        amount: preset.amount,
        accountId:
          preset.accountId || (list.some((a) => a.id === s.lastAccountId) ? s.lastAccountId : list[0]?.id),
        toAccountId: preset.toAccountId,
        toAmount: preset.toAmount,
        categoryId: preset.categoryId || '',
        tags: preset.tags || [],
        note: preset.note || '',
      };
  t.toAccountId ||= list.find((a) => a.id !== t.accountId)?.id || '';
  const cats = (kind) =>
    s.categories
      .filter((c) => c.kind === kind)
      .map(
        (c) => `<label class="cat"><input type="radio" name="cat-${kind}" value="${c.id}" ${c.id === t.categoryId ? 'checked' : ''}>
          <span><i>${esc(c.icon)}</i>${esc(catName(c))}</span></label>`,
      )
      .join('');
  const sugg = S.topTags(12);
  const quick = src || due
    ? ''
    : `<div class="quick">
        <input name="quick" placeholder="${esc(T('кава 85 моно #робота'))}" enterkeyhint="done" autocapitalize="off" spellcheck="false" aria-label="${T('Швидке введення')}">
        <div class="quick-preview" data-qp></div>
        <details class="quick-help"><summary>${T('Як писати')}</summary>
          <p>${T('Сума, на що, рахунок, #теги і дата — у будь-якому порядку. Решта слів стане коментарем.')}</p>
          <ul>${[
            ['обід 230 моно', 'витрата, категорія вгадається'],
            ['таксі 180 вчора #робота', 'дата: вчора, позавчора, 28.11'],
            ['+45000 зп', 'дохід (плюс перед сумою)'],
            ['моно > готівка 2000', 'переказ'],
            ['моно > долари 20000 440', 'обмін: скільки списано і зараховано'],
            ['кава 5$ · 1,5к · 230+40', 'валюта, тисячі, сума кількох'],
          ]
            .map(([ex, what]) => `<li><b>${esc(T(ex))}</b> — ${T(what)}</li>`)
            .join('')}</ul>
          <p>${T('Рахунок впізнається за будь-яким словом назви або скороченням з налаштувань рахунку. Категорії вчаться з твоїх попередніх записів.')}
            ${T('Можна писати українською або англійською.')}</p>
        </details>
      </div>`;
  const body = `<form class="form" data-type="${t.type}" novalidate autocomplete="off">
    ${quick}
    <div class="seg">${[
      ['expense', 'Витрата'],
      ['income', 'Дохід'],
      ['transfer', 'Переказ'],
    ]
      .map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${T(l)}</span></label>`)
      .join('')}</div>
    <div class="amount-row"><input name="amount" class="amount" inputmode="decimal" placeholder="0" value="${S.centsToInput(t.amount)}"><span class="cur" data-cur></span></div>
    <div class="field"><span class="label"><span class="only-transfer">${T('З рахунку')}</span><span class="not-transfer">${T('Рахунок')}</span></span>
      <div class="chips scroll">${accChips(list, 'accountId', t.accountId)}</div></div>
    <div class="field only-transfer"><span class="label">${T('На рахунок')}</span>
      <div class="chips scroll">${accChips(list, 'toAccountId', t.toAccountId)}</div></div>
    <label class="field only-transfer only-xcur"><span class="label">${T('Зараховано')} <span data-tocur></span></span>
      <input name="toAmount" inputmode="decimal" placeholder="0" value="${t.toAmount != null ? S.centsToInput(t.toAmount) : ''}"></label>
    <div class="field only-expense"><span class="label">${T('Категорія')}</span><div class="cats">${cats('expense')}</div></div>
    <div class="field only-income"><span class="label">${T('Категорія')}</span><div class="cats">${cats('income')}</div></div>
    <div class="field"><span class="label">${T('Теги')}</span>
      <input name="tags" placeholder="${esc(T('#відпустка #робота'))}" value="${esc(t.tags.map((x) => '#' + x).join(' '))}">
      ${
        sugg.length
          ? `<div class="chips scroll">${sugg
              .map((x) => `<button type="button" class="chip-btn ${t.tags.includes(x) ? 'on' : ''}" data-tag="${esc(x)}">#${esc(x)}</button>`)
              .join('')}</div>`
          : ''
      }</div>
    <div class="grid2">
      <label class="field"><span class="label">${tpl ? T('Наступний платіж') : T('Дата')}</span><input type="date" name="date" value="${t.date}"></label>
      <label class="field"><span class="label">${tpl ? T('Назва / коментар') : T('Коментар')}</span><input name="note" value="${esc(t.note)}"
        ${tpl ? `placeholder="${T('напр. Netflix')}"` : ''}></label>
    </div>
    ${
      tx || due
        ? ''
        : `<label class="field"><span class="label">${T('Повторювати')}</span><select name="repeat">
            ${tpl ? '' : `<option value="">${T('Ні, один раз')}</option>`}
            ${Object.entries(S.FREQS)
              .map(([k, v]) => `<option value="${k}" ${tpl && (tpl.freq || 'month') === k ? 'selected' : ''}>${v}</option>`)
              .join('')}</select></label>`
    }
    <div class="actions">
      ${tx || tpl?.id ? `<button type="button" class="btn danger" data-del>${T('Видалити')}</button>` : ''}
      ${due ? `<button type="button" class="btn" data-skip>${T('Пропустити')}</button>` : ''}
      <button class="btn primary grow">${tx || tpl ? T('Зберегти') : T('Додати')}</button>
    </div>
  </form>`;

  const title = T(tpl ? (tpl.id ? 'Регулярний платіж' : 'Новий регулярний платіж') : due ? 'Платіж за графіком' : tx ? 'Операція' : 'Нова операція');
  openSheet(title, body, (el) => {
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
      if (tpl) {
        if (!confirm(T('Видалити регулярний платіж? Уже записані операції залишаться.'))) return;
        commit((st) => (st.recurring = st.recurring.filter((x) => x.id !== tpl.id)));
        return openRecurringList();
      }
      if (!confirm(T('Видалити цю операцію?'))) return;
      commit((st) => (st.txs = st.txs.filter((x) => x.id !== tx.id)));
      closeSheet();
      toast(T('Видалено'));
    });
    $('[data-skip]', f)?.addEventListener('click', () => {
      const until = fmtShort(S.addPeriod(due.next, due.freq, due.day));
      commit((st) => advanceRecurring(st, due.id));
      closeSheet();
      toast(T('Пропущено до {date}', { date: until }));
    });

    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const type = radio(f, 'type');
      const amount = S.parseAmount(f.elements.amount.value);
      if (!(amount > 0)) return invalid(f.elements.amount, T('Вкажи суму'));
      const accountId = radio(f, 'accountId');
      if (!accountId) return toast(T('Обери рахунок'));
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
        if (!toId || toId === accountId) return toast(T('Обери інший рахунок для зарахування'));
        rec.toAccountId = toId;
        if (f.classList.contains('xcur')) {
          const ta = S.parseAmount(f.elements.toAmount.value);
          if (!(ta > 0)) return invalid(f.elements.toAmount, T('Вкажи, скільки зараховано'));
          rec.toAmount = ta;
        }
      } else {
        rec.categoryId = radio(f, 'cat-' + type);
      }
      const freq = f.elements.repeat?.value;
      const template = (next) => {
        const { id, created, date, ...rest } = rec;
        return { ...rest, id: tpl?.id ?? S.uid(), created: tpl?.created ?? Date.now(), freq, day: +rec.date.slice(8), next };
      };
      if (tpl) {
        commit((st) => {
          const r = template(rec.date);
          const i = st.recurring.findIndex((x) => x.id === r.id);
          if (i >= 0) st.recurring[i] = r;
          else st.recurring.push(r);
        });
        toast(T('Збережено'));
        return openRecurringList();
      }
      if (due) rec.recurringId = due.id;
      commit((st) => {
        const i = st.txs.findIndex((x) => x.id === rec.id);
        if (i >= 0) st.txs[i] = rec;
        else st.txs.push(rec);
        st.lastAccountId = accountId;
        if (due) advanceRecurring(st, due.id);
        if (freq) st.recurring.push(template(S.addPeriod(rec.date, freq, +rec.date.slice(8))));
      });
      closeSheet();
      let msg = tx ? T('Збережено') : freq ? T('Додано · далі {freq}', { freq: S.FREQS[freq].toLowerCase() }) : T('Додано');
      const lim = type === 'expense' && rec.categoryId && S.limitsFor(rec.date.slice(0, 7)).find((x) => x.cat.id === rec.categoryId);
      if (lim) msg += ` · ${catName(lim.cat)}: ${limitNote({ ...lim, perDay: 0 })}`;
      toast(msg);
    });

    f.elements.quick?.focus();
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
      preview.innerHTML = `<span class="muted">${T('Напиши, як думаєш, — поля нижче заповняться самі')}</span>`;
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
        : `<b class="warn">${T('сума?')}</b>`,
      type === 'transfer'
        ? esc(`⇄ ${from?.name ?? '?'} → ${to?.name ?? '?'}`) + (f.classList.contains('xcur') && r.toAmount ? ` (${fmt(r.toAmount, to.currency)})` : '')
        : `${cat ? esc(`${cat.icon} ${catName(cat)}`) : `<span class="muted">${T('без категорії')}</span>`} · ${esc(from?.name ?? '?')}`,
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

/* ---------- Регулярні платежі ---------- */

function advanceRecurring(st, id) {
  const r = st.recurring.find((x) => x.id === id);
  if (r) r.next = S.addPeriod(r.next, r.freq, r.day);
}

/** Дата операції за графіком: сама дата платежу, якщо вона вже настала, інакше сьогодні. */
const payDate = (r) => (r.next <= S.today() ? r.next : S.today());

function payRecurring(r) {
  if (r.type === 'debt') {
    const d = S.state.debts.find((x) => x.id === r.debtId);
    return d && openLoanPay(d, r);
  }
  const { id, next, freq, day, created, ...preset } = r;
  openTxForm(null, { ...preset, date: payDate(r) }, { due: r });
}

function payRecurringNow(r) {
  const t = S.txFromRecurring(r, payDate(r));
  const prev = r.next;
  const x = recInfo(r, maps(), S.debtInfo());
  commit((st) => {
    st.txs.push(t);
    advanceRecurring(st, r.id);
  });
  toast(T('Записано: {name}', { name: x.title }), () =>
    commit((st) => {
      st.txs = st.txs.filter((y) => y.id !== t.id);
      const rr = st.recurring.find((y) => y.id === r.id);
      if (rr) rr.next = prev;
    }),
  );
}

function openRecurringList() {
  const s = S.state;
  const m = maps();
  const info = S.debtInfo();
  const list = s.recurring.filter((r) => S.recurringActive(r, info)).sort((a, b) => (a.next || '').localeCompare(b.next || ''));
  let out = 0;
  let inc = 0;
  for (const r of list) {
    const cur = r.type === 'debt' ? m.debt.get(r.debtId)?.currency : m.acc.get(r.accountId)?.currency;
    const v = S.convert(S.perMonth(r), cur ?? s.baseCurrency);
    if (r.type === 'income') inc += v;
    else if (r.type !== 'transfer') out += v;
  }
  const base = s.baseCurrency;
  openSheet(
    T('Регулярні платежі'),
    `${
      list.length
        ? `<p class="muted small">${T('У середньому на місяць: витрати й кредити {out}', { out: `<b class="neg">${fmt(out, base)}</b>` })}${
            inc ? ', ' + T('доходи {sum}', { sum: `<b class="pos">${fmt(inc, base)}</b>` }) : ''
          }</p>`
        : `<p class="muted">${T('Підписки, комуналка, оренда, зарплата — заведи один раз, і на головній буде видно, що скоро платити. Одним дотиком «✓» платіж записується в операції.')}</p>`
    }
    <div class="grid2">
      <button class="btn primary" data-a="new">${T('+ Платіж')}</button>
      <button class="btn" data-a="loan">${T('+ Кредит')}</button>
    </div>
    <div class="list mt">${list
      .map((r) => {
        const x = recInfo(r, m, info);
        const sub = [r.type === 'debt' ? S.FREQS.month : S.FREQS[r.freq], dueLabel(r.next).text, m.acc.get(r.accountId)?.name]
          .filter(Boolean)
          .join(' · ');
        return `<button class="row" data-a="edit" data-id="${r.id}">
          <span class="ico">${esc(x.ico)}</span>
          <span class="grow"><span class="title">${esc(x.title)}</span><span class="sub">${esc(sub)}</span></span>
          <span class="amt ${x.cls}">${x.sign}${fmt(x.amount, x.cur)}</span>
        </button>`;
      })
      .join('')}</div>`,
    (el) =>
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        if (b.dataset.a === 'new') openTxForm(null, {}, { template: {} });
        else if (b.dataset.a === 'loan') openLoanForm();
        else {
          const r = s.recurring.find((x) => x.id === b.dataset.id);
          if (r?.type === 'debt') openDebt(r.debtId);
          else if (r) openTxForm(null, {}, { template: r });
        }
      }),
  );
}

function openAdjust(t) {
  const a = S.state.accounts.find((x) => x.id === t.accountId);
  openSheet(
    T('Звірка балансу'),
    `<div class="acc-head"><div class="muted small">${fmtDate(t.date)} · ${esc(a?.name ?? '?')}</div>
      <div class="big ${t.amount < 0 ? 'neg' : 'pos'}">${fmt(t.amount, a?.currency ?? S.state.baseCurrency, { sign: true })}</div></div>
     <p class="muted small">${T('Автоматичне коригування після звірки балансу. Якщо згадаєш пропущені операції — додай їх і видали це коригування.')}</p>
     <div class="actions"><button class="btn danger grow" data-del>${T('Видалити коригування')}</button></div>`,
    (el) =>
      $('[data-del]', el).addEventListener('click', () => {
        if (!confirm(T('Видалити коригування?'))) return;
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
      <div class="muted small">${accIcon(a)} ${esc(S.ACCOUNT_TYPES[a.type]?.name)}${a.archived ? ' · ' + T('в архіві') : ''}</div>
      <div class="big ${bal < 0 ? 'neg' : ''}">${fmt(bal, a.currency)}</div>
      ${a.currency !== base ? `<div class="muted small">≈ ${fmt(S.convert(bal, a.currency), base)}</div>` : ''}
      ${a.type === 'credit' && a.limit ? `<div class="muted small">${T('Ліміт {sum}', { sum: fmt(a.limit, a.currency) })} · ${T('доступно {sum}', { sum: fmt(a.limit + bal, a.currency) })}</div>` : ''}
    </div>
    <div class="btn-grid">
      <button class="btn" data-a="expense"><b>−</b>${T('Витрата')}</button>
      <button class="btn" data-a="income"><b>+</b>${T('Дохід')}</button>
      <button class="btn" data-a="transfer"><b>⇄</b>${T('Переказ')}</button>
      <button class="btn" data-a="reconcile"><b>⚖️</b>${T('Звірити')}</button>
      <button class="btn" data-a="history"><b>☰</b>${T('Операції')}</button>
      <button class="btn" data-a="edit"><b>✎</b>${T('Змінити')}</button>
    </div>
    ${monoReady() && Object.values(s.mono.links).includes(a.id) ? `<button class="btn block mt" data-a="mono">⇣ ${T('Імпорт з Монобанку')}</button>` : ''}
    ${
      recent.length
        ? `<div class="label mt">${T('Останні операції')}</div><div class="list">${recent.map((t) => txRow(t, m)).join('')}</div>`
        : `<p class="muted small center">${T('Операцій ще немає')}</p>`
    }`,
    (el) =>
      el.addEventListener('click', (e) => {
        const act = e.target.closest('[data-a]')?.dataset.a;
        if (!act) return;
        if (['expense', 'income', 'transfer'].includes(act)) openTxForm(null, { type: act, accountId: id });
        else if (act === 'reconcile') openReconcile(a);
        else if (act === 'mono') openMonoImport();
        else if (act === 'edit') openAccountForm(a);
        else if (act === 'history') {
          ui.filter = { ...EMPTY_FILTER, account: id };
          ui.month = S.monthKey();
          closeSheet().then(() => go('txs'));
        }
      }),
  );
}

function openReconcile(a, actual) {
  const bal = S.balances()[a.id];
  openSheet(
    T('Звірити баланс'),
    `<form class="form" novalidate autocomplete="off">
      <p class="muted">${T('У застосунку зараз {sum}. Введи, скільки фактично на «{name}», і різниця запишеться як коригування.', { sum: `<b>${fmt(bal, a.currency)}</b>`, name: esc(a.name) })}</p>
      <div class="amount-row"><input name="actual" class="amount" inputmode="decimal" value="${S.centsToInput(actual ?? bal)}"><span class="cur">${esc(S.sym(a.currency))}</span></div>
      <div class="actions"><button class="btn primary grow">${T('Зберегти')}</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.elements.actual.select();
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = S.parseAmount(f.elements.actual.value || '0');
        if (Number.isNaN(v)) return invalid(f.elements.actual, T('Не вдалося розібрати суму'));
        const diff = v - bal;
        if (!diff) {
          closeSheet();
          return toast(T('Баланс збігається 👍'));
        }
        commit((st) =>
          st.txs.push({ id: S.uid(), created: Date.now(), type: 'adjust', amount: diff, accountId: a.id, date: S.today(), note: '', tags: [] }),
        );
        closeSheet();
        toast(T('Коригування {sum}', { sum: fmt(diff, a.currency, { sign: true }) }));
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
    isNew ? T('Новий рахунок') : T('Змінити рахунок'),
    `<form class="form" data-acctype="${type}" novalidate autocomplete="off">
      <label class="field"><span class="label">${T('Назва')}</span>
        <input name="name" value="${esc(a?.name ?? '')}" placeholder="${T('напр. Моно чорна')}"></label>
      <div class="field"><span class="label">${T('Тип')}</span><div class="chips">${Object.entries(S.ACCOUNT_TYPES)
        .map(([k, v]) => `<label class="chip"><input type="radio" name="type" value="${k}" ${k === type ? 'checked' : ''}><span>${v.icon} ${v.name}</span></label>`)
        .join('')}</div></div>
      <label class="field"><span class="label">${T('Валюта')}</span>
        <select name="currency" ${hasTx ? 'disabled' : ''}>${Object.keys(S.CURRENCIES)
          .map((c) => `<option ${c === cur ? 'selected' : ''}>${c}</option>`)
          .join('')}</select>
        ${hasTx ? `<span class="muted small">${T('Валюту не змінити: по рахунку вже є операції')}</span>` : ''}</label>
      <label class="field"><span class="label">${T('Поточний баланс')}</span>
        <input name="balance" inputmode="decimal" value="${a ? S.centsToInput(bal) : ''}" placeholder="0">
        <span class="muted small only-credit">${T('Заборгованість по кредитці вводь з мінусом, напр. -3500')}</span></label>
      <label class="field only-credit"><span class="label">${T('Кредитний ліміт')}</span>
        <input name="limit" inputmode="decimal" value="${a?.limit ? S.centsToInput(a.limit) : ''}" placeholder="0"></label>
      <label class="field"><span class="label">${T('Скорочення для швидкого введення')}</span>
        <input name="aliases" value="${esc((a?.aliases ?? []).join(' '))}" placeholder="${T('напр. пк чорна')}" autocapitalize="off">
        <span class="muted small">${T("Необов'язково: будь-яке слово з назви теж спрацює.")}</span></label>
      ${a ? `<label class="check"><input type="checkbox" name="archived" ${a.archived ? 'checked' : ''}> ${T('В архів (сховати з вибору рахунків)')}</label>` : ''}
      <div class="actions">
        ${a && !hasTx ? `<button type="button" class="btn danger" data-del>${T('Видалити')}</button>` : ''}
        <button class="btn primary grow">${isNew ? T('Додати') : T('Зберегти')}</button>
      </div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.addEventListener('change', () => (f.dataset.acctype = radio(f, 'type')));
      if (isNew) f.elements.name.focus();
      $('[data-del]', f)?.addEventListener('click', () => {
        if (!confirm(T('Видалити рахунок «{name}»?', { name: a.name }))) return;
        commit((st) => (st.accounts = st.accounts.filter((x) => x.id !== a.id)));
        closeSheet();
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = f.elements.name.value.trim();
        if (!name) return invalid(f.elements.name, T('Вкажи назву'));
        const newBal = f.elements.balance.value.trim() ? S.parseAmount(f.elements.balance.value) : 0;
        if (Number.isNaN(newBal)) return invalid(f.elements.balance, T('Не вдалося розібрати баланс'));
        const t = radio(f, 'type');
        const limit = t === 'credit' && f.elements.limit.value.trim() ? S.parseAmount(f.elements.limit.value) : 0;
        if (Number.isNaN(limit)) return invalid(f.elements.limit, T('Не вдалося розібрати ліміт'));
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
        toast(isNew ? T('Рахунок додано') : T('Збережено'));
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
    `<label class="chip"><input type="radio" name="accountId" value="" ${chosen === '' ? 'checked' : ''}><span>${T('Без руху коштів')}</span></label>`
  );
}

function openDebtForm() {
  const s = S.state;
  const people = [...new Set(s.debts.map((d) => d.person))];
  openSheet(
    T('Новий борг'),
    `<form class="form" novalidate autocomplete="off">
      <div class="seg">
        <label><input type="radio" name="dir" value="lent" checked><span>${T('Я дав у борг')}</span></label>
        <label><input type="radio" name="dir" value="owe"><span>${T('Я взяв у борг')}</span></label>
      </div>
      <label class="field"><span class="label">${T('Хто')}</span>
        <input name="person" list="people" placeholder="${T("Ім'я")}"><datalist id="people">${people.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
      <div class="amount-row"><input name="amount" class="amount" inputmode="decimal" placeholder="0">
        <select name="currency" class="cur-select">${Object.keys(S.CURRENCIES)
          .map((c) => `<option value="${c}" ${c === s.baseCurrency ? 'selected' : ''}>${esc(S.sym(c))}</option>`)
          .join('')}</select></div>
      <div class="field"><span class="label" data-acc-label>${T('З рахунку')}</span><div class="chips scroll" data-accs></div>
        <span class="muted small">${T('«Без руху коштів» — якщо гроші не проходили через твої рахунки (напр., хтось заплатив за тебе).')}</span></div>
      <div class="grid2">
        <label class="field"><span class="label">${T('Дата')}</span><input type="date" name="date" value="${S.today()}"></label>
        <label class="field"><span class="label">${T('Повернути до')}</span><input type="date" name="due"></label>
      </div>
      <label class="field"><span class="label">${T('Коментар')}</span><input name="note"></label>
      <div class="actions"><button class="btn primary grow">${T('Зберегти')}</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      const box = $('[data-accs]', f);
      const draw = () => {
        const prev = radio(f, 'accountId');
        box.innerHTML = debtAccountsHtml(f.elements.currency.value, prev || s.lastAccountId);
        $('[data-acc-label]', f).textContent = radio(f, 'dir') === 'lent' ? T('З рахунку') : T('На рахунок');
      };
      f.addEventListener('change', (e) => {
        if (e.target.name === 'currency' || e.target.name === 'dir') draw();
      });
      draw();
      f.elements.person.focus();
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const person = f.elements.person.value.trim();
        if (!person) return invalid(f.elements.person, T('Вкажи, хто'));
        const amount = S.parseAmount(f.elements.amount.value);
        if (!(amount > 0)) return invalid(f.elements.amount, T('Вкажи суму'));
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
        toast(T('Борг записано'));
      });
    },
  );
}

function openDebt(id) {
  const s = S.state;
  const d = s.debts.find((x) => x.id === id);
  if (!d) return;
  if (d.kind === 'loan') return openLoan(d);
  const i = S.debtInfo()[id];
  const m = maps();
  const hist = s.txs.filter((t) => t.type === 'debt' && t.debtId === id).sort(byDateDesc);
  const head =
    i.balance <= 0
      ? T(d.dir === 'lent' ? '{name} повернув борг' : 'Ти повернув борг: {name}', { name: d.person })
      : T(d.dir === 'lent' ? '{name} винен тобі' : 'Ти винен: {name}', { name: d.person });
  const meta = [
    T('усього {sum}', { sum: fmt(i.total, d.currency) }),
    i.repaid ? T('повернено {sum}', { sum: fmt(i.repaid, d.currency) }) : '',
    d.due ? T('до {date}', { date: fmtDate(d.due) }) : '',
  ].filter(Boolean).join(' · ');
  openSheet(
    d.person,
    `<div class="acc-head">
      <div class="muted small">${esc(head)}</div>
      <div class="big">${i.balance > 0 ? fmt(i.balance, d.currency) : T('Закрито ✓')}</div>
      <div class="muted small">${meta}</div>
      ${d.note ? `<p>${esc(d.note)}</p>` : ''}
    </div>
    <div class="btn-grid">
      <button class="btn" data-a="decrease"><b>↩︎</b>${d.dir === 'lent' ? T('Мені повернули') : T('Я повернув')}</button>
      <button class="btn" data-a="increase"><b>+</b>${d.dir === 'lent' ? T('Дав ще') : T('Взяв ще')}</button>
      <button class="btn" data-a="edit"><b>✎</b>${T('Змінити')}</button>
    </div>
    <div class="label mt">${T('Історія')}</div>
    <div class="list">${hist
      .map(
        (t) => `<div class="row static">
          <span class="ico">${t.debtAction === 'increase' ? '＋' : '↩︎'}</span>
          <span class="grow"><span class="title">${S.debtActionLabel(d.dir, t.debtAction)}</span>
            <span class="sub">${esc([fmtDate(t.date), m.acc.get(t.accountId)?.name ?? T('без руху коштів'), t.note].filter(Boolean).join(' · '))}</span></span>
          <span class="amt">${fmt(t.amount, d.currency)}</span>
          <button class="icon-btn flat sm" data-del-ev="${t.id}" aria-label="${T('Видалити запис')}">✕</button>
        </div>`,
      )
      .join('')}</div>
    <div class="actions"><button class="btn danger grow" data-a="delete">${T('Видалити борг')}</button></div>`,
    (el) =>
      el.addEventListener('click', (e) => {
        const ev = e.target.closest('[data-del-ev]')?.dataset.delEv;
        if (ev) {
          if (!confirm(T('Видалити цей запис? Баланс рахунку теж зміниться.'))) return;
          commit((st) => (st.txs = st.txs.filter((t) => t.id !== ev)));
          return openDebt(id);
        }
        const act = e.target.closest('[data-a]')?.dataset.a;
        if (act === 'increase' || act === 'decrease') openDebtEvent(d, act);
        else if (act === 'edit') openDebtEdit(d);
        else if (act === 'delete') {
          if (!confirm(T("Видалити борг «{name}» разом з історією? Пов'язані зміни балансів рахунків теж зникнуть.", { name: d.person }))) return;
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
      <p class="muted">${esc(d.person)} · ${T('залишок {sum}', { sum: fmt(Math.max(i.balance, 0), d.currency) })}</p>
      <div class="amount-row"><input name="amount" class="amount" inputmode="decimal" placeholder="0"
        value="${action === 'decrease' && i.balance > 0 ? S.centsToInput(i.balance) : ''}"><span class="cur">${esc(S.sym(d.currency))}</span></div>
      <div class="field"><span class="label">${out ? T('З рахунку') : T('На рахунок')}</span>
        <div class="chips scroll">${debtAccountsHtml(d.currency, S.state.lastAccountId)}</div></div>
      <div class="grid2">
        <label class="field"><span class="label">${T('Дата')}</span><input type="date" name="date" value="${S.today()}"></label>
        <label class="field"><span class="label">${T('Коментар')}</span><input name="note"></label>
      </div>
      <div class="actions"><button class="btn primary grow">${T('Зберегти')}</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.elements.amount.select();
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = S.parseAmount(f.elements.amount.value);
        if (!(amount > 0)) return invalid(f.elements.amount, T('Вкажи суму'));
        if (action === 'decrease' && amount > i.balance && !confirm(T('Сума більша за залишок боргу. Все одно зберегти?'))) return;
        commit((st) =>
          st.txs.push({
            id: S.uid(), created: Date.now(), type: 'debt', debtId: d.id, debtAction: action, amount,
            accountId: radio(f, 'accountId'), date: f.elements.date.value || S.today(), note: f.elements.note.value.trim(), tags: [],
          }),
        );
        toast(action === 'decrease' && amount >= i.balance ? T('Борг закрито 🎉') : T('Записано'));
        openDebt(d.id);
      });
    },
  );
}

function openDebtEdit(d) {
  openSheet(
    T('Змінити борг'),
    `<form class="form" novalidate autocomplete="off">
      <label class="field"><span class="label">${T('Хто')}</span><input name="person" value="${esc(d.person)}"></label>
      <label class="field"><span class="label">${T('Повернути до')}</span><input type="date" name="due" value="${d.due || ''}"></label>
      <label class="field"><span class="label">${T('Коментар')}</span><input name="note" value="${esc(d.note)}"></label>
      <div class="actions"><button class="btn primary grow">${T('Зберегти')}</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const person = f.elements.person.value.trim();
        if (!person) return invalid(f.elements.person, T('Вкажи, хто'));
        commit((st) =>
          Object.assign(st.debts.find((x) => x.id === d.id), { person, due: f.elements.due.value, note: f.elements.note.value.trim() }),
        );
        openDebt(d.id);
      });
    },
  );
}

/* ---------- Кредити й розстрочки ---------- */

const loanRec = (d) => S.state.recurring.find((r) => r.debtId === d.id);
const purchaseTx = (d) => S.state.txs.find((t) => t.type === 'expense' && t.debtId === d.id);

/**
 * Кредит або розстрочка. Три способи завести:
 *  purchase — покупка частинами: уся ціна у витрати в день покупки, рахунок не змінюється;
 *  cash     — гроші в кредит: сума надходить на рахунок (це не дохід — на стільки ж росте борг);
 *  existing — уже сплачую: лише залишок боргу, без витрат і без руху коштів.
 */
function openLoanForm(d) {
  const s = S.state;
  const isNew = !d;
  const rec = d && loanRec(d);
  const buy = d && purchaseTx(d);
  const start = d && s.txs.find((t) => t.type === 'debt' && t.debtId === d.id && t.debtAction === 'increase');
  const mode = buy ? 'purchase' : start?.accountId ? 'cash' : isNew ? 'purchase' : 'existing';
  const accs = activeAccounts().filter((a) => !d || a.currency === d.currency || a.id === rec?.accountId);
  const accSel = rec?.accountId ?? (accs.some((a) => a.id === s.lastAccountId) ? s.lastAccountId : accs[0]?.id);
  const today = S.today();
  const cats = s.categories
    .filter((c) => c.kind === 'expense' && c.role !== 'fees')
    .map(
      (c) => `<label class="cat"><input type="radio" name="cat" value="${c.id}" ${c.id === buy?.categoryId ? 'checked' : ''}>
        <span><i>${esc(c.icon)}</i>${esc(catName(c))}</span></label>`,
    )
    .join('');
  const payment = rec ? rec.amount + (rec.fee || 0) : 0;
  const amount = buy?.amount ?? (mode === 'cash' ? start.amount : 0);
  const MODES = [
    ['purchase', T('Покупка')],
    ['cash', T('Гроші в кредит')],
    ['existing', T('Уже сплачую')],
  ];
  openSheet(
    isNew ? T('Кредит або розстрочка') : T('Змінити кредит'),
    `<form class="form" data-mode="${mode}" novalidate autocomplete="off">
      ${
        isNew
          ? `<div class="seg">${MODES.map(
              ([v, l]) => `<label><input type="radio" name="mode" value="${v}" ${v === mode ? 'checked' : ''}><span>${l}</span></label>`,
            ).join('')}</div>`
          : ''
      }
      <label class="field"><span class="label">${T('Назва')}</span>
        <input name="name" value="${esc(d?.person ?? '')}" placeholder="${T('напр. Телефон частинами, Приват кредит')}"></label>
      <div class="field m m-purchase m-cash"><span class="label"><span class="m m-purchase">${T('Ціна покупки')}</span><span class="m m-cash">${T('Сума кредиту')}</span></span>
        <div class="amount-row"><input name="price" class="amount" inputmode="decimal" placeholder="0" value="${S.centsToInput(amount)}"><span class="cur" data-cur></span></div>
        <span class="muted small m m-purchase">${T('Уся ціна потрапить у витрати в день покупки, а платежі лише зменшуватимуть борг.')}</span>
        <span class="muted small m m-cash">${T('Гроші надійдуть на рахунок. Це не дохід: на стільки ж зросте борг, тож капітал не зміниться. У витрати підуть лише комісії й відсотки.')}</span></div>
      ${
        isNew
          ? `<div class="field m m-existing"><span class="label">${T('Скільки ще лишилось сплатити')}</span>
              <div class="amount-row"><input name="rest" class="amount" inputmode="decimal" placeholder="0"><span class="cur" data-cur></span></div>
              <span class="muted small">${T('Кредит узято раніше, тому записується лише залишок боргу — без витрат і без руху по рахунках.')}</span></div>`
          : ''
      }
      <div class="field m m-purchase"><span class="label">${T('Категорія покупки')}</span><div class="cats">${cats}</div></div>
      <div class="field m m-cash"><span class="label">${T('Гроші надійшли на')}</span><div class="chips scroll">${accChips(accs, 'recvId', start?.accountId || accSel)}</div></div>
      <div class="grid2">
        <label class="field m m-purchase m-cash"><span class="label"><span class="m m-purchase">${T('Дата покупки')}</span><span class="m m-cash">${T('Дата видачі')}</span></span>
          <input type="date" name="date" value="${buy?.date ?? start?.date ?? today}"></label>
        <label class="field"><span class="label"><span class="m m-purchase m-cash">${T('Кількість платежів')}</span><span class="m m-existing">${T('Скільки платежів лишилось')}</span></span>
          <input name="parts" inputmode="numeric" placeholder="${T('напр. 10')}" value="${d?.parts || ''}"></label>
      </div>
      <div class="grid2">
        <label class="field"><span class="label">${T('Платіж на місяць')}</span>
          <input name="payment" inputmode="decimal" placeholder="0" value="${S.centsToInput(payment)}"></label>
        <label class="field"><span class="label"><span class="m m-purchase m-existing">${T('З них комісія')}</span><span class="m m-cash">${T('З них відсотки')}</span></span>
          <input name="fee" inputmode="decimal" placeholder="0" value="${S.centsToInput(rec?.fee)}"></label>
      </div>
      <label class="field"><span class="label">${T('Наступний платіж')}</span>
        <input type="date" name="next" value="${rec?.next ?? S.addPeriod(today, 'month')}"></label>
      <div class="field"><span class="label">${T('Платити з')}</span><div class="chips scroll">${accChips(accs, 'accountId', accSel)}</div></div>
      ${
        isNew
          ? `<label class="check m m-purchase"><input type="checkbox" name="first" checked> ${T('Перший платіж списали одразу при покупці')}</label>`
          : ''
      }
      <div class="actions"><button class="btn primary grow">${isNew ? T('Додати') : T('Зберегти')}</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      const accCur = (id) => s.accounts.find((a) => a.id === id)?.currency;
      const cur = () => accCur(radio(f, 'accountId')) ?? s.baseCurrency;
      const curMode = () => (isNew ? radio(f, 'mode') : mode);
      let paymentTouched = !!rec;
      let nextTouched = !!rec;
      f.elements.payment.addEventListener('input', () => (paymentTouched = true));
      f.elements.next.addEventListener('input', () => (nextTouched = true));
      // Наступний платіж — за місяць від покупки чи видачі, доки його не змінили вручну.
      f.elements.date.addEventListener('change', () => {
        if (!nextTouched && f.elements.date.value) f.elements.next.value = S.addPeriod(f.elements.date.value, 'month');
      });
      // Платіж рахується сам: сума / кількість + комісія.
      const autoPayment = () => {
        if (paymentTouched || curMode() === 'existing' || !isNew) return;
        const price = S.parseAmount(f.elements.price.value);
        const parts = parseInt(f.elements.parts.value, 10);
        const fee = S.parseAmount(f.elements.fee.value || '0') || 0;
        f.elements.payment.value = price > 0 && parts > 0 ? S.centsToInput(Math.ceil(price / parts / 100) * 100 + fee) : '';
      };
      const sync = () => {
        f.dataset.mode = curMode();
        for (const c of f.querySelectorAll('[data-cur]')) c.textContent = S.sym(cur());
        autoPayment();
      };
      f.addEventListener('input', (e) => e.target.name !== 'payment' && autoPayment());
      f.addEventListener('change', sync);
      sync();
      if (isNew) f.elements.name.focus();

      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const m = curMode();
        const name = f.elements.name.value.trim();
        if (!name) return invalid(f.elements.name, T('Вкажи назву'));
        const price = m !== 'existing' ? S.parseAmount(f.elements.price.value) : 0;
        if (m !== 'existing' && !(price > 0)) return invalid(f.elements.price, m === 'cash' ? T('Вкажи суму кредиту') : T('Вкажи ціну покупки'));
        const rest = isNew && m === 'existing' ? S.parseAmount(f.elements.rest.value) : 0;
        if (isNew && m === 'existing' && !(rest > 0)) return invalid(f.elements.rest, T('Вкажи залишок боргу'));
        const parts = parseInt(f.elements.parts.value, 10) || 0;
        const total = S.parseAmount(f.elements.payment.value);
        if (!(total > 0)) return invalid(f.elements.payment, T('Вкажи платіж на місяць'));
        const fee = f.elements.fee.value.trim() ? S.parseAmount(f.elements.fee.value) : 0;
        if (!(fee >= 0) || fee >= total) return invalid(f.elements.fee, T('Комісія має бути меншою за платіж'));
        const accountId = radio(f, 'accountId');
        if (!accountId) return toast(T('Обери рахунок для платежів'));
        const currency = cur();
        if (d && currency !== d.currency) return toast(T('Рахунок має бути у валюті кредиту'));
        const recvId = m === 'cash' ? radio(f, 'recvId') : '';
        if (m === 'cash' && !recvId) return toast(T('Обери, куди надійшли гроші'));
        if (m === 'cash' && accCur(recvId) !== currency) return toast(T('Гроші мають надійти на рахунок у тій самій валюті, що й платежі'));
        const next = f.elements.next.value || S.addPeriod(today, 'month');
        const date = f.elements.date.value || today;
        const body = total - fee;
        const schedule = { amount: body, fee, accountId, freq: 'month', day: +next.slice(8), next };

        commit((st) => {
          if (isNew) {
            const debt = { id: S.uid(), person: name, dir: 'owe', kind: 'loan', currency, parts, due: '', note: '', created: Date.now() };
            st.debts.push(debt);
            const base = { created: Date.now(), debtId: debt.id, note: '', tags: [] };
            if (m === 'purchase') {
              st.txs.push({ ...base, id: S.uid(), type: 'expense', amount: price, accountId: '', categoryId: radio(f, 'cat'), date });
              if (f.elements.first.checked) {
                st.txs.push({
                  ...base, id: S.uid(), type: 'debt', debtAction: 'decrease', amount: Math.min(body, price), fee,
                  categoryId: S.feeCategoryId(st), accountId, date,
                });
              }
            } else if (m === 'cash') {
              st.txs.push({ ...base, id: S.uid(), type: 'debt', debtAction: 'increase', amount: price, accountId: recvId, date });
            } else {
              st.txs.push({ ...base, id: S.uid(), type: 'debt', debtAction: 'increase', amount: rest, accountId: '', date: today });
            }
            st.recurring.push({ id: S.uid(), created: Date.now(), type: 'debt', debtId: debt.id, note: '', tags: [], ...schedule });
          } else {
            Object.assign(st.debts.find((x) => x.id === d.id), { person: name, parts });
            const r = st.recurring.find((x) => x.debtId === d.id);
            if (r) Object.assign(r, schedule);
            else st.recurring.push({ id: S.uid(), created: Date.now(), type: 'debt', debtId: d.id, note: '', tags: [], ...schedule });
            const b = buy && st.txs.find((t) => t.id === buy.id);
            if (b) Object.assign(b, { amount: price, categoryId: radio(f, 'cat'), date });
            const c = m === 'cash' && st.txs.find((t) => t.id === start.id);
            if (c) Object.assign(c, { amount: price, accountId: recvId, date });
          }
        });
        toast(isNew ? (m === 'purchase' ? T('Покупку частинами додано') : T('Кредит додано')) : T('Збережено'));
        if (isNew) closeSheet();
        else openLoan(S.state.debts.find((x) => x.id === d.id));
      });
    },
  );
}

function openLoan(d) {
  const s = S.state;
  const i = S.debtInfo()[d.id];
  const r = loanRec(d);
  const m = maps();
  const hist = s.txs.filter((t) => t.debtId === d.id).sort(byDateDesc);
  const open = i.balance > 0;
  const pay = r ? Math.min(r.amount, Math.max(i.balance, 0)) + (r.fee || 0) : 0;
  const left = r?.amount ? Math.ceil(Math.max(i.balance, 0) / r.amount) : 0;
  const lines = [
    [T('усього {sum}', { sum: fmt(i.total, d.currency) }), i.repaid ? T('сплачено {sum}', { sum: fmt(i.repaid, d.currency) }) : ''],
    open && r ? [T('платіж {sum}', { sum: fmt(pay, d.currency) }) + (r.fee ? ', ' + T('з них комісія {sum}', { sum: fmt(r.fee, d.currency) }) : '')] : [],
    open && r?.next
      ? [T('наступний — {when}', { when: dueLabel(r.next).text }) + (m.acc.get(r.accountId) ? ', ' + T('з {name}', { name: m.acc.get(r.accountId).name }) : '')]
      : [],
    [d.parts ? T('платежів {n} з {total}', { n: i.payments, total: d.parts }) : '', open && left ? T('лишилось ≈ {n}', { n: left }) : ''],
    i.fees ? [T('комісій уже сплачено {sum}', { sum: fmt(i.fees, d.currency) })] : [],
  ]
    .map((l) => l.filter(Boolean).join(' · '))
    .filter(Boolean);
  const pct = i.total ? Math.min(100, Math.round((i.repaid / i.total) * 100)) : 0;
  const histRow = (t) => {
    let title, amt, sub;
    if (t.type === 'expense') {
      const c = m.cat.get(t.categoryId);
      title = T('Покупка') + (c ? ` · ${c.icon} ${catName(c)}` : '');
      amt = fmt(t.amount, d.currency);
      sub = fmtDate(t.date);
    } else if (t.debtAction === 'increase') {
      title = t.accountId ? T('Отримано в кредит') : T('Залишок на початок');
      sub = [fmtDate(t.date), m.acc.get(t.accountId)?.name].filter(Boolean).join(' · ');
      amt = fmt(t.amount, d.currency);
    } else {
      title = T('Платіж');
      amt = fmt(t.amount + (t.fee || 0), d.currency) + (t.fee ? `<small>${T('комісія {sum}', { sum: fmt(t.fee, d.currency) })}</small>` : '');
      sub = [fmtDate(t.date), m.acc.get(t.accountId)?.name, t.note].filter(Boolean).join(' · ');
    }
    return `<div class="row static">
      <span class="ico">${t.type === 'expense' ? '🛍️' : t.debtAction === 'increase' ? '＋' : '↩︎'}</span>
      <span class="grow"><span class="title">${esc(title)}</span><span class="sub">${esc(sub)}</span></span>
      <span class="amt">${amt}</span>
      <button class="icon-btn flat sm" data-del-ev="${t.id}" aria-label="${T('Видалити запис')}">✕</button>
    </div>`;
  };
  openSheet(
    d.person,
    `<div class="acc-head">
      <div class="muted small">🏦 ${open ? T('Лишилось сплатити') : T('Сплачено повністю')}</div>
      <div class="big">${open ? fmt(i.balance, d.currency) : T('Закрито ✓')}</div>
      ${open ? `<span class="progress"><i style="width:${pct}%"></i></span>` : ''}
      ${lines.map((l) => `<div class="muted small">${esc(l)}</div>`).join('')}
    </div>
    <div class="btn-grid">
      <button class="btn" data-a="pay"><b>↩︎</b>${T('Сплатити')}</button>
      <button class="btn" data-a="edit"><b>✎</b>${T('Змінити')}</button>
      <button class="btn" data-a="delete"><b>🗑</b>${T('Видалити')}</button>
    </div>
    <div class="label mt">${T('Історія')}</div>
    <div class="list">${hist.map(histRow).join('')}</div>`,
    (el) =>
      el.addEventListener('click', (e) => {
        const ev = e.target.closest('[data-del-ev]')?.dataset.delEv;
        if (ev) {
          if (!confirm(T('Видалити цей запис? Баланс рахунку теж зміниться.'))) return;
          commit((x) => (x.txs = x.txs.filter((t) => t.id !== ev)));
          return openLoan(d);
        }
        const act = e.target.closest('[data-a]')?.dataset.a;
        if (act === 'pay') openLoanPay(d, r);
        else if (act === 'edit') openLoanForm(d);
        else if (act === 'delete') {
          if (!confirm(T('Видалити «{name}» разом з історією? Покупка зникне з витрат, а платежі — з рахунків.', { name: d.person }))) return;
          commit((x) => {
            x.debts = x.debts.filter((y) => y.id !== d.id);
            x.txs = x.txs.filter((t) => t.debtId !== d.id);
            x.recurring = x.recurring.filter((y) => y.debtId !== d.id);
          });
          closeSheet();
        }
      }),
  );
}

/** Платіж по розстрочці: сума списання = тіло + комісія. Якщо платіж за графіком — графік зсувається. */
function openLoanPay(d, r) {
  const i = S.debtInfo()[d.id];
  const bal = Math.max(i.balance, 0);
  const body = r ? Math.min(r.amount, bal) : bal;
  const fee = r?.fee || 0;
  const due = r?.next && r.next <= S.shiftDays(S.today(), 7) ? r : null;
  openSheet(
    T('Платіж: {name}', { name: d.person }),
    `<form class="form" novalidate autocomplete="off">
      <p class="muted">${T('Лишилось {sum}', { sum: fmt(bal, d.currency) })}${due ? ' · ' + T('за графіком {when}', { when: dueLabel(due.next).text }) : ''}</p>
      <div class="field"><span class="label">${T('Списано з рахунку')}</span>
        <div class="amount-row"><input name="total" class="amount" inputmode="decimal" value="${S.centsToInput(body + fee)}"><span class="cur">${esc(S.sym(d.currency))}</span></div></div>
      <label class="field"><span class="label">${T('З них комісія / відсотки')}</span>
        <input name="fee" inputmode="decimal" placeholder="0" value="${S.centsToInput(fee)}">
        <span class="muted small">${T('Комісія — це витрата. Решта зменшує борг.')}</span></label>
      <div class="field"><span class="label">${T('З рахунку')}</span>
        <div class="chips scroll">${debtAccountsHtml(d.currency, r?.accountId ?? S.state.lastAccountId)}</div></div>
      <div class="grid2">
        <label class="field"><span class="label">${T('Дата')}</span><input type="date" name="date" value="${due ? payDate(due) : S.today()}"></label>
        <label class="field"><span class="label">${T('Коментар')}</span><input name="note"></label>
      </div>
      <div class="actions">
        ${due ? `<button type="button" class="btn" data-skip>${T('Пропустити')}</button>` : ''}
        <button class="btn primary grow">${T('Сплатити')}</button>
      </div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.elements.total.select();
      $('[data-skip]', f)?.addEventListener('click', () => {
        const until = fmtShort(S.addPeriod(due.next, due.freq, due.day));
        commit((st) => advanceRecurring(st, due.id));
        toast(T('Пропущено до {date}', { date: until }));
        openLoan(d);
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const total = S.parseAmount(f.elements.total.value);
        if (!(total > 0)) return invalid(f.elements.total, T('Вкажи суму платежу'));
        const fe = f.elements.fee.value.trim() ? S.parseAmount(f.elements.fee.value) : 0;
        if (!(fe >= 0) || fe > total) return invalid(f.elements.fee, T('Комісія не може бути більшою за платіж'));
        const amount = total - fe;
        if (amount > bal && !confirm(T('Тіло платежу більше за залишок. Все одно зберегти?'))) return;
        commit((st) => {
          st.txs.push({
            id: S.uid(), created: Date.now(), type: 'debt', debtId: d.id, debtAction: 'decrease', amount, fee: fe,
            categoryId: S.feeCategoryId(st), accountId: radio(f, 'accountId'), date: f.elements.date.value || S.today(),
            note: f.elements.note.value.trim(), tags: [], ...(due && { recurringId: due.id }),
          });
          if (due) advanceRecurring(st, due.id);
        });
        toast(amount >= bal ? T('Кредит закрито 🎉') : T('Платіж записано'));
        openLoan(d);
      });
    },
  );
}

/* ---------- Категорії ---------- */

function openCatForm(c, kind) {
  openSheet(
    c ? T('Категорія') : T('Нова категорія'),
    `<form class="form" novalidate autocomplete="off">
      <div class="row-fields">
        <label class="field emoji-field"><span class="label">${T('Іконка')}</span><input name="icon" value="${esc(c?.icon ?? '📦')}"></label>
        <label class="field grow"><span class="label">${T('Назва')}</span><input name="name" value="${esc(c ? catName(c) : '')}"></label>
      </div>
      <div class="actions">
        ${c ? `<button type="button" class="btn danger" data-del>${T('Видалити')}</button>` : ''}
        <button class="btn primary grow">${T('Зберегти')}</button>
      </div>
    </form>`,
    (el) => {
      const f = $('form', el);
      if (!c) f.elements.name.focus();
      $('[data-del]', f)?.addEventListener('click', () => {
        const n = S.state.txs.filter((t) => t.categoryId === c.id).length;
        const q = T('Видалити категорію «{name}»?', { name: catName(c) });
        if (!confirm(n ? `${q} ${tp(n, '{n} операція залишиться без категорії.|{n} операції залишаться без категорії.|{n} операцій залишаться без категорії.')}` : q)) return;
        commit((st) => {
          st.categories = st.categories.filter((x) => x.id !== c.id);
          for (const t of st.txs) if (t.categoryId === c.id) t.categoryId = '';
        });
        closeSheet();
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const typed = f.elements.name.value.trim();
        if (!typed) return invalid(f.elements.name, T('Вкажи назву'));
        // Не змінив перекладену назву — лишаємо стандартну, щоб вона й далі перекладалась.
        const name = c && typed === catName(c) ? c.name : typed;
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

/* ---------- Монобанк ---------- */

const monoReady = () => !!(M.getToken() && S.state.mono);
const monoLinked = () => {
  const m = S.state.mono;
  return (m?.info || []).filter((x) => m.links?.[x.id] && S.state.accounts.some((a) => a.id === m.links[x.id]));
};
const unixDay = (iso) => Math.floor(parseDate(iso).getTime() / 1000);

function monoSection() {
  const m = S.state.mono;
  if (!monoReady()) {
    return `<section class="card">
      <h3>${T('Монобанк')}</h3>
      <p class="muted small">${T('Операції з карток і банок Монобанку можна завантажувати в бюджет автоматично, з категоріями.')}</p>
      <button class="btn block" data-act="mono-connect">${T('Підключити Монобанк')}</button>
    </section>`;
  }
  const accs = new Map(S.state.accounts.map((a) => [a.id, a]));
  const linked = monoLinked();
  return `<section class="card">
    <h3>${T('Монобанк')}</h3>
    ${m.client ? `<p class="muted small">${esc(m.client)}</p>` : ''}
    <div class="list">${
      linked
        .map(
          (x) => `<div class="row static"><span class="grow"><span class="title">${esc(x.name)} → ${esc(accs.get(m.links[x.id]).name)}</span>
            <span class="sub">${m.last?.[x.id] ? T('Імпорт до {date}', { date: fmtDate(S.isoDate(new Date(m.last[x.id] * 1000))) }) : T('Ще не імпортувалось')}</span></span></div>`,
        )
        .join('') || `<p class="muted small">${T('Жодна картка не прив’язана до рахунку.')}</p>`
    }</div>
    <div class="btn-col">
      <button class="btn primary" data-act="mono-import">⇣ ${T('Імпортувати операції')}</button>
      <button class="btn" data-act="mono-links">${T('Картки й банки')}</button>
      <button class="btn danger" data-act="mono-off">${T('Відключити')}</button>
    </div>
  </section>`;
}

function openMonoConnect() {
  openSheet(
    T('Підключити Монобанк'),
    `<form class="form" novalidate autocomplete="off">
      <ol class="steps">
        <li>${T('Відкрий {link}. На телефоні натисни «Відкрити mono», підтверди вхід у застосунку банку й повернись у браузер. З комп’ютера — відскануй QR-код застосунком.', { link: '<a href="https://api.monobank.ua/" target="_blank" rel="noopener">api.monobank.ua</a>' })}</li>
        <li>${T('Скопіюй токен (довгий рядок літер і цифр) і встав сюди.')}</li>
      </ol>
      <label class="field"><span class="label">${T('Токен')}</span>
        <input name="token" autocapitalize="off" autocomplete="off" spellcheck="false"></label>
      <p class="muted small">${T('Токен дає лише перегляд виписки й балансів — переказати гроші з ним не можна. Він зберігається тільки на цьому пристрої й не потрапляє в резервні копії.')}</p>
      <div class="actions"><button class="btn primary grow">${T('Підключити')}</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.elements.token.focus();
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const token = f.elements.token.value.trim();
        if (!token) return invalid(f.elements.token, T('Встав токен'));
        const btn = $('.btn.primary', f);
        btn.disabled = true;
        btn.textContent = T('Перевіряю…');
        try {
          const info = await M.clientInfo(token);
          M.setToken(token);
          await commit((st) => {
            st.mono = { links: {}, last: {}, ignored: {}, ...st.mono, info: M.monoAccounts(info), infoAt: Date.now(), client: info.name || '' };
          });
          toast(T('Монобанк підключено'));
          openMonoLinks();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = T('Підключити');
          invalid(f.elements.token, err.message);
        }
      });
    },
  );
}

function openMonoLinks() {
  const s = S.state;
  const m = s.mono;
  const accs = activeAccounts();
  const taken = new Set(Object.values(m.links));
  // Що запропонувати: збережений вибір; для картки — рахунок «Моно» в тій самій валюті або новий; банки — не імпортувати.
  const guess = (x) => {
    if (x.id in m.links) return m.links[x.id] || '';
    if (x.kind === 'jar') return '';
    const own = accs.find((a) => a.currency === x.currency && !taken.has(a.id) && /моно|mono/i.test(a.name));
    if (own) {
      taken.add(own.id);
      return own.id;
    }
    return 'new';
  };
  openSheet(
    T('Картки й банки'),
    `<form class="form" novalidate autocomplete="off">
      <p class="muted small">${T('Обери, куди записувати операції з кожної картки й банки. «Новий рахунок» створиться з тим самим балансом, що в банку.')}</p>
      ${m.info
        .map((x) => {
          const sel = guess(x);
          return `<label class="field"><span class="label">${esc(x.name)} · ${fmt(x.balance, x.currency)}</span>
            <select name="${esc(x.id)}">
              <option value="" ${sel === '' ? 'selected' : ''}>${T('Не імпортувати')}</option>
              <option value="new" ${sel === 'new' ? 'selected' : ''}>${T('Новий рахунок')}</option>
              ${accs
                .filter((a) => a.currency === x.currency)
                .map((a) => `<option value="${a.id}" ${sel === a.id ? 'selected' : ''}>${esc(a.name)}</option>`)
                .join('')}
            </select></label>`;
        })
        .join('')}
      <div class="actions"><button class="btn primary grow">${T('Зберегти')}</button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const choice = Object.fromEntries(m.info.map((x) => [x.id, f.elements[x.id].value]));
        const picked = Object.values(choice).filter((v) => v && v !== 'new');
        if (new Set(picked).size !== picked.length) return toast(T('Один рахунок не можна прив’язати до двох карток'));
        await commit((st) => {
          const links = {};
          for (const x of st.mono.info) {
            let id = choice[x.id];
            if (id === 'new') {
              id = S.uid();
              const credit = x.kind === 'card' && x.creditLimit > 0;
              st.accounts.push({
                id, name: x.name.replace(/^🫙\s*/, ''), type: x.kind === 'jar' ? 'savings' : credit ? 'credit' : 'card',
                currency: x.currency, initial: x.balance, limit: credit ? x.creditLimit : 0, aliases: [], archived: false, created: Date.now(), monoFresh: true,
              });
            }
            links[x.id] = id;
          }
          st.mono.links = links;
        });
        if (monoLinked().length) openMonoImport();
        else closeSheet();
      });
    },
  );
}

function openMonoImport(start) {
  if (!monoReady()) return openMonoConnect();
  const linked = monoLinked();
  if (!linked.length) return openMonoLinks();
  const m = S.state.mono;
  if (!start && linked.some((x) => !m.last?.[x.id])) {
    const first = `${S.monthKey()}-01`;
    return openSheet(
      T('Імпорт з Монобанку'),
      `<form class="form" novalidate autocomplete="off">
        <label class="field"><span class="label">${T('Завантажити операції від')}</span>
          <input type="date" name="start" value="${first}" max="${S.today()}"></label>
        <p class="muted small">${T('Банк віддає виписку не частіше разу на хвилину і максимум за 31 день, тож кожен місяць кожної картки — ще хвилина очікування.')}</p>
        <div class="actions"><button class="btn primary grow">${T('Завантажити')}</button></div>
      </form>`,
      (el) =>
        $('form', el).addEventListener('submit', (e) => {
          e.preventDefault();
          openMonoImport(e.target.elements.start.value || first);
        }),
    );
  }
  runMonoImport(linked, start);
}

async function runMonoImport(linked, start) {
  const token = M.getToken();
  openSheet(
    T('Імпорт з Монобанку'),
    `<div class="mono-wait" data-mono><div class="spinner"></div><p data-msg>${T('Завантажую виписку…')}</p><p class="muted small" data-sub></p></div>`,
  );
  const box = $('[data-mono]', sheetRoot);
  const ctrl = new AbortController();
  let until = 0;
  let step = '';
  const tick = setInterval(() => {
    if (!document.contains(box)) return ctrl.abort(); // шторку закрили — далі не вантажимо
    const left = Math.ceil((until - Date.now()) / 1000);
    $('[data-sub]', box).textContent = left > 0 ? `${step} ${T('Банк дозволяє один запит на хвилину — ще {n} с.', { n: left })}` : step;
  }, 500);
  const startSec = start ? unixDay(start) : 0;
  const to = Math.floor(Date.now() / 1000);
  try {
    // Свіжі баланси й нові банки; якщо банк просить зачекати — обійдемось збереженими.
    if (Date.now() - (S.state.mono.infoAt || 0) > 60_000) {
      try {
        const info = await M.clientInfo(token);
        await commit((st) => Object.assign(st.mono, { info: M.monoAccounts(info), infoAt: Date.now() }));
      } catch (e) {
        if (e.status !== 429) throw e;
      }
    }
    const list = monoLinked();
    const jobs = list.map((x) => ({ id: x.id, from: M.fromFor(S.state.mono, x.id, startSec), to }));
    const fetched = await M.fetchStatements(token, jobs, {
      signal: ctrl.signal,
      onWait: (sec, done, total) => {
        until = Date.now() + sec * 1000;
        step = T('Готово {done} з {total}.', { done, total });
      },
    });
    clearInterval(tick);
    if (ctrl.signal.aborted) return;
    const rows = M.planImport(fetched, { state: S.state, links: S.state.mono.links, index: buildIndex(S.state.txs) });
    openMonoReview(rows, { fetchedTo: to, accountsFetched: list.map((x) => x.id), balancesNow: M.bankBalances(fetched, list) });
  } catch (e) {
    clearInterval(tick);
    if (ctrl.signal.aborted || !document.contains(box)) return;
    const auth = e.status === 401 || e.status === 403;
    box.innerHTML = `<p>${esc(T('Не вдалося завантажити виписку: {err}', { err: e.message }))}</p>
      <div class="btn-col">${
        auth
          ? `<button class="btn primary" data-act="mono-connect">${T('Підключити заново')}</button>`
          : `<button class="btn primary" data-act="mono-import">${T('Спробувати ще раз')}</button>`
      }</div>`;
  }
}

function openMonoReview(rows, ctx) {
  const s = S.state;
  const accs = new Map(s.accounts.map((a) => [a.id, a]));
  const m = maps();
  const finish = async () => {
    const fresh = new Set(s.accounts.filter((a) => a.monoFresh).map((a) => a.id));
    if (rows.some((r) => r.selected)) await S.snapshot('import');
    await commit((st) => M.applyImport(st, rows, { uid: S.uid, ...ctx }));
    const added = rows.filter((r) => r.selected).length;
    // Звірка з банком — для рахунків, що вже були в бюджеті.
    const bal = S.balances();
    const diffs = Object.entries(S.state.mono.links)
      .filter(([id, accId]) => ctx.accountsFetched.includes(id) && ctx.balancesNow[id] != null && !fresh.has(accId))
      .map(([id, accId]) => ({ a: accs.get(accId), bank: ctx.balancesNow[id], here: bal[accId] }))
      .filter((x) => x.a && x.bank !== x.here);
    if (!diffs.length) {
      closeSheet();
      return toast(added ? tp(added, 'Додано {n} операцію|Додано {n} операції|Додано {n} операцій') : T('Нових операцій немає'));
    }
    openSheet(
      T('Звірка з банком'),
      `<p class="muted">${added ? tp(added, 'Додано {n} операцію|Додано {n} операції|Додано {n} операцій') + '. ' : ''}${T('Баланс у бюджеті не збігається з банком:')}</p>
      <div class="list">${diffs
        .map(
          (x) => `<div class="row static"><span class="grow"><span class="title">${esc(x.a.name)}</span>
            <span class="sub">${T('у банку {bank}, тут {here}', { bank: fmt(x.bank, x.a.currency), here: fmt(x.here, x.a.currency) })}</span></span>
            <button class="btn sm" data-rec="${x.a.id}" data-bank="${x.bank}">${T('Звірити')}</button></div>`,
        )
        .join('')}</div>
      <p class="muted small">${T('Різниця буває, коли частину операцій до імпорту записано не так або не записано. «Звірити» додасть коригування на різницю.')}</p>`,
      (el) =>
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-rec]');
          if (b) openReconcile(S.state.accounts.find((a) => a.id === b.dataset.rec), +b.dataset.bank);
        }),
    );
  };
  if (!rows.length) return finish();

  const catOptions = (kind, sel) =>
    `<option value="">${T('Без категорії')}</option>` +
    s.categories
      .filter((c) => c.kind === kind)
      .map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(`${c.icon || ''} ${catName(c)}`.trim())}</option>`)
      .join('');
  const dupText = (x) => x.note || catName(m.cat.get(x.categoryId)) || fmtDate(x.date);
  const row = (r, i) => {
    const a = accs.get(r.accountId);
    const sign = r.type === 'expense' || r.type === 'debt' ? '−' : r.type === 'income' ? '+' : '';
    const cls = r.type === 'expense' || r.type === 'debt' ? 'neg' : r.type === 'income' ? 'pos' : '';
    const rec = r.recurringId && r.type !== 'debt' ? `<span class="sub">🔁 ${T('Регулярний платіж')}</span>` : '';
    const sub = [
      fmtShort(r.date),
      r.type === 'transfer' ? `${a.name} → ${accs.get(r.toAccountId)?.name}` : a.name,
      r.hold ? T('в обробці') : '',
    ].filter(Boolean);
    return `<div class="row imp ${r.selected ? '' : 'off'}" data-row="${i}">
      <input type="checkbox" data-pick="${i}" ${r.selected ? 'checked' : ''} aria-label="${T('Імпортувати')}">
      <span class="grow">
        <span class="title">${esc(r.note || T(r.type === 'expense' ? 'Витрата' : r.type === 'income' ? 'Дохід' : 'Переказ'))}</span>
        <span class="sub">${esc(sub.join(' · '))}</span>
        ${r.dup ? `<span class="sub warn">${esc(T('схоже на записане: {name}', { name: dupText(r.dup) }))}</span>` : ''}
        ${rec}
        ${
          r.type === 'transfer'
            ? `<span class="sub">⇄ ${T('Переказ')}</span>`
            : r.type === 'debt'
              ? `<span class="sub">🏦 ${esc(T('Платіж по кредиту: {name}', { name: s.debts.find((d) => d.id === r.debtId)?.person ?? '' }))}</span>`
              : `<select class="mini" data-cat="${i}">${catOptions(r.type, r.categoryId)}</select>`
        }
      </span>
      <span class="amt ${cls}">${sign}${fmt(r.amount + (r.fee || 0), a.currency)}${r.fee ? `<small>${T('комісія {sum}', { sum: fmt(r.fee, a.currency) })}</small>` : ''}${r.toAmount != null ? `<small>${fmt(r.toAmount, accs.get(r.toAccountId).currency)}</small>` : ''}</span>
    </div>`;
  };
  const dups = rows.filter((r) => r.dup).length;
  openSheet(
    tp(rows.length, '{n} нова операція|{n} нові операції|{n} нових операцій'),
    `<form class="form" novalidate autocomplete="off">
      ${dups ? `<p class="hint">${T('Позначки зняті з операцій, схожих на вже записані вручну. Якщо це різні операції — постав позначку.')}</p>` : ''}
      <div class="list">${rows.map(row).join('')}</div>
      <div class="actions"><button class="btn primary grow" data-save></button></div>
    </form>`,
    (el) => {
      const f = $('form', el);
      const btn = $('[data-save]', f);
      const count = () => {
        const n = rows.filter((r) => r.selected).length;
        btn.textContent = n ? tp(n, 'Додати {n} операцію|Додати {n} операції|Додати {n} операцій') : T('Нічого не додавати');
      };
      count();
      f.addEventListener('change', (e) => {
        const p = e.target.dataset.pick;
        const c = e.target.dataset.cat;
        if (p != null) {
          rows[p].selected = e.target.checked;
          e.target.closest('.row').classList.toggle('off', !e.target.checked);
          count();
        } else if (c != null) {
          rows[c].categoryId = e.target.value;
          if (!rows[c].selected) {
            rows[c].selected = true;
            $(`[data-pick="${c}"]`, f).checked = true;
            e.target.closest('.row').classList.remove('off');
            count();
          }
        }
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        finish();
      });
    },
  );
}

/* ---------- Знімки на телефоні ---------- */

const SNAP_REASONS = {
  daily: 'Щоденний',
  restore: 'Перед відновленням з копії',
  wipe: 'Перед видаленням даних',
  import: 'Перед імпортом з Монобанку',
  rollback: 'Перед поверненням до знімка',
};
const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });

async function openSnapshots() {
  const list = await S.listSnapshots();
  openSheet(
    T('Знімки на телефоні'),
    `<p class="muted small">${T('Застосунок сам зберігає стан даних раз на день і перед ризикованими діями: імпортом, відновленням, видаленням. Це рятує від власних помилок, але не від втрати телефона — для цього потрібна копія в Google Drive.')}</p>
    <div class="list">${
      list
        .map(
          (x) => `<div class="row static"><span class="grow">
            <span class="title">${esc(fmtDate(x.day))} · ${timeFmt.format(new Date(x.at))}</span>
            <span class="sub">${esc([T(SNAP_REASONS[x.reason] || x.reason), tp(x.txs, '{n} операція|{n} операції|{n} операцій')].join(' · '))}</span></span>
            <button class="btn sm" data-snap="${esc(x.id)}">${T('Повернути')}</button></div>`,
        )
        .join('') || `<p class="muted small center">${T('Знімків ще немає: вони з’являються, коли в бюджеті є дані.')}</p>`
    }</div>`,
    (el) =>
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-snap]');
        if (!b) return;
        const x = list.find((y) => y.id === b.dataset.snap);
        const when = `${fmtDate(x.day)}, ${timeFmt.format(new Date(x.at))}`;
        if (!confirm(T('Повернути дані до стану на {date}? Поточний стан теж збережеться знімком, тож це можна буде скасувати.', { date: when }))) return;
        try {
          await S.restoreSnapshot(x.id);
        } catch (err) {
          return toast(T('Помилка: {err}', { err: err.message }));
        }
        closeSheet();
        render();
        toast(T('Дані повернуто до {date}', { date: when }));
      }),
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
  install: async () => {
    const p = installPrompt;
    if (!p) return;
    installPrompt = null;
    await p.prompt();
    render();
  },
  'install-hint-close': () => {
    localStorage.setItem(INSTALL_HINT_KEY, '1');
    render();
  },
  'mono-connect': () => openMonoConnect(),
  'mono-links': () => openMonoLinks(),
  'mono-import': () => openMonoImport(),
  'mono-off': () => {
    if (!confirm(T('Відключити Монобанк? Токен буде видалено з пристрою, уже імпортовані операції залишаться.'))) return;
    M.setToken('');
    commit((st) => (st.mono = null));
  },
  limits: () => openLimits(),
  'new-loan': () => (S.state.accounts.length ? openLoanForm() : (toast(T('Спочатку додай рахунок')), openAccountForm())),
  recurring: () => (S.state.accounts.length ? openRecurringList() : (toast(T('Спочатку додай рахунок')), openAccountForm())),
  'pay-rec': (d) => {
    const r = S.state.recurring.find((x) => x.id === d.id);
    if (r) payRecurring(r);
  },
  'pay-rec-now': (d) => {
    const r = S.state.recurring.find((x) => x.id === d.id);
    if (r) payRecurringNow(r);
  },
  undo: () => {
    const fn = toastUndo;
    toastEl.classList.remove('show');
    toastUndo = null;
    fn?.();
  },
  debt: (d) => openDebt(d.id),
  'close-sheet': () => closeSheet(),
  'new-cat': (d) => openCatForm(null, d.kind),
  'edit-cat': (d) => openCatForm(S.state.categories.find((c) => c.id === d.id)),
  'fetch-rates': async () => {
    toast(T('Оновлюю курси…'));
    try {
      await S.updateRates();
      render();
      toast(T('Курси НБУ оновлено'));
    } catch (e) {
      toast(T('Не вдалося отримати курси: {err}', { err: e.message }));
    }
  },
  backup: () => saveBackup(),
  snapshots: () => openSnapshots(),
  'export-json': () => {
    download(`budget-${S.today()}.json`, JSON.stringify(S.state), 'application/json');
    commit((st) => (st.lastBackup = S.today()));
  },
  'export-csv': () => download(`budget-operations-${S.today()}.csv`, S.toCSV(), 'text/csv;charset=utf-8'),
  'import-json': () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'application/json,.json,text/plain,.txt';
    inp.onchange = async () => {
      const file = inp.files[0];
      if (!file) return;
      try {
        const data = S.validateImport(JSON.parse(await file.text()));
        const what = [tp(data.accounts.length, '{n} рахунок|{n} рахунки|{n} рахунків'), tp(data.txs.length, '{n} операція|{n} операції|{n} операцій')];
        if (!confirm(T('Замінити поточні дані копією?\nУ копії: {what}.', { what: what.join(', ') }))) return;
        await S.replaceState(data);
        render();
        toast(T('Дані відновлено'));
      } catch (e) {
        toast(T('Помилка: {err}', { err: e.message }));
      }
    };
    inp.click();
  },
  wipe: async () => {
    if (!confirm(T('Видалити ВСІ дані на цьому пристрої? Це не можна скасувати.'))) return;
    if (!confirm(T('Точно? Спочатку краще зберегти резервну копію.'))) return;
    await S.resetAll();
    ui.filter = { ...EMPTY_FILTER };
    go('home');
    toast(T('Дані видалено'));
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
  if (t.dataset.set === 'lang') {
    setLang(t.value);
    location.reload();
  } else if (t.dataset.set === 'baseCurrency') commit((st) => (st.baseCurrency = t.value));
  else if (t.dataset.rate) {
    const v = parseFloat(t.value.replace(',', '.'));
    if (v > 0) commit((st) => (st.rates[t.dataset.rate] = v));
    else toast(T('Некоректний курс'));
  }
});

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});

/* ---------- Старт ---------- */

async function init() {
  document.documentElement.lang = lang;
  document.title = T('Бюджет');
  await S.load();
  S.snapshot('daily'); // стан на початок дня, у фоні
  // Застосунок на телефоні може тижнями жити у фоні — щоденний знімок робимо й при поверненні до нього.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && S.snapshot('daily'));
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
