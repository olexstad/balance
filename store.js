// Сховище і розрахунки. Усі суми — цілі числа в копійках / центах.

export const CURRENCIES = { UAH: '₴', USD: '$', EUR: '€', PLN: 'zł', GBP: '£', CHF: 'CHF', CZK: 'Kč' };
export const sym = (c) => CURRENCIES[c] ?? c;
// Гривень за одиницю валюти (як у НБУ). Оновлюються з API НБУ.
const DEFAULT_RATES = { UAH: 1, USD: 41.8, EUR: 48.5, PLN: 11.4, GBP: 55.5, CHF: 52, CZK: 1.95 };

export const ACCOUNT_TYPES = {
  cash: { name: 'Готівка', icon: '💵' },
  card: { name: 'Картка', icon: '💳' },
  savings: { name: 'Накопичення', icon: '🏦' },
  credit: { name: 'Кредитка', icon: '🧾' },
};

const DEFAULT_CATEGORIES = [
  ['expense', '🛒', 'Продукти'],
  ['expense', '🍽️', 'Кафе'],
  ['expense', '🚕', 'Транспорт'],
  ['expense', '🏠', 'Житло'],
  ['expense', '💡', 'Комуналка'],
  ['expense', '📱', "Зв'язок"],
  ['expense', '💊', "Здоров'я"],
  ['expense', '👕', 'Одяг'],
  ['expense', '🎉', 'Розваги'],
  ['expense', '🔁', 'Підписки'],
  ['expense', '🎁', 'Подарунки'],
  ['expense', '📚', 'Освіта'],
  ['expense', '🧴', 'Дім і побут'],
  ['expense', '🚗', 'Авто'],
  ['expense', '✈️', 'Подорожі'],
  ['expense', '📦', 'Інше'],
  ['income', '💼', 'Зарплата'],
  ['income', '💻', 'Фріланс'],
  ['income', '🎁', 'Подарунки'],
  ['income', '📈', 'Кешбек і відсотки'],
  ['income', '📦', 'Інше'],
];

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => isoDate(new Date());
export const monthKey = (d = new Date()) => isoDate(d).slice(0, 7);

/* ---------- IndexedDB ---------- */

const DB_NAME = 'budget';
const STORE = 'kv';
const KEY = 'state';
let dbPromise;

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function kvGet(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function kvSet(key, value) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/* ---------- Стан ---------- */

export let state = null;

function emptyState() {
  return {
    version: 1,
    baseCurrency: 'UAH',
    rates: { ...DEFAULT_RATES },
    ratesDate: null,
    ratesFetched: null,
    accounts: [],
    categories: DEFAULT_CATEGORIES.map(([kind, icon, name]) => ({ id: uid(), kind, icon, name })),
    txs: [],
    debts: [],
    lastAccountId: null,
    lastBackup: null,
  };
}

function migrate(s) {
  s.version ??= 1;
  s.accounts ??= [];
  s.categories ??= [];
  s.txs ??= [];
  s.debts ??= [];
  s.baseCurrency ??= 'UAH';
  s.rates = { ...DEFAULT_RATES, ...(s.rates || {}), UAH: 1 };
  return s;
}

export async function load() {
  let saved = null;
  try {
    saved = await kvGet(KEY);
  } catch (e) {
    console.error('IndexedDB', e);
  }
  state = saved ? migrate(saved) : emptyState();
  if (!saved) await save();
  return state;
}

export const save = () => kvSet(KEY, state);

export function validateImport(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.accounts) || !Array.isArray(obj.txs)) {
    throw new Error('це не схоже на резервну копію бюджету');
  }
  return migrate(obj);
}

export async function replaceState(obj) {
  state = validateImport(obj);
  await save();
}

export async function resetAll() {
  state = emptyState();
  await save();
}

/* ---------- Гроші ---------- */

const nf0 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function fmt(cents, cur, { sign = false } = {}) {
  const v = Math.round(cents || 0);
  const abs = Math.abs(v);
  const num = (abs % 100 ? nf2 : nf0).format(abs / 100);
  const pre = v < 0 ? '−' : sign && v > 0 ? '+' : '';
  return `${pre}${num} ${sym(cur)}`;
}

const NUM = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const EXPR_RE = new RegExp(`^[+-]?${NUM}(?:[+-]${NUM})*$`);
const TERM_RE = new RegExp(`([+-]?)(${NUM})`, 'g');

/** "120+35,5" → 15550. Повертає NaN, якщо не розібрати. */
export function parseAmount(input) {
  const s = String(input ?? '')
    .replace(/[\s  ]/g, '')
    .replace(/,/g, '.')
    .replace(/[−–]/g, '-');
  if (!EXPR_RE.test(s)) return NaN;
  let total = 0;
  for (const m of s.matchAll(TERM_RE)) total += (m[1] === '-' ? -1 : 1) * parseFloat(m[2]);
  return Math.round(total * 100);
}

export const centsToInput = (c) => (c ? String(c / 100) : '');

export const parseTags = (s) => [
  ...new Set(
    String(s ?? '')
      .split(/[\s,;]+/)
      .map((t) => t.replace(/^#+/, '').trim().toLowerCase())
      .filter(Boolean),
  ),
];

/** Конвертує суму з валюти `from` в `to` (за замовчуванням — основна). */
export function convert(cents, from, to = state.baseCurrency) {
  if (from === to) return cents;
  const r = state.rates;
  return Math.round((cents * (r[from] ?? 0)) / (r[to] || 1));
}

/* ---------- Розрахунки ---------- */

export function debtActionLabel(dir, action) {
  if (dir === 'lent') return action === 'increase' ? 'Дав у борг' : 'Мені повернули';
  return action === 'increase' ? 'Взяв у борг' : 'Я повернув';
}

/** Чи виходять гроші з рахунку при цій борговій операції. */
export const debtMoneyOut = (dir, action) => (dir === 'lent') === (action === 'increase');

/** Як операція змінює баланси рахунків: [[accountId, delta], ...] */
function txEffects(t, debtMap) {
  switch (t.type) {
    case 'expense':
      return [[t.accountId, -t.amount]];
    case 'income':
    case 'adjust':
      return [[t.accountId, t.amount]];
    case 'transfer':
      return [
        [t.accountId, -t.amount],
        [t.toAccountId, t.toAmount ?? t.amount],
      ];
    case 'debt': {
      const d = debtMap.get(t.debtId);
      if (!t.accountId || !d) return [];
      return [[t.accountId, debtMoneyOut(d.dir, t.debtAction) ? -t.amount : t.amount]];
    }
    default:
      return [];
  }
}

export function balances(s = state) {
  const debtMap = new Map(s.debts.map((d) => [d.id, d]));
  const b = Object.fromEntries(s.accounts.map((a) => [a.id, a.initial || 0]));
  for (const t of s.txs) for (const [id, v] of txEffects(t, debtMap)) if (id in b) b[id] += v;
  return b;
}

/** { [debtId]: { balance, total, repaid } } */
export function debtInfo(s = state) {
  const info = Object.fromEntries(s.debts.map((d) => [d.id, { balance: 0, total: 0, repaid: 0 }]));
  for (const t of s.txs) {
    if (t.type !== 'debt' || !info[t.debtId]) continue;
    const i = info[t.debtId];
    if (t.debtAction === 'increase') i.total += t.amount;
    else i.repaid += t.amount;
    i.balance = i.total - i.repaid;
  }
  return info;
}

export function netWorth() {
  const bal = balances();
  let accounts = 0;
  for (const a of state.accounts) accounts += convert(bal[a.id], a.currency);
  const info = debtInfo();
  let lent = 0;
  let owe = 0;
  for (const d of state.debts) {
    const v = convert(Math.max(info[d.id].balance, 0), d.currency);
    if (d.dir === 'lent') lent += v;
    else owe += v;
  }
  return { accounts, lent, owe, total: accounts + lent - owe };
}

/** Витрати/доходи за місяць 'YYYY-MM' в основній валюті. */
export function monthStats(month) {
  const accs = new Map(state.accounts.map((a) => [a.id, a]));
  const r = { expense: 0, income: 0, byCat: new Map(), incByCat: new Map(), byTag: new Map() };
  const add = (map, k, v) => map.set(k, (map.get(k) || 0) + v);
  for (const t of state.txs) {
    if (!t.date.startsWith(month) || (t.type !== 'expense' && t.type !== 'income')) continue;
    const v = convert(t.amount, accs.get(t.accountId)?.currency ?? state.baseCurrency);
    if (t.type === 'expense') {
      r.expense += v;
      add(r.byCat, t.categoryId || '', v);
      for (const tag of t.tags || []) add(r.byTag, tag, v);
    } else {
      r.income += v;
      add(r.incByCat, t.categoryId || '', v);
    }
  }
  return r;
}

export function allTags() {
  const set = new Set();
  for (const t of state.txs) for (const tag of t.tags || []) set.add(tag);
  return [...set].sort((a, b) => a.localeCompare(b, 'uk'));
}

export function topTags(n = 12) {
  const recent = [...state.txs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 400);
  const count = new Map();
  for (const t of recent) for (const tag of t.tags || []) count.set(tag, (count.get(tag) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([t]) => t);
}

export async function updateRates() {
  const res = await fetch('https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json', { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (!Array.isArray(data) || !data.length) throw new Error('порожня відповідь');
  for (const x of data) if (x.cc && x.rate > 0) state.rates[x.cc] = x.rate;
  state.ratesDate = data[0].exchangedate ?? today();
  state.ratesFetched = today();
  await save();
}

export function toCSV() {
  const accs = new Map(state.accounts.map((a) => [a.id, a]));
  const cats = new Map(state.categories.map((c) => [c.id, c]));
  const debts = new Map(state.debts.map((d) => [d.id, d]));
  const TYPES = { expense: 'Витрата', income: 'Дохід', transfer: 'Переказ', adjust: 'Коригування' };
  const num = (c) => (c / 100).toFixed(2).replace('.', ',');
  const rows = [['Дата', 'Тип', 'Сума', 'Валюта', 'Рахунок', 'На рахунок', 'Сума зарахування', 'Категорія', 'Теги', 'Коментар', 'Борг: особа']];
  for (const t of [...state.txs].sort((a, b) => a.date.localeCompare(b.date))) {
    const a = accs.get(t.accountId);
    const to = accs.get(t.toAccountId);
    const d = debts.get(t.debtId);
    const type = t.type === 'debt' ? debtActionLabel(d?.dir, t.debtAction) : TYPES[t.type];
    const signed = t.type === 'expense' ? -t.amount : t.amount;
    rows.push([
      t.date, type, num(signed), a?.currency ?? d?.currency ?? '', a?.name ?? '', to?.name ?? '',
      t.type === 'transfer' ? num(t.toAmount ?? t.amount) : '',
      cats.get(t.categoryId)?.name ?? '', (t.tags || []).join(' '), t.note || '', d?.person ?? '',
    ]);
  }
  const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}
