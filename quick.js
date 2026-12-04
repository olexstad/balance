// Швидке введення: «кава 85 моно #робота вчора» → поля операції.
// Розуміє українську й англійську одночасно, незалежно від мови інтерфейсу.
// Чиста функція без DOM, щоб її можна було тестувати в Node.

import { parseAmount, isoDate, DEFAULT_NAMES } from './store.js';
import { tr } from './i18n.js';

const norm = (s) => s.toLowerCase().replace(/[’ʼ`]/g, "'");
// Груба основа слова, щоб «кава/каву/кави» збігалися: 3 літери для коротких слів, 4 для довших.
const stem = (w) => w.slice(0, w.length <= 4 ? 3 : 4);
const isWord = (w) => /^[\p{L}'][\p{L}\p{N}'-]*$/u.test(w);

const CURRENCY_WORDS = [
  [/^(₴|грн|гривень|гривні|гривня|гривен|uah|hryvnias?)$/, 'UAH'],
  [/^(\$|usd|дол|долар\p{L}*|бакс\p{L}*|dollars?|bucks?)$/u, 'USD'],
  [/^(€|eur|євро|euros?)$/, 'EUR'],
  [/^(zł|pln|злот\p{L}*|zloty|zlotys)$/u, 'PLN'],
];
const CUR_SYMBOL = { '₴': 'UAH', грн: 'UAH', uah: 'UAH', $: 'USD', usd: 'USD', дол: 'USD', '€': 'EUR', eur: 'EUR', pln: 'PLN', zł: 'PLN' };
const currencyWord = (w) => CURRENCY_WORDS.find(([re]) => re.test(w))?.[1] ?? null;

const MONEY_RE = /^([+\-−])?([$€₴])?(\d[\d.,]*(?:[+\-−]\d[\d.,]*)*)(к|k|тис)?([$€₴]|грн|uah|usd|eur|дол|pln|zł)?$/i;
const DATE_RE = /^(\d{1,2})([./])(\d{1,2})(?:[./](\d{2}|\d{4}))?$/;
const RELATIVE_DAYS = { сьогодні: 0, сьогодня: 0, вчора: -1, учора: -1, позавчора: -2, today: 0, yesterday: -1 };
const CASH_WORDS = ['кеш', 'кешем', 'нал', 'налом', 'готівкою', 'готівка', 'cash'];

/** Ключові слова → ключі стандартних категорій (порівняння за початком слова), українські й англійські. */
const DICTIONARY = {
  food: ['продукт', 'сільпо', 'атб', 'novus', 'новус', 'фора', 'варус', 'ашан', 'супермаркет', 'хліб', 'молок', 'овоч', 'фрукт', "м'яс",
    'grocer', 'supermarket', 'bread', 'milk', 'vegetabl', 'fruit', 'meat', 'silpo', 'auchan'],
  cafe: ['кав', 'кафе', 'ресторан', 'обід', 'вечер', 'сніданок', 'піц', 'суш', 'бургер', 'макдон', 'kfc', 'лате', 'капуч', 'пиво', 'glovo', 'глово',
    'coffee', 'cafe', 'café', 'restaurant', 'lunch', 'dinner', 'breakfast', 'pizza', 'sushi', 'burger', 'mcdonald', 'latte', 'cappuc', 'beer'],
  transport: ['таксі', 'uber', 'убер', 'bolt', 'болт', 'uklon', 'уклон', 'метро', 'автобус', 'маршрут', 'проїзд', 'потяг', 'поїзд', 'укрзаліз', 'електричк',
    'taxi', 'subway', 'metro', 'bus', 'train', 'tram', 'ticket'],
  car: ['бенз', 'заправ', 'пальн', 'дизел', 'wog', 'окко', 'okko', 'socar', 'мийк', 'парков', 'шиномонт',
    'fuel', 'petrol', 'diesel', 'parking', 'carwash', 'tyre', 'tire'],
  housing: ['оренд', 'квартир', 'rent', 'apartment'],
  utilities: ['комунал', 'світло', 'газ', 'вода', 'опален', 'осбб', 'електроенерг',
    'utilit', 'electric', 'water', 'heating', 'gas'],
  phone: ['київстар', 'kyivstar', 'vodafone', 'водафон', 'lifecell', 'лайфсел', 'інтернет', 'мобільн', 'internet', 'mobile', 'phone'],
  health: ['аптек', 'ліки', 'лікар', 'стомат', 'аналіз', 'клінік', 'вітамін',
    'pharmac', 'medicine', 'doctor', 'dentist', 'clinic', 'vitamin', 'pills'],
  clothes: ['одяг', 'взутт', 'кросівк', 'футболк', 'куртк', 'джинс', 'штани',
    'clothes', 'shoes', 'sneaker', 'tshirt', 'jacket', 'jeans', 'trousers', 'pants'],
  fun: ['кіно', 'концерт', 'театр', 'steam', 'playstation', 'боулінг', 'квест',
    'cinema', 'movie', 'concert', 'theatre', 'theater', 'bowling'],
  subscriptions: ['підписк', 'netflix', 'spotify', 'youtube', 'icloud', 'chatgpt', 'claude', 'megogo', 'мегого', 'subscript'],
  gifts: ['подарун', 'квіти', 'gift', 'present', 'flowers'],
  'gifts-in': ['подарун', 'gift', 'present'],
  education: ['курс', 'книг', 'навчан', 'школ', 'універ', 'course', 'book', 'school', 'tuition', 'universit'],
  home: ['побут', 'господар', 'прибиран', 'ikea', 'ікеа', 'епіцентр', 'меблі', 'посуд', 'household', 'cleaning', 'furniture', 'dishes'],
  travel: ['готел', 'авіа', 'літак', 'booking', 'airbnb', 'подорож', 'відпуст', 'hotel', 'flight', 'plane', 'trip', 'vacation', 'holiday'],
  fees: ['комісі', 'кредит', 'розстроч', 'commission', 'loan', 'interest'],
  salary: ['зарплат', 'зп', 'аванс', 'salary', 'paycheck', 'wage'],
  freelance: ['фріланс', 'upwork', 'freelanc'],
  cashback: ['кешбек', 'кешбэк', 'відсотк', 'депозит', 'cashback', 'deposit'],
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

// Латиниця для порівняння назв: «mono» = «Моно», «privat» = «Приват», «oschad» = «Ощад».
const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'e', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'i', й: 'i',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'sch', ь: '', ю: 'iu', я: 'ia', ы: 'i', э: 'e', ё: 'e', ъ: '', "'": '',
};
const latin = (w) =>
  [...w].map((ch) => TRANSLIT[ch] ?? ch).join('').replace(/y/g, 'i').replace(/w/g, 'v').replace(/kh/g, 'h').replace(/j/g, 'i');

function accountMatcher(accounts) {
  const list = accounts
    .filter((a) => !a.archived)
    .map((a) => ({ a, words: norm(a.name).split(/\s+/).map(latin), whole: latin(norm(a.name)), aliases: (a.aliases || []).map((x) => latin(norm(x))) }));
  return (w, exactOnly = false) => {
    if (!isWord(w)) return null;
    const lw = latin(w);
    let prefix = null;
    for (const { a, words, whole, aliases } of list) {
      if (aliases.includes(lw) || words.includes(lw) || whole === lw) return a;
      if (a.type === 'cash' && CASH_WORDS.includes(w)) return a;
      if (!exactOnly && !prefix && lw.length >= 3 && words.some((x) => x.startsWith(lw))) prefix = a;
    }
    return prefix;
  };
}

/** Назви, за якими впізнається категорія: власна, а для стандартної — ще й англійська. */
function categoryNames(c) {
  const names = [c.name];
  if (c.key && c.name === DEFAULT_NAMES[c.key]) names.push(tr('en', c.name));
  return names.map(norm);
}

const STOP_WORDS = new Set(['and', 'the', 'for']);

function categoryScore(w, c, index) {
  const names = categoryNames(c);
  // Службові слова з назв («Дім і побут», «Home and household») категорію не визначають.
  if (names.some((name) => name === w || (w.length >= 3 && !STOP_WORDS.has(w) && name.split(/\s+/).includes(w)))) return 100;
  const learned = index?.get(stem(w))?.get(c.id);
  if (learned) return 50 + learned;
  // Довше ключове слово точніше: «водафон» → Зв'язок, а не «вода» → Комуналка.
  const dict = (DICTIONARY[c.key] || []).filter((k) => w.startsWith(k));
  if (dict.length) return 40 + Math.min(9, Math.max(...dict.map((k) => k.length)));
  if (w.length >= 4 && names.some((name) => name.startsWith(w))) return 30;
  return 0;
}

/**
 * Категорія для готового тексту (опис з банківської виписки).
 * Твоя історія й точна назва категорії важать найбільше, далі — підказка банку (MCC), далі — словник.
 */
export function guessCategory(text, { kind = 'expense', categories = [], index = null, hintKey = null } = {}) {
  const pool = categories.filter((c) => c.kind === kind);
  let best = null;
  for (const w of norm(String(text ?? '')).split(/[\s,.;:!?«»"()/*№#]+/)) {
    if (!isWord(w)) continue;
    for (const c of pool) {
      const score = categoryScore(w, c, index);
      if (score > (best?.score ?? 0)) best = { c, score };
    }
  }
  if (best && best.score >= 50) return best.c.id;
  const hinted = hintKey && pool.find((c) => c.key === hintKey);
  if (hinted) return hinted.id;
  if (best) return best.c.id;
  return pool.find((c) => c.key === (kind === 'income' ? 'other-in' : 'other'))?.id ?? '';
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
