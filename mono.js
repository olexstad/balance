// Імпорт виписки Монобанку через особистий API (https://api.monobank.ua).
// Токен лише читає виписку; запити йдуть прямо з браузера до банку (CORS дозволено).
// Тут — запити й чиста логіка «виписка → операції», без DOM, щоб тестувати в Node.

import { isoDate, txEffects, CURRENCIES, addPeriod, feeCategoryId } from './store.js';
import { guessCategory } from './quick.js';
import { t } from './i18n.js';

const API = 'https://api.monobank.ua';
const TOKEN_KEY = 'balance.monoToken';
/** Банк віддає виписку максимум за 31 добу + 1 годину і не частіше разу на 60 секунд. */
export const MAX_RANGE = 31 * 86400;
export const WAIT_MS = 61_000;
/** Скільки днів перекривати з попереднім імпортом: операції «в обробці» можуть з'явитися заднім числом. */
const OVERLAP = 2 * 86400;

export const CURRENCY_CODES = { 980: 'UAH', 840: 'USD', 978: 'EUR', 985: 'PLN', 826: 'GBP', 756: 'CHF', 203: 'CZK' };

// Токен — налаштування пристрою: у резервні копії й експорт він не потрапляє.
export const getToken = () => globalThis.localStorage?.getItem(TOKEN_KEY) || '';
export const setToken = (v) => (v ? globalThis.localStorage?.setItem(TOKEN_KEY, v) : globalThis.localStorage?.removeItem(TOKEN_KEY));

export class MonoError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function get(path, token, fetchFn = fetch) {
  let r;
  try {
    r = await fetchFn(API + path, { headers: { 'X-Token': token } });
  } catch {
    throw new MonoError(t('Немає зв’язку з Монобанком'), 0);
  }
  if (r.ok) return r.json();
  let msg = '';
  try {
    msg = (await r.json()).errorDescription || '';
  } catch {}
  if (r.status === 401 || r.status === 403) msg = t('Банк не прийняв токен — перевір, чи він правильний і чинний');
  throw new MonoError(msg || `HTTP ${r.status}`, r.status);
}

/* ---------- Рахунки й банки ---------- */

const CARD_TYPES = {
  black: 'Чорна',
  white: 'Біла',
  platinum: 'Platinum',
  iron: 'Iron',
  fop: 'ФОП',
  yellow: 'Жовта',
  eAid: 'єПідтримка',
  madeInUkraine: 'Зроблено в Україні',
  rebuilding: 'Відновлення',
};

/**
 * Картки й банки клієнта в одному списку:
 * { id, kind: 'card'|'jar', name, currency, balance, creditLimit }. Баланс — власні гроші, без кредитного ліміту.
 */
export function monoAccounts(info) {
  const cards = (info.accounts || [])
    .filter((a) => CURRENCY_CODES[a.currencyCode])
    .map((a) => {
      const currency = CURRENCY_CODES[a.currencyCode];
      const type = CARD_TYPES[a.type] ? t(CARD_TYPES[a.type]) : a.type;
      const tail = (a.maskedPan?.[0] || a.iban || '').slice(-4);
      return {
        id: a.id,
        kind: 'card',
        name: [t('Моно'), type, CURRENCIES[currency], tail && `·${tail}`].filter(Boolean).join(' '),
        currency,
        balance: a.balance - (a.creditLimit || 0),
        creditLimit: a.creditLimit || 0,
      };
    });
  const jars = (info.jars || [])
    .filter((j) => CURRENCY_CODES[j.currencyCode])
    .map((j) => ({ id: j.id, kind: 'jar', name: `🫙 ${j.title}`, currency: CURRENCY_CODES[j.currencyCode], balance: j.balance, creditLimit: 0 }));
  return [...cards, ...jars];
}

export const clientInfo = (token, fetchFn) => get('/personal/client-info', token, fetchFn);

/* ---------- Виписка ---------- */

/** Відрізки до 31 доби, від новіших до старіших. */
export function ranges(from, to) {
  const out = [];
  for (let end = to; end > from; end -= MAX_RANGE) out.push([Math.max(from, end - MAX_RANGE), end]);
  return out;
}

/** Звідки брати виписку: від попереднього імпорту з перекриттям або від обраної дати. */
export const fromFor = (mono, id, start) => (mono.last?.[id] ? mono.last[id] - OVERLAP : start);

/**
 * Завантажує виписки кількох рахунків з дотриманням ліміту банку.
 * jobs: [{ id, from, to }] (unix-секунди). onWait(seconds, done, total) — щоб показати відлік.
 * Повертає [{ account, item }]. Банк віддає до 500 операцій за раз — тоді догружаємо старіші.
 */
export async function fetchStatements(token, jobs, { fetchFn, sleep = defaultSleep, onWait, signal, now = Date.now } = {}) {
  const queue = jobs.flatMap((j) => ranges(j.from, j.to).map(([from, to]) => ({ id: j.id, from, to })));
  const out = [];
  const seen = new Set();
  let last = null;
  let done = 0;
  while (queue.length) {
    const q = queue.shift();
    const wait = last == null ? 0 : last + WAIT_MS - now();
    if (wait > 0) {
      onWait?.(Math.ceil(wait / 1000), done, done + queue.length + 1);
      await sleep(wait, signal);
    }
    if (signal?.aborted) throw new MonoError(t('Скасовано'), -1);
    last = now();
    let items;
    try {
      items = await get(`/personal/statement/${q.id}/${q.from}/${q.to}`, token, fetchFn);
    } catch (e) {
      if (e.status === 429) {
        queue.unshift(q); // забагато запитів — чекаємо й повторюємо
        continue;
      }
      throw e;
    }
    done++;
    for (const item of items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({ account: q.id, item });
    }
    if (items.length >= 500) {
      const oldest = Math.min(...items.map((i) => i.time));
      if (oldest > q.from) queue.unshift({ id: q.id, from: q.from, to: oldest });
    }
  }
  return out;
}

function defaultSleep(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });
}

/* ---------- MCC → категорія ---------- */

const MCC = {
  food: [5411, 5412, 5422, 5441, 5451, 5462, 5499, 5300],
  cafe: [5811, 5812, 5813, 5814],
  transport: [4111, 4112, 4121, 4131, 4789],
  car: [5511, 5521, 5531, 5532, 5533, 5541, 5542, 5571, 7511, 7523, 7531, 7534, 7535, 7538, 7542, 7549, 4784],
  utilities: [4900],
  phone: [4812, 4814, 4816],
  health: [5047, 5122, 5912, 5975, 5976, 8011, 8021, 8031, 8041, 8042, 8043, 8049, 8050, 8062, 8071, 8099],
  clothes: [5137, 5139, 5611, 5621, 5631, 5641, 5651, 5655, 5661, 5681, 5691, 5697, 5698, 5699, 5948, 7251],
  fun: [5733, 5735, 5816, 5945, 7832, 7841, 7911, 7922, 7929, 7932, 7933, 7941, 7991, 7992, 7993, 7994, 7996, 7997, 7998, 7999],
  subscriptions: [4899, 5815, 5817, 5818, 5968],
  gifts: [5947, 5992],
  education: [5111, 5192, 5942, 5943, 8211, 8220, 8241, 8244, 8249, 8299],
  home: [1520, 1711, 1731, 1740, 1750, 1761, 1771, 5039, 5200, 5211, 5231, 5251, 5261, 5712, 5713, 5714, 5718, 5719, 5722, 5732, 5950, 7210, 7211, 7216, 7217, 7349, 7641],
  travel: [4411, 4511, 4582, 4722, 7011, 7012, 7032, 7033],
  housing: [6513],
  fees: [6012, 6051],
};
const MCC_KEY = new Map(Object.entries(MCC).flatMap(([key, codes]) => codes.map((c) => [c, key])));

export function mccKey(mcc) {
  if (MCC_KEY.has(mcc)) return MCC_KEY.get(mcc);
  if (mcc >= 3000 && mcc <= 3299) return 'travel'; // авіакомпанії
  if (mcc >= 3351 && mcc <= 3441) return 'car'; // прокат авто
  if (mcc >= 3501 && mcc <= 3999) return 'travel'; // готелі
  return null;
}

const ATM = new Set([6010, 6011]);
const CASHBACK_RE = /кешбек|кешбэк|cashback|cash back/i;

/* ---------- Виписка → операції ---------- */

const dateOf = (sec) => isoDate(new Date(sec * 1000));
const dayDiff = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
const noteOf = (item) => [item.description, item.comment].map((x) => String(x ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');

/**
 * Чернетка імпорту: [{ key, ids, type, amount, toAmount?, accountId, toAccountId?, categoryId, date, time, note, hold,
 *   dup: ручна операція, схожа на цю (або null), selected }].
 * Уже імпортовані й пропущені раніше операції не повертаються.
 *  - переказ між своїми картками/банками → один переказ;
 *  - зняття готівки → переказ на рахунок готівки в тій самій валюті (якщо він є);
 *  - решта → витрата або дохід з угаданою категорією;
 *  - схожі на записані вручну (той самий рахунок і сума, дата ±1 день) не позначаються;
 *  - збіг з регулярним платежем (рахунок, сума, ±3 дні від дати) зараховується як цей платіж,
 *    а платіж по кредиту стає погашенням кредиту з комісією, а не витратою.
 */
export function planImport(fetched, { state, links, index = null }) {
  const imported = new Set(state.txs.flatMap((x) => x.ext || []));
  const ignored = state.mono?.ignored || {};
  const accById = new Map(state.accounts.map((a) => [a.id, a]));
  const items = fetched.filter(({ account, item }) => links[account] && accById.has(links[account]) && !imported.has(item.id) && !ignored[item.id]);
  const used = new Set();
  const rows = [];

  // Перекази між своїми: виходить з одного, приходить на інший, у межах 2 хвилин.
  const outs = items.filter((x) => x.item.amount < 0);
  const ins = items.filter((x) => x.item.amount > 0);
  for (const o of outs) {
    const match = ins
      .filter((i) => !used.has(i.item.id) && i.account !== o.account && links[i.account] !== links[o.account])
      .filter((i) => Math.abs(i.item.time - o.item.time) <= 120)
      .find((i) => {
        const a = -o.item.amount;
        const b = i.item.amount;
        return a === b || Math.abs(o.item.operationAmount) === b || Math.abs(i.item.operationAmount) === a;
      });
    if (!match) continue;
    used.add(o.item.id).add(match.item.id);
    const from = links[o.account];
    const to = links[match.account];
    const cross = accById.get(from).currency !== accById.get(to).currency;
    rows.push({
      type: 'transfer', ids: [o.item.id, match.item.id], amount: -o.item.amount, ...(cross && { toAmount: match.item.amount }),
      accountId: from, toAccountId: to, time: o.item.time, note: noteOf(o.item), hold: o.item.hold || match.item.hold,
    });
  }

  for (const { account, item } of items) {
    if (used.has(item.id)) continue;
    const accountId = links[account];
    const acc = accById.get(accountId);
    const base = { ids: [item.id], accountId, time: item.time, note: noteOf(item), hold: !!item.hold };
    if (item.amount < 0 && (ATM.has(item.mcc) || ATM.has(item.originalMcc))) {
      const cash = state.accounts.find((a) => a.type === 'cash' && !a.archived && a.currency === acc.currency);
      if (cash) {
        rows.push({ ...base, type: 'transfer', amount: -item.amount, toAccountId: cash.id });
        continue;
      }
    }
    const kind = item.amount < 0 ? 'expense' : 'income';
    const hintKey = kind === 'income' ? (CASHBACK_RE.test(item.description) ? 'cashback' : null) : mccKey(item.mcc) ?? mccKey(item.originalMcc);
    rows.push({
      ...base,
      type: kind,
      amount: Math.abs(item.amount),
      categoryId: guessCategory(base.note, { kind, categories: state.categories, index, hintKey }),
    });
  }

  // Схожі ручні записи: та сама зміна балансу на тому самому рахунку, дата ±1 день.
  const debtMap = new Map(state.debts.map((d) => [d.id, d]));
  const manual = state.txs.filter((x) => !x.ext?.length);
  const taken = new Set();
  rows.sort((a, b) => b.time - a.time);
  for (const r of rows) {
    r.date = dateOf(r.time);
    r.key = r.ids.join('+');
    const delta = r.type === 'income' ? r.amount : -r.amount;
    r.dup =
      manual.find(
        (x) =>
          !taken.has(x.id) &&
          dayDiff(x.date, r.date) <= 1 &&
          txEffects(x, debtMap).some(([id, v]) => id === r.accountId && v === delta),
      ) ?? null;
    if (r.dup) taken.add(r.dup.id);
    r.selected = !r.dup;
  }

  const recs = (state.recurring || []).filter((x) => x.next);
  const usedRec = new Set();
  for (const r of [...rows].reverse()) {
    if (r.dup) continue;
    const rec = recs.find(
      (x) =>
        !usedRec.has(x.id) &&
        x.accountId === r.accountId &&
        dayDiff(x.next, r.date) <= 3 &&
        (x.type === 'debt'
          ? r.type === 'expense' && r.amount === x.amount + (x.fee || 0)
          : x.type === r.type && x.amount === r.amount && (x.type !== 'transfer' || x.toAccountId === r.toAccountId)),
    );
    if (!rec) continue;
    usedRec.add(rec.id);
    r.recurringId = rec.id;
    if (rec.type === 'debt') Object.assign(r, { type: 'debt', debtId: rec.debtId, amount: rec.amount, fee: rec.fee || 0, categoryId: feeCategoryId(state) });
    else if (rec.categoryId) r.categoryId = rec.categoryId;
  }
  return rows;
}

/** Нові операції з обраних рядків. Непозначені дублікати прив'язуються до ручних записів, щоб не з'являтися знову. */
export function applyImport(st, rows, { uid, fetchedTo, accountsFetched, balancesNow }) {
  st.mono.ignored ??= {};
  for (const r of rows) {
    if (r.selected) {
      st.txs.push({
        id: uid(), created: Date.now(), type: r.type, amount: r.amount, accountId: r.accountId,
        ...(r.toAccountId && { toAccountId: r.toAccountId }), ...(r.toAmount != null && { toAmount: r.toAmount }),
        ...(r.type !== 'transfer' && { categoryId: r.categoryId || '' }),
        ...(r.type === 'debt' && { debtId: r.debtId, debtAction: 'decrease', fee: r.fee }),
        ...(r.recurringId && { recurringId: r.recurringId }),
        date: r.date, note: r.note, tags: [], ext: r.ids,
      });
      // Регулярний платіж сплачено — нагадування переходить на наступний період.
      const rec = r.recurringId && st.recurring.find((x) => x.id === r.recurringId);
      if (rec && rec.next <= addPeriod(r.date, 'week')) rec.next = addPeriod(rec.next, rec.freq, rec.day);
    } else if (r.dup) {
      const x = st.txs.find((y) => y.id === r.dup.id);
      if (x) x.ext = [...(x.ext || []), ...r.ids];
    } else for (const id of r.ids) st.mono.ignored[id] = r.time;
  }
  st.mono.last ??= {};
  for (const id of accountsFetched) st.mono.last[id] = fetchedTo;
  // Пропущені давніше за 60 днів уже не потраплять у вікно імпорту.
  for (const [id, time] of Object.entries(st.mono.ignored)) if (time < fetchedTo - 60 * 86400) delete st.mono.ignored[id];
  // Рахунки, щойно створені для Монобанку: початковий залишок такий, щоб баланс збігся з банком.
  const debtMap = new Map(st.debts.map((d) => [d.id, d]));
  for (const a of st.accounts) {
    if (!a.monoFresh) continue;
    const monoId = Object.keys(st.mono.links).find((k) => st.mono.links[k] === a.id);
    if (balancesNow[monoId] == null) continue;
    let sum = 0;
    for (const x of st.txs) for (const [id, v] of txEffects(x, debtMap)) if (id === a.id) sum += v;
    a.initial = balancesNow[monoId] - sum;
    delete a.monoFresh;
  }
}

/** Поточний баланс за випискою: залишок після найновішої операції, без кредитного ліміту. */
export function bankBalances(fetched, monoList) {
  const out = {};
  for (const m of monoList) out[m.id] = m.balance;
  const newest = {};
  for (const { account, item } of fetched) if (!newest[account] || item.time > newest[account].time) newest[account] = item;
  for (const m of monoList) if (newest[m.id]) out[m.id] = newest[m.id].balance - (m.creditLimit || 0);
  return out;
}
