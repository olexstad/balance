// Мова інтерфейсу. Ключі — українські рядки з коду; i18n-en.js перекладає їх англійською.
// Мова — налаштування пристрою (localStorage), тож відома ще до завантаження даних;
// після перемикання застосунок перезавантажується.

import EN from './i18n-en.js';

const KEY = 'balance.lang';
export const LANGS = { uk: 'Українська', en: 'English' };
const DICTS = { en: EN };

function readLang() {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v in LANGS ? v : 'uk';
  } catch {
    return 'uk';
  }
}

export const lang = readLang();
/** Локаль для Intl: дати, числа. en-GB — день перед місяцем, як звично. */
export const locale = lang === 'en' ? 'en-GB' : 'uk-UA';

export function setLang(l) {
  globalThis.localStorage?.setItem(KEY, l);
}

/** Переклад рядка в мову `l`. Параметри: t('лишилось {x}', { x: '5 ₴' }). */
export function tr(l, s, params) {
  let out = DICTS[l]?.[s] ?? s;
  if (params) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
  return out;
}

export const t = (s, params) => tr(lang, s, params);

const RULES = { uk: new Intl.PluralRules('uk-UA'), en: new Intl.PluralRules('en') };
const ORDER = { uk: ['one', 'few', 'many', 'other'], en: ['one', 'other'] };

/**
 * Множина: tp(n, '{n} операція|{n} операції|{n} операцій').
 * Українська — 3 форми (1, 2–4, 5+), англійська — 2 (one|other).
 */
export function tp(n, forms, params = {}) {
  const list = t(forms).split('|');
  const i = ORDER[lang].indexOf(RULES[lang].select(n));
  return list[Math.min(i < 0 ? list.length - 1 : i, list.length - 1)].replace(/\{(\w+)\}/g, (m, k) =>
    k === 'n' ? n : k in params ? params[k] : m,
  );
}

/** Усі ключі англійського словника — для тесту повноти. */
export const enKeys = () => Object.keys(EN);
