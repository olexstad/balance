// Запуск: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../store.js';

function makeState() {
  return S.migrate({
    version: 1,
    baseCurrency: 'UAH',
    accounts: [{ id: 'mono', name: 'Моно', type: 'card', currency: 'UAH', initial: 100000 }],
    categories: [
      { id: 'tech', kind: 'expense', icon: '📱', name: 'Техніка' },
      { id: 'other', kind: 'expense', icon: '📦', name: 'Інше' },
    ],
    txs: [],
    debts: [{ id: 'phone', person: 'Телефон', dir: 'owe', kind: 'loan', currency: 'UAH' }],
  });
}

test('міграція v2 додає категорію комісій перед «Інше» один раз', () => {
  const s = makeState();
  const fees = s.categories.filter((c) => c.role === 'fees');
  assert.equal(fees.length, 1);
  assert.equal(s.categories.at(-1).name, 'Інше');
  assert.equal(s.version, 3);
  assert.equal(fees[0].key, 'fees');
  assert.deepEqual(s.recurring, []);
  S.migrate(s);
  assert.equal(s.categories.filter((c) => c.role === 'fees').length, 1);
});

test('міграція v3: ключі стандартних категорій за назвою і видом', () => {
  const s = S.migrate({
    version: 2,
    accounts: [],
    txs: [],
    categories: [
      { id: 'a', kind: 'expense', name: 'Подарунки' },
      { id: 'b', kind: 'income', name: 'Подарунки' },
      { id: 'c', kind: 'expense', name: 'Кава' },
      { id: 'd', kind: 'income', name: 'Інше' },
    ],
  });
  assert.deepEqual(s.categories.map((c) => c.key), ['gifts', 'gifts-in', undefined, 'other-in']);
  assert.equal(S.catName(s.categories[0]), 'Подарунки');
  assert.equal(S.catName({ key: 'food', name: 'Їжа' }), 'Їжа', 'перейменовану не перекладаємо');
});

test('parseAmount: кома десяткова, а з крапкою — розділювач тисяч', () => {
  assert.equal(S.parseAmount('12,5'), 1250);
  assert.equal(S.parseAmount('1,234.50'), 123450);
  assert.equal(S.parseAmount('1 234,50'), 123450);
});

test('покупка частинами: витрата одразу, рахунок не змінюється, платежі зменшують кредит', () => {
  const s = makeState();
  const fee = S.feeCategoryId(s);
  s.txs.push(
    { id: 'p', type: 'expense', amount: 3000000, debtId: 'phone', accountId: '', categoryId: 'tech', date: '2026-12-03', tags: [] },
    { id: 'pay1', type: 'debt', debtId: 'phone', debtAction: 'decrease', amount: 300000, fee: 8700, categoryId: fee, accountId: 'mono', date: '2026-12-03', tags: [] },
    { id: 'pay2', type: 'debt', debtId: 'phone', debtAction: 'decrease', amount: 300000, fee: 8700, categoryId: fee, accountId: 'mono', date: '2027-01-03', tags: [] },
  );
  const info = S.debtInfo(s).phone;
  assert.deepEqual(info, { balance: 2400000, total: 3000000, repaid: 600000, fees: 17400, payments: 2 });
  assert.equal(S.balances(s).mono, 100000 - 2 * 308700, 'з рахунку списується тіло + комісія');

  const dec = S.monthStats('2026-12', s);
  assert.equal(dec.expense, 3000000 + 8700, 'ціна покупки + комісія, без тіла платежу');
  assert.equal(dec.byCat.get('tech'), 3000000);
  assert.equal(dec.byCat.get(fee), 8700);
  assert.equal(dec.loanPaid, 308700);
  assert.equal(dec.loanFees, 8700);
  assert.equal(S.monthStats('2027-01', s).expense, 8700);
});

test('addPeriod тримає день місяця', () => {
  assert.equal(S.addPeriod('2027-01-31', 'month', 31), '2027-02-28');
  assert.equal(S.addPeriod('2027-02-28', 'month', 31), '2027-03-31');
  assert.equal(S.addPeriod('2026-12-15', 'month'), '2027-01-15');
  assert.equal(S.addPeriod('2026-12-29', 'week'), '2027-01-05');
  assert.equal(S.addPeriod('2028-02-29', 'year', 29), '2029-02-28');
});

test('найближчі платежі: горизонт, прострочені, закриті кредити', () => {
  const s = makeState();
  s.txs.push({ id: 'p', type: 'expense', amount: 600000, debtId: 'phone', categoryId: 'tech', date: '2026-11-01', tags: [] });
  s.recurring.push(
    { id: 'net', type: 'expense', amount: 39900, accountId: 'mono', categoryId: 'other', freq: 'month', day: 10, next: '2026-12-10' },
    { id: 'rent', type: 'expense', amount: 1500000, accountId: 'mono', categoryId: 'other', freq: 'month', day: 1, next: '2026-12-01' },
    { id: 'far', type: 'expense', amount: 100, accountId: 'mono', freq: 'month', day: 25, next: '2026-12-25' },
    { id: 'loan', type: 'debt', debtId: 'phone', amount: 400000, fee: 0, accountId: 'mono', freq: 'month', day: 5, next: '2026-12-05' },
  );
  const ids = (now) => S.dueRecurring(s, 7, now).map((r) => r.id);
  assert.deepEqual(ids('2026-12-04'), ['rent', 'loan', 'net']);

  // Останній платіж — лише залишок, і після нього кредит зникає з нагадувань.
  s.txs.push(S.txFromRecurring(s.recurring[3], '2026-12-05', s));
  const last = S.txFromRecurring(s.recurring[3], '2027-01-05', s);
  assert.equal(last.amount, 200000);
  s.txs.push(last);
  assert.equal(S.debtInfo(s).phone.balance, 0);
  assert.deepEqual(ids('2026-12-04'), ['rent', 'net']);
});

test('операція за шаблоном', () => {
  const s = makeState();
  const t = S.txFromRecurring(
    { id: 'r', type: 'transfer', amount: 500000, accountId: 'mono', toAccountId: 'cash', note: 'на життя', tags: ['дім'] },
    '2026-12-04',
    s,
  );
  assert.equal(t.type, 'transfer');
  assert.equal(t.toAccountId, 'cash');
  assert.equal(t.recurringId, 'r');
  assert.deepEqual(t.tags, ['дім']);
  assert.equal(S.perMonth({ amount: 12000, freq: 'week' }), 52000);
  assert.equal(S.perMonth({ amount: 400000, fee: 8700, freq: 'month' }), 408700);
});

test('гроші в кредит: рахунок і борг ростуть, у доходи не потрапляє', () => {
  const s = makeState();
  s.txs.push(
    { id: 'in', type: 'debt', debtId: 'phone', debtAction: 'increase', amount: 2000000, accountId: 'mono', date: '2026-12-04', tags: [] },
    { id: 'pay', type: 'debt', debtId: 'phone', debtAction: 'decrease', amount: 166700, fee: 43300, categoryId: S.feeCategoryId(s), accountId: 'mono', date: '2026-12-20', tags: [] },
  );
  assert.equal(S.balances(s).mono, 100000 + 2000000 - 210000);
  assert.equal(S.debtInfo(s).phone.balance, 2000000 - 166700);
  const st = S.monthStats('2026-12', s);
  assert.equal(st.income, 0);
  assert.equal(st.expense, 43300, 'у витратах лише відсотки');
});

test('ліміти: витрачено, залишок, темп, перевищення', () => {
  const s = makeState();
  const food = { id: 'food', kind: 'expense', icon: '🛒', name: 'Продукти', limit: 1000000 };
  const cafe = { id: 'cafe', kind: 'expense', icon: '🍽️', name: 'Кафе', limit: 300000 };
  s.categories.push(food, cafe, { id: 'gym', kind: 'expense', name: 'Спорт' });
  const exp = (id, categoryId, amount, date) => ({ id, type: 'expense', amount, categoryId, accountId: 'mono', date, tags: [] });
  s.txs.push(exp('a', 'food', 200000, '2026-12-02'), exp('b', 'cafe', 350000, '2026-12-03'), exp('c', 'food', 900000, '2026-11-10'));

  const l = S.limitsFor('2026-12', s, '2026-12-11');
  assert.deepEqual(l.map((x) => x.cat.id), ['cafe', 'food'], 'спершу найбільш використані, без категорій без ліміту');
  const [c, f] = l;
  assert.equal(c.status, 'over');
  assert.equal(c.left, -50000);
  assert.equal(f.status, 'ok');
  assert.equal(f.left, 800000);
  assert.equal(f.perDay, Math.floor(800000 / 21), 'на день до кінця місяця, включно з сьогодні');

  // Темп: 20% бюджету в перший день — забагато; на 2-й день ще в межах запасу (15%)
  assert.equal(S.limitsFor('2026-12', s, '2026-12-01').find((x) => x.cat.id === 'food').status, 'warn');
  assert.equal(S.limitsFor('2026-12', s, '2026-12-02').find((x) => x.cat.id === 'food').status, 'ok');
  // минулий місяць: 90% — попередження, без «на день»
  const nov = S.limitsFor('2026-11', s, '2026-12-11').find((x) => x.cat.id === 'food');
  assert.equal(nov.status, 'warn');
  assert.equal(nov.perDay, 0);

  assert.equal(S.avgSpend(3, s, '2026-12-11').get('food'), 300000);
});

test('знімки: лишаються 7 щоденних і 5 подієвих, найновіші', () => {
  const list = [
    ...Array.from({ length: 9 }, (_, i) => ({ id: `d${i}`, reason: 'daily' })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, reason: i % 2 ? 'import' : 'restore' })),
  ];
  const { keep, drop } = S.pruneSnapshots(list);
  assert.deepEqual(keep.map((x) => x.id), ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'e0', 'e1', 'e2', 'e3', 'e4']);
  assert.deepEqual(drop.map((x) => x.id), ['d7', 'd8', 'e5']);
});
