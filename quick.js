// Швидке введення: «кава 85 моно #робота вчора» → поля операції.
// Чиста функція без DOM, щоб її можна було тестувати в Node.

import { parseAmount, isoDate } from './store.js';

const norm = (s) => s.toLowerCase().replace(/[’ʼ`]/g, "'");
// Груба основа слова, щоб «кава/каву/кави» збігалися: 3 літери для коротких слів, 4 для довших.
const stem = (w) => w.slice(0, w.length <= 4 ? 3 : 4);
const isWord = (w) => /^[\p{L}'][\p{L}\p{N}'-]*$/u.test(w);

const CURRENCY_WORDS = [
  [/^(₴|грн|гривень|гривні|гривня|гривен|uah)$/, 'UAH'],
  [/^(\$|usd|дол|долар\p{L}*|бакс\p{L}*)$/u, 'USD'],
  [/^(€|eur|євро)$/, 'EUR'],
  [/^(zł|pln|злот\p{L}*)$/u, 'PLN'],
];
const CUR_SYMBOL = { '₴': 'UAH', грн: 'UAH', uah: 'UAH', $: 'USD', usd: 'USD', дол: 'USD', '€': 'EUR', eur: 'EUR', pln: 'PLN', zł: 'PLN' };
const currencyWord = (w) => CURRENCY_WORDS.find(([re]) => re.test(w))?.[1] ?? null;

const MONEY_RE = /^([+\-−])?([$€₴])?(\d[\d.,]*(?:[+\-−]\d[\d.,]*)*)(к|k|тис)?([$€₴]|грн|uah|usd|eur|дол|pln|zł)?$/i;
const DATE_RE = /^(\d{1,2})([./])(\d{1,2})(?:[./](\d{2}|\d{4}))?$/;
const RELATIVE_DAYS = { сьогодні: 0, сьогодня: 0, вчора: -1, учора: -1, позавчора: -2 };
const CASH_WORDS = ['кеш', 'кешем', 'нал', 'налом', 'готівкою', 'готівка', 'cash'];

/** Ключові слова → назви стандартних категорій (порівняння за початком слова). */
const DICTIONARY = {
  Продукти: ['продукт', 'сільпо', 'атб', 'novus', 'новус', 'фора', 'варус', 'ашан', 'супермаркет', 'хліб', 'молок', 'овоч', 'фрукт', "м'яс"],
  Кафе: ['кав', 'кафе', 'ресторан', 'обід', 'вечер', 'сніданок', 'піц', 'суш', 'бургер', 'макдон', 'kfc', 'лате', 'капуч', 'пиво', 'glovo', 'глово'],
  Транспорт: ['таксі', 'uber', 'убер', 'bolt', 'болт', 'uklon', 'уклон', 'метро', 'автобус', 'маршрут', 'проїзд', 'потяг', 'поїзд', 'укрзаліз', 'електричк'],
  Авто: ['бенз', 'заправ', 'пальн', 'дизел', 'wog', 'окко', 'okko', 'socar', 'мийк', 'парков', 'шиномонт'],
  Житло: ['оренд', 'квартир'],
  Комуналка: ['комунал', 'світло', 'газ', 'вода', 'опален', 'осбб', 'електроенерг'],
  "Зв'язок": ['київстар', 'kyivstar', 'vodafone', 'водафон', 'lifecell', 'лайфсел', 'інтернет', 'мобільн'],
  "Здоров'я": ['аптек', 'ліки', 'лікар', 'стомат', 'аналіз', 'клінік', 'вітамін'],
  Одяг: ['одяг', 'взутт', 'кросівк', 'футболк', 'куртк', 'джинс', 'штани'],
  Розваги: ['кіно', 'концерт', 'театр', 'steam', 'playstation', 'боулінг', 'квест'],
  Підписки: ['підписк', 'netflix', 'spotify', 'youtube', 'icloud', 'chatgpt', 'claude', 'megogo', 'мегого'],
  Подарунки: ['подарун', 'квіти'],
  Освіта: ['курс', 'книг', 'навчан', 'школ', 'універ'],
  'Дім і побут': ['побут', 'господар', 'прибиран', 'ikea', 'ікеа', 'епіцентр', 'меблі', 'посуд'],
  Подорожі: ['готел', 'авіа', 'літак', 'booking', 'airbnb', 'подорож', 'відпуст'],
  Зарплата: ['зарплат', 'зп', 'аванс', 'salary'],
  Фріланс: ['фріланс', 'upwork'],
  'Кешбек і відсотки': ['кешбек', 'кешбэк', 'відсотк', 'депозит'],
  'Кредити й комісії': ['комісі', 'кредит', 'розстроч'],
};

/** Що зазвичай означають слова з коментарів: stem → Map(categoryId → кількість). */
export function buildIndex(txs) {
  const index = new Map();
  for (const t of txs) {
    if ((t.type !== 'expense' && t.type !== 'income') || !t.categoryId || !t.note) continue;
    for (const w of norm(t.note).split(/\s+/)) {
      if (w.length < 3 || !isWord(w)) continue;
      const k = stem(w);
      if (!index.has(k)) index.set(k, new Map());
      const m = index.get(k);
      m.set(t.categoryId, (m.get(t.categoryId) || 0) + 1);
    }
  }
  return index;
}

function parseDateToken(tok, today) {
  const m = tok.match(DATE_RE);
  if (!m) return null;
  const d = +m[1];
  const mo = +m[3];
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  const [ty, tm, td] = today.split('-').map(Number);
  let y = m[4] ? (m[4].length === 2 ? 2000 + +m[4] : +m[4]) : ty;
  let date = new Date(y, mo - 1, d);
  if (date.getMonth() !== mo - 1) return null; // 31.02
  // Без року і в майбутньому — це, мабуть, торік.
  if (!m[4] && date > new Date(ty, tm - 1, td)) date = new Date(y - 1, mo - 1, d);
  return { iso: isoDate(date), slash: m[2] === '/' };
}

function shiftDays(today, n) {
  const [y, m, d] = today.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + n));
}

function parseMoney(tok) {
  const m = tok.match(MONEY_RE);
  if (!m) return null;
  let cents = parseAmount(m[3]);
  if (Number.isNaN(cents)) return null;
  if (m[4]) cents *= 1000;
  const sign = m[1] ? (m[1] === '+' ? '+' : '-') : null;
  const curTok = (m[2] || m[5] || '').toLowerCase();
  return { cents: Math.abs(cents), sign, currency: CUR_SYMBOL[curTok] ?? null };
}

function accountMatcher(accounts) {
  const list = accounts.filter((a) => !a.archived);
  return (w, exactOnly = false) => {
    if (!isWord(w)) return null;
    let prefix = null;
    for (const a of list) {
      const words = norm(a.name).split(/\s+/);
      const aliases = (a.aliases || []).map(norm);
      if (aliases.includes(w) || words.includes(w) || norm(a.name) === w) return a;
      if (a.type === 'cash' && CASH_WORDS.includes(w)) return a;
      if (!exactOnly && !prefix && w.length >= 3 && words.some((x) => x.startsWith(w))) prefix = a;
    }
    return prefix;
  };
}

function categoryScore(w, c, index) {
  const name = norm(c.name);
  // Службові слова з назв («Дім і побут», «Кредити й комісії») категорію не визначають.
  if (name === w || (w.length >= 3 && name.split(/\s+/).includes(w))) return 100;
  const learned = index?.get(stem(w))?.get(c.id);
  if (learned) return 50 + learned;
  // Довше ключове слово точніше: «водафон» → Зв'язок, а не «вода» → Комуналка.
  const dict = (DICTIONARY[c.name] || []).filter((k) => w.startsWith(k));
  if (dict.length) return 40 + Math.min(9, Math.max(...dict.map((k) => k.length)));
  if (w.length >= 4 && name.startsWith(w)) return 30;
  return 0;
}

/**
 * @returns {{type, amount, toAmount, accountId, toAccountId, categoryId, tags, note, date, currency}}
 *   null у полі означає «не вказано» — форма лишає своє значення.
 */
export function parseQuick(text, { accounts = [], categories = [], index = null, today = isoDate(new Date()) } = {}) {
  const res = {
    type: null, amount: null, toAmount: null, accountId: null, toAccountId: null,
    categoryId: null, tags: [], note: '', date: null, currency: null,
  };
  const orig = String(text ?? '').replace(/\s*(->|→|=>|>)\s*/g, ' > ').trim().split(/\s+/).filter(Boolean);
  if (!orig.length) return res;
  const tokens = orig.map((t) => norm(t).replace(/[,;:!?]+$/, ''));
  const used = tokens.map(() => false);
  const arrow = tokens.indexOf('>');
  if (arrow >= 0) used[arrow] = true;

  const matchAccount = accountMatcher(accounts);

  // Теги, відносні дати, валюти окремим словом («долари» — валюта, якщо так не звуть рахунок)
  tokens.forEach((t, i) => {
    if (t.startsWith('#') && t.length > 1) {
      res.tags.push(t.replace(/^#+/, ''));
      used[i] = true;
    } else if (t in RELATIVE_DAYS) {
      res.date = shiftDays(today, RELATIVE_DAYS[t]);
      used[i] = true;
    } else if (currencyWord(t) && !matchAccount(t, true)) {
      res.currency ??= currencyWord(t);
      used[i] = true;
    }
  });
  res.tags = [...new Set(res.tags)];

  // Числа: суми й дати
  const money = [];
  const dates = [];
  tokens.forEach((t, i) => {
    if (used[i]) return;
    const d = parseDateToken(t, today);
    const m = parseMoney(t);
    if (d) dates.push({ i, ...d });
    if (m && !d) money.push({ i, ...m });
  });
  for (const d of dates) {
    // «5/12» — завжди дата; «12.11» — дата, лише якщо поруч є інше число для суми.
    if (!res.date && (d.slash || money.length)) {
      res.date = d.iso;
      used[d.i] = true;
    }
  }
  for (const d of dates) {
    const m = !used[d.i] && parseMoney(tokens[d.i]);
    if (m) money.push({ i: d.i, ...m });
  }
  const amounts = money.filter((m) => !used[m.i]);
  let sign = null;
  if (arrow >= 0) {
    const [a, b] = amounts;
    if (a) {
      res.amount = a.cents;
      used[a.i] = true;
      res.currency ??= a.currency;
    }
    if (b) {
      res.toAmount = b.cents;
      used[b.i] = true;
    }
  } else if (amounts.length) {
    const best = amounts.reduce((x, y) => (y.cents > x.cents ? y : x));
    res.amount = best.cents;
    sign = best.sign;
    res.currency ??= best.currency;
    used[best.i] = true;
  }

  // Рахунки
  const findAccount = (from, to) => {
    for (let i = from; i < to; i++) {
      if (used[i]) continue;
      const a = matchAccount(tokens[i]);
      if (a) {
        used[i] = true;
        return a;
      }
    }
    return null;
  };
  if (arrow >= 0) {
    res.type = 'transfer';
    res.accountId = findAccount(0, arrow)?.id ?? null;
    res.toAccountId = findAccount(arrow + 1, tokens.length)?.id ?? null;
  } else {
    res.accountId = findAccount(0, tokens.length)?.id ?? null;
  }
  if (!res.accountId && res.currency) {
    res.accountId = accounts.find((a) => !a.archived && a.currency === res.currency)?.id ?? null;
  }

  // Категорія — за найкращим словом
  if (arrow < 0) {
    const pool = categories.filter((c) => !sign || c.kind === (sign === '+' ? 'income' : 'expense'));
    let best = null;
    tokens.forEach((w, i) => {
      if (used[i] || !isWord(w)) return;
      for (const c of pool) {
        const score = categoryScore(w, c, index);
        // При рівності перевага витратам: так буває частіше.
        if (score && (!best || score > best.score || (score === best.score && c.kind === 'expense' && best.c.kind !== 'expense'))) {
          best = { c, score, i };
        }
      }
    });
    if (best) {
      res.categoryId = best.c.id;
      if (best.score === 100) used[best.i] = true; // назву категорії в коментар не дублюємо
    }
    res.type = sign === '+' ? 'income' : sign === '-' ? 'expense' : (best?.c.kind ?? null);
  }

  res.note = orig.filter((_, i) => !used[i]).join(' ');
  return res;
}
