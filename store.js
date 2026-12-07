import { t, locale } from './i18n.js';

// Сховище і розрахунки. Усі суми — цілі числа в копійках / центах.

export const CURRENCIES = { UAH: '₴', USD: '$', EUR: '€', PLN: 'zł', GBP: '£', CHF: 'CHF', CZK: 'Kč' };
export const sym = (c) => CURRENCIES[c] ?? c;
// Гривень за одиницю валюти (як у НБУ). Оновлюються з API НБУ.
const DEFAULT_RATES = { UAH: 1, USD: 41.8, EUR: 48.5, PLN: 11.4, GBP: 55.5, CHF: 52, CZK: 1.95 };

export const ACCOUNT_TYPES = {
  cash: { name: t('Готівка'), icon: '💵' },
  card: { name: t('Картка'), icon: '💳' },
  savings: { name: t('Накопичення'), icon: '🏦' },
  credit: { name: t('Кредитка'), icon: '🧾' },
};

// [вид, іконка, назва, ключ]. Ключ постійний: за ним працюють переклад, швидке введення й імпорт.
// Назва зберігається українською; поки її не змінили, показується мовою інтерфейсу.
const DEFAULT_CATEGORIES = [
  ['expense', '🛒', 'Продукти', 'food'],
  ['expense', '🍽️', 'Кафе', 'cafe'],
  ['expense', '🚕', 'Транспорт', 'transport'],
  ['expense', '🏠', 'Житло', 'housing'],
  ['expense', '💡', 'Комуналка', 'utilities'],
  ['expense', '📱', "Зв'язок", 'phone'],
  ['expense', '💊', "Здоров'я", 'health'],
  ['expense', '👕', 'Одяг', 'clothes'],
  ['expense', '🎉', 'Розваги', 'fun'],
  ['expense', '🔁', 'Підписки', 'subscriptions'],
  ['expense', '🎁', 'Подарунки', 'gifts'],
  ['expense', '📚', 'Освіта', 'education'],
  ['expense', '🧴', 'Дім і побут', 'home'],
  ['expense', '🚗', 'Авто', 'car'],
  ['expense', '✈️', 'Подорожі', 'travel'],
  ['expense', '🏦', 'Кредити й комісії', 'fees'],
  ['expense', '📦', 'Інше', 'other'],
  ['income', '💼', 'Зарплата', 'salary'],
  ['income', '💻', 'Фріланс', 'freelance'],
  ['income', '🎁', 'Подарунки', 'gifts-in'],
  ['income', '📈', 'Кешбек і відсотки', 'cashback'],
  ['income', '📦', 'Інше', 'other-in'],
];
/** Ключ → стандартна (українська) назва. */
export const DEFAULT_NAMES = Object.fromEntries(DEFAULT_CATEGORIES.map(([, , name, key]) => [key, name]));
const defaultKey = (kind, name) => DEFAULT_CATEGORIES.find(([k, , n]) => k === kind && n === name)?.[3];

/** Назва категорії мовою інтерфейсу: стандартна перекладається, власна — як є. */
export const catName = (c) => (c ? (c.key && c.name === DEFAULT_NAMES[c.key] ? t(c.name) : c.name) : '');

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

async function kvDel(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* ---------- Стан ---------- */

export let state = null;

function emptyState() {
  return {
    version: 3,
    baseCurrency: 'UAH',
    rates: { ...DEFAULT_RATES },
    ratesDate: null,
    ratesFetched: null,
    accounts: [],
    categories: DEFAULT_CATEGORIES.map(([kind, icon, name, key]) => ({ id: uid(), kind, icon, name, key, ...(key === 'fees' && { role: 'fees' }) })),
    txs: [],
    debts: [],
    recurring: [],
    lastAccountId: null,
    lastBackup: null,
  };
}

export function migrate(s) {
  s.version ??= 1;
  s.accounts ??= [];
  s.categories ??= [];
  s.txs ??= [];
  s.debts ??= [];
  s.recurring ??= [];
  s.baseCurrency ??= 'UAH';
  if (s.version < 2) {
    // v2: кредити — комісії й відсотки потрапляють у витрати окремою категорією.
    if (!s.categories.some((c) => c.role === 'fees')) {
      const cat = { id: uid(), kind: 'expense', icon: '🏦', name: 'Кредити й комісії', role: 'fees', key: 'fees' };
      const i = s.categories.findIndex((c) => c.kind === 'expense' && c.name === 'Інше');
      if (i >= 0) s.categories.splice(i, 0, cat);
      else s.categories.push(cat);
    }
    s.version = 2;
  }
  if (s.version < 3) {
    // v3: ключі стандартних категорій — за назвою, з якою їх створив застосунок.
    for (const c of s.categories) c.key ??= c.role === 'fees' ? 'fees' : defaultKey(c.kind, c.name);
    s.version = 3;
  }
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
    throw new Error(t('це не схоже на резервну копію бюджету'));
  }
  return migrate(obj);
}

export async function replaceState(obj) {
  const next = validateImport(obj);
  await snapshot('restore');
  state = next;
  await save();
}

export async function resetAll() {
  await snapshot('wipe');
  state = emptyState();
  await save();
}

/* ---------- Знімки на пристрої ---------- */
// Копії стану в тій самій базі: щоденна (стан на початок дня) і перед ризикованими діями.
// Від втрати телефона не рятують, зате дають відкотити власну помилку.

const SNAP_INDEX = 'snaps';
const SNAP_KEEP = { daily: 7, event: 5 };

/** Які знімки лишити: 7 щоденних і 5 подієвих, найновіші. Список — від нових до старих. */
export function pruneSnapshots(list) {
  const keep = [];
  const drop = [];
  const n = { daily: 0, event: 0 };
  for (const x of list) {
    const kind = x.reason === 'daily' ? 'daily' : 'event';
    (n[kind]++ < SNAP_KEEP[kind] ? keep : drop).push(x);
  }
  return { keep, drop };
}

export const listSnapshots = async () => (await kvGet(SNAP_INDEX)) || [];

/** Знімок поточного стану. Щоденний — не більше одного за день. Порожній стан не зберігається. */
export async function snapshot(reason = 'daily', now = Date.now()) {
  if (!state || (!state.accounts.length && !state.txs.length)) return null;
  try {
    const list = await listSnapshots();
    const day = isoDate(new Date(now));
    if (reason === 'daily' && list.some((x) => x.reason === 'daily' && x.day === day)) return null;
    const meta = { id: `${now}-${reason}`, at: now, day, reason, txs: state.txs.length, accounts: state.accounts.length };
    await kvSet(`snap:${meta.id}`, state);
    const { keep, drop } = pruneSnapshots([meta, ...list]);
    for (const x of drop) await kvDel(`snap:${x.id}`);
    await kvSet(SNAP_INDEX, keep);
    return meta;
  } catch (e) {
    console.warn('snapshot', e); // знімок — страховка, а не причина зупиняти дію
    return null;
  }
}

/** Повертає дані до знімка; поточний стан перед цим теж зберігається знімком, тож крок можна скасувати. */
export async function restoreSnapshot(id) {
  const data = await kvGet(`snap:${id}`);
  if (!data) throw new Error(t('Знімок не знайдено'));
  await snapshot('rollback');
  state = migrate(data);
  await save();
}

/* ---------- Гроші ---------- */

const nf0 = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
  let s = String(input ?? '');
  // «1,234.50» — кома тут розділяє тисячі; інакше кома десяткова («12,5»).
  if (s.includes('.') && s.includes(',')) s = s.replace(/,/g, '');
  s = s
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

export function debtActionLabel(dir, action, kind) {
  if (kind === 'loan') return action === 'increase' ? t('Кредит') : t('Платіж');
  if (dir === 'lent') return action === 'increase' ? t('Дав у борг') : t('Мені повернули');
  return action === 'increase' ? t('Взяв у борг') : t('Я повернув');
}

/** Чи виходять гроші з рахунку при цій борговій операції. */
export const debtMoneyOut = (dir, action) => (dir === 'lent') === (action === 'increase');

/** Як операція змінює баланси рахунків: [[accountId, delta], ...] */
export function txEffects(t, debtMap) {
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
      // У платежі по кредиту комісія списується разом із тілом.
      const v = t.amount + (t.fee || 0);
      return [[t.accountId, debtMoneyOut(d.dir, t.debtAction) ? -v : v]];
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

/**
 * { [debtId]: { balance, total, repaid, fees, payments } }
 * Покупка частинами — це витрата з debtId: вона збільшує кредит, а не списує з рахунку.
 */
export function debtInfo(s = state) {
  const info = Object.fromEntries(s.debts.map((d) => [d.id, { balance: 0, total: 0, repaid: 0, fees: 0, payments: 0 }]));
  for (const t of s.txs) {
    const i = info[t.debtId];
    if (!i) continue;
    if (t.type === 'expense' || (t.type === 'debt' && t.debtAction === 'increase')) i.total += t.amount;
    else if (t.type === 'debt') {
      i.repaid += t.amount;
      i.fees += t.fee || 0;
      i.payments++;
    } else continue;
    i.balance = i.total - i.repaid;
  }
  return info;
}

/** Валюта операції: рахунку, а якщо його немає — боргу чи кредиту. */
export function currencyOf(s = state) {
  const accs = new Map(s.accounts.map((a) => [a.id, a.currency]));
  const debts = new Map(s.debts.map((d) => [d.id, d.currency]));
  return (t) => accs.get(t.accountId) ?? debts.get(t.debtId) ?? s.baseCurrency;
}

/** Скільки операція додає до витрат місяця (у її валюті). Платіж по кредиту — лише комісія. */
export const expenseOf = (t) => (t.type === 'expense' ? t.amount : t.type === 'debt' ? t.fee || 0 : 0);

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
export function monthStats(month, s = state) {
  const curOf = currencyOf(s);
  const loans = new Set(s.debts.filter((d) => d.kind === 'loan').map((d) => d.id));
  const r = { expense: 0, income: 0, byCat: new Map(), incByCat: new Map(), byTag: new Map(), loanPaid: 0, loanFees: 0 };
  const add = (map, k, v) => map.set(k, (map.get(k) || 0) + v);
  const inBase = (v, t) => convert(v, curOf(t), s.baseCurrency);
  for (const t of s.txs) {
    if (!t.date.startsWith(month)) continue;
    if (t.type === 'debt' && t.debtAction === 'decrease' && loans.has(t.debtId)) {
      const fee = inBase(t.fee || 0, t);
      r.loanPaid += inBase(t.amount, t) + fee;
      r.loanFees += fee;
      if (fee) {
        r.expense += fee;
        add(r.byCat, t.categoryId || '', fee);
      }
      continue;
    }
    if (t.type !== 'expense' && t.type !== 'income') continue;
    const v = inBase(t.amount, t);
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
  if (!Array.isArray(data) || !data.length) throw new Error(t('порожня відповідь'));
  for (const x of data) if (x.cc && x.rate > 0) state.rates[x.cc] = x.rate;
  state.ratesDate = data[0].exchangedate ?? today();
  state.ratesFetched = today();
  await save();
}

export function toCSV() {
  const accs = new Map(state.accounts.map((a) => [a.id, a]));
  const cats = new Map(state.categories.map((c) => [c.id, c]));
  const debts = new Map(state.debts.map((d) => [d.id, d]));
  const TYPES = { expense: t('Витрата'), income: t('Дохід'), transfer: t('Переказ'), adjust: t('Коригування') };
  const num = (c) => (c / 100).toFixed(2).replace('.', ',');
  const curOf = currencyOf();
  const header = ['Дата', 'Тип', 'Сума', 'Валюта', 'Рахунок', 'На рахунок', 'Сума зарахування', 'Категорія', 'Теги', 'Коментар', 'Борг або кредит', 'Комісія'];
  const rows = [header.map((h) => t(h))];
  for (const t of [...state.txs].sort((a, b) => a.date.localeCompare(b.date))) {
    const a = accs.get(t.accountId);
    const to = accs.get(t.toAccountId);
    const d = debts.get(t.debtId);
    const type = t.type === 'debt' ? debtActionLabel(d?.dir, t.debtAction, d?.kind) : TYPES[t.type];
    const signed = t.type === 'expense' ? -t.amount : t.amount;
    rows.push([
      t.date, type, num(signed), curOf(t), a?.name ?? '', to?.name ?? '',
      t.type === 'transfer' ? num(t.toAmount ?? t.amount) : '',
      catName(cats.get(t.categoryId)), (t.tags || []).join(' '), t.note || '', d?.person ?? '', t.fee ? num(t.fee) : '',
    ]);
  }
  const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}


/* ---------- Регулярні платежі ---------- */

export const FREQS = { month: t('Щомісяця'), week: t('Щотижня'), year: t('Щороку') };

export function shiftDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + n));
}

/** Наступна дата: для місяця і року тримається «якорного» дня (31 → 28 лютого → 31 березня). */
export function addPeriod(date, freq, day) {
  const [y, m, d] = date.split('-').map(Number);
  if (freq === 'week') return shiftDays(date, 7);
  const first = freq === 'year' ? new Date(y + 1, m - 1, 1) : new Date(y, m, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return isoDate(new Date(first.getFullYear(), first.getMonth(), Math.min(day || d, last)));
}

export const feeCategoryId = (s = state) => s.categories.find((c) => c.role === 'fees')?.id ?? '';

/** Чи діє шаблон: платежі закритого кредиту більше не нагадуються. */
export function recurringActive(r, info) {
  return !r.debtId || (info[r.debtId]?.balance ?? 0) > 0;
}

/** Що треба сплатити до дати `today + days` (разом із простроченим). */
export function dueRecurring(s = state, days = 7, now = today()) {
  const limit = shiftDays(now, days);
  const info = debtInfo(s);
  return s.recurring
    .filter((r) => r.next && r.next <= limit && recurringActive(r, info))
    .sort((a, b) => a.next.localeCompare(b.next));
}

/** Операція за шаблоном. Платіж по кредиту не перевищує залишку. */
export function txFromRecurring(r, date, s = state) {
  const t = { id: uid(), created: Date.now(), date, note: r.note || '', tags: [...(r.tags || [])], recurringId: r.id };
  if (r.type === 'debt') {
    const bal = debtInfo(s)[r.debtId]?.balance ?? 0;
    return {
      ...t, type: 'debt', debtId: r.debtId, debtAction: 'decrease', amount: Math.max(0, Math.min(r.amount, bal)),
      fee: r.fee || 0, categoryId: feeCategoryId(s), accountId: r.accountId,
    };
  }
  Object.assign(t, { type: r.type, amount: r.amount, accountId: r.accountId });
  if (r.type === 'transfer') {
    t.toAccountId = r.toAccountId;
    if (r.toAmount) t.toAmount = r.toAmount;
  } else t.categoryId = r.categoryId || '';
  return t;
}

/** Сума шаблону в середньому за місяць (з комісією). */
export function perMonth(r) {
  const v = r.amount + (r.fee || 0);
  return r.freq === 'week' ? Math.round((v * 52) / 12) : r.freq === 'year' ? Math.round(v / 12) : v;
}

/* ---------- Ліміти на категорії ---------- */

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/**
 * Ліміти витрат за місяць (в основній валюті).
 * status: ok | warn (90%+ або витрачаєш швидше, ніж минає місяць) | over.
 * perDay — скільки можна витрачати на день до кінця місяця (лише для поточного).
 */
export function limitsFor(month, s = state, now = today()) {
  const st = monthStats(month, s);
  const days = daysInMonth(month);
  const cur = now.slice(0, 7) === month;
  const day = +now.slice(8);
  const elapsed = cur ? day / days : month < now.slice(0, 7) ? 1 : 0;
  return s.categories
    .filter((c) => c.kind === 'expense' && c.limit > 0)
    .map((c) => {
      const spent = st.byCat.get(c.id) || 0;
      const left = c.limit - spent;
      const ratio = spent / c.limit;
      const status = spent > c.limit ? 'over' : ratio >= 0.9 || (cur && ratio > elapsed + 0.15) ? 'warn' : 'ok';
      const perDay = cur && left > 0 ? Math.floor(left / (days - day + 1)) : 0;
      return { cat: c, limit: c.limit, spent, left, ratio, status, perDay, elapsed };
    })
    .sort((a, b) => b.ratio - a.ratio);
}

/** Середні витрати категорії за попередні `n` повних місяців — підказка для ліміту. */
export function avgSpend(n = 3, s = state, now = today()) {
  const [y, m] = now.split('-').map(Number);
  const sum = new Map();
  for (let i = 1; i <= n; i++) {
    const st = monthStats(monthKey(new Date(y, m - 1 - i, 1)), s);
    for (const [k, v] of st.byCat) sum.set(k, (sum.get(k) || 0) + v);
  }
  return new Map([...sum].map(([k, v]) => [k, Math.round(v / n)]));
}
