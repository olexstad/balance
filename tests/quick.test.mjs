// Запуск: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuick, buildIndex } from '../quick.js';

const accounts = [
  { id: 'mono', name: 'Моно чорна', type: 'card', currency: 'UAH' },
  { id: 'cash', name: 'Готівка', type: 'cash', currency: 'UAH' },
  { id: 'usd', name: 'Долари', type: 'cash', currency: 'USD' },
  { id: 'pk', name: 'Приват кредитка', type: 'credit', currency: 'UAH', aliases: ['пк'] },
  { id: 'old', name: 'Стара', type: 'card', currency: 'UAH', archived: true },
];
const cat = (id, kind, name, key) => ({ id, kind, name, key });
const categories = [
  cat('food', 'expense', 'Продукти', 'food'),
  cat('cafe', 'expense', 'Кафе', 'cafe'),
  cat('taxi', 'expense', 'Транспорт', 'transport'),
  cat('util', 'expense', 'Комуналка', 'utilities'),
  cat('phone', 'expense', "Зв'язок", 'phone'),
  cat('gift', 'expense', 'Подарунки', 'gifts'),
  cat('other', 'expense', 'Інше', 'other'),
  cat('salary', 'income', 'Зарплата', 'salary'),
  cat('gift-in', 'income', 'Подарунки', 'gifts-in'),
];
const today = '2026-12-03';
const p = (text, extra = {}) => parseQuick(text, { accounts, categories, today, ...extra });

test('базовий випадок: слово, сума, рахунок, тег', () => {
  const r = p('кава 85 моно #робота');
  assert.equal(r.amount, 8500);
  assert.equal(r.accountId, 'mono');
  assert.equal(r.categoryId, 'cafe');
  assert.equal(r.type, 'expense');
  assert.deepEqual(r.tags, ['робота']);
  assert.equal(r.note, 'кава');
  assert.equal(r.date, null);
});

test('порядок слів не важливий, копійки через кому, вираз', () => {
  assert.equal(p('85,50 кава').amount, 8550);
  assert.equal(p('обід 230+40').amount, 27000);
  assert.equal(p('моно 1,5к таксі').amount, 150000);
});

test('дохід: явний плюс і за категорією', () => {
  const a = p('+45000 зарплата');
  assert.equal(a.type, 'income');
  assert.equal(a.categoryId, 'salary');
  assert.equal(a.note, '', 'назва категорії не дублюється в коментарі');
  const b = p('зп 45000');
  assert.equal(b.type, 'income');
  assert.equal(b.categoryId, 'salary');
});

test('явний плюс шукає лише серед доходів', () => {
  const r = p('+500 подарунок');
  assert.equal(r.type, 'income');
  assert.equal(r.categoryId, 'gift-in');
  assert.equal(p('500 подарунок').categoryId, 'gift');
});

test('переказ між рахунками, зокрема валютний', () => {
  const r = p('моно > готівка 2000');
  assert.equal(r.type, 'transfer');
  assert.equal(r.accountId, 'mono');
  assert.equal(r.toAccountId, 'cash');
  assert.equal(r.amount, 200000);
  const x = p('моно→долари 20000 440');
  assert.equal(x.toAccountId, 'usd');
  assert.equal(x.amount, 2000000);
  assert.equal(x.toAmount, 44000);
});

test('дати: вчора, дд.мм, дд/мм, торік', () => {
  assert.equal(p('таксі 180 вчора').date, '2026-12-02');
  assert.equal(p('таксі 180 позавчора').date, '2026-12-01');
  assert.equal(p('таксі 180 28.11').date, '2026-11-28');
  assert.equal(p('таксі 180 28.11').amount, 18000);
  assert.equal(p('5/12 продукти 300').date, '2025-12-05', 'майбутня дата без року — торік');
  const amountOnly = p('кава 12.50');
  assert.equal(amountOnly.amount, 1250, 'одне число з крапкою — це сума');
  assert.equal(amountOnly.date, null);
});

test('рахунок: скорочення, синоніми готівки, валюта, архів', () => {
  assert.equal(p('пк 300 продукти').accountId, 'pk');
  assert.equal(p('кеш 50 кава').accountId, 'cash');
  assert.equal(p('кава 5$').accountId, 'usd');
  assert.equal(p('кава 5 дол').accountId, 'usd');
  assert.equal(p('стара 100').accountId, null);
  assert.equal(p('кава 85').accountId, null, 'без рахунку — лишається вибір форми');
});

test('довше ключове слово точніше', () => {
  assert.equal(p('водафон 250').categoryId, 'phone');
  assert.equal(p('вода 250').categoryId, 'util');
});

test('навчання на історії перемагає словник', () => {
  const index = buildIndex([
    { type: 'expense', categoryId: 'food', note: 'кава в зернах' },
    { type: 'expense', categoryId: 'food', note: 'кава' },
  ]);
  assert.equal(p('кава 300', { index }).categoryId, 'food');
  assert.equal(p('каву 300', { index }).categoryId, 'food', 'інша форма слова');
});

test('найбільше число — сума, решта в коментарі', () => {
  const r = p('2 кави 170');
  assert.equal(r.amount, 17000);
  assert.equal(r.note, '2 кави');
});

test('службові слова з назв категорій не спрацьовують', () => {
  const cats = [...categories, cat('home', 'expense', 'Дім і побут', 'home'), cat('fees', 'expense', 'Кредити й комісії', 'fees')];
  const r = parseQuick('кава й тістечко 120', { accounts, categories: cats, today });
  assert.equal(r.categoryId, 'cafe');
  assert.equal(r.note, 'кава й тістечко');
  assert.equal(parseQuick('комісія 50', { accounts, categories: cats, today }).categoryId, 'fees');
  const en = parseQuick('bread and milk 120', { accounts, categories: cats, today });
  assert.notEqual(en.categoryId, 'home', '«and» з «Home and household»');
  assert.notEqual(en.categoryId, 'fees', '«and» з «Loans and fees»');
});

test('порожній і беззмістовний ввід', () => {
  assert.equal(p('').amount, null);
  const r = p('щось');
  assert.equal(r.amount, null);
  assert.equal(r.categoryId, null);
  assert.equal(r.type, null);
  assert.equal(r.note, 'щось');
});

test('англійською: ті самі можливості', () => {
  const r = p('coffee 85 mono #work yesterday');
  assert.equal(r.amount, 8500);
  assert.equal(r.categoryId, 'cafe');
  assert.equal(r.accountId, 'mono');
  assert.deepEqual(r.tags, ['work']);
  assert.equal(r.date, '2026-12-02');
  assert.equal(r.note, 'coffee');
  const inc = p('+45000 salary');
  assert.equal(inc.type, 'income');
  assert.equal(inc.categoryId, 'salary');
  assert.equal(p('taxi 5 dollars').accountId, 'usd');
  assert.equal(p('cash 50 lunch').accountId, 'cash');
  assert.equal(p('privat 300 food').accountId, 'pk', 'латиницею: «Приват кредитка»');
  assert.equal(p('booking 3000').categoryId, null, 'travel немає в списку тестових категорій');
  assert.equal(p('water 250').categoryId, 'util');
  assert.equal(p('groceries 300').categoryId, 'food', 'англійська назва стандартної категорії');
});

test('власні назви категорій не перекладаються', () => {
  const cats = [cat('mine', 'expense', 'Кавуся', 'cafe')];
  assert.equal(parseQuick('кавуся 50', { accounts, categories: cats, today }).categoryId, 'mine');
  assert.equal(parseQuick('coffee 50', { accounts, categories: cats, today }).categoryId, 'mine', 'ключові слова працюють за ключем');
});
