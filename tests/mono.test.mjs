// Запуск: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../store.js';
import * as M from '../mono.js';
import { buildIndex } from '../quick.js';

const sec = (iso, hh = 12, mm = 0) => Math.floor(new Date(`${iso}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`).getTime() / 1000);
let n = 0;
const item = (o) => ({ id: `m${++n}`, time: sec('2026-12-03'), description: '', mcc: 0, originalMcc: 0, hold: false, amount: 0, operationAmount: o.amount, currencyCode: 980, balance: 0, ...o });

function makeState() {
  const s = S.migrate({
    version: 2,
    accounts: [
      { id: 'mono', name: 'Моно', type: 'card', currency: 'UAH', initial: 0 },
      { id: 'usd', name: 'Моно $', type: 'card', currency: 'USD', initial: 0 },
      { id: 'jar', name: 'Банка', type: 'savings', currency: 'UAH', initial: 0 },
      { id: 'cash', name: 'Готівка', type: 'cash', currency: 'UAH', initial: 0 },
    ],
    categories: [
      ['food', 'expense', 'Продукти'], ['cafe', 'expense', 'Кафе'], ['car', 'expense', 'Авто'], ['other', 'expense', 'Інше'],
      ['salary', 'income', 'Зарплата'], ['cashback', 'income', 'Кешбек і відсотки'], ['other-in', 'income', 'Інше'],
    ].map(([key, kind, name]) => ({ id: key, key, kind, name })),
    txs: [],
    debts: [],
  });
  s.mono = { links: { black: 'mono', dollars: 'usd', jarId: 'jar' }, last: {}, ignored: {} };
  return s;
}
const plan = (s, fetched) => M.planImport(fetched, { state: s, links: s.mono.links, index: buildIndex(s.txs) });

test('витрати й доходи: категорія з MCC, кешбек, коментар', () => {
  const s = makeState();
  const rows = plan(s, [
    { account: 'black', item: item({ description: 'Сільпо', mcc: 5411, amount: -45000, time: sec('2026-12-03', 18) }) },
    { account: 'black', item: item({ description: 'WOG', mcc: 5541, amount: -120000, comment: 'бак', time: sec('2026-12-02') }) },
    { account: 'black', item: item({ description: 'Виведення кешбеку', mcc: 4829, amount: 2500, time: sec('2026-12-01') }) },
    { account: 'black', item: item({ description: 'Невідомо що', mcc: 1234, amount: -100, time: sec('2026-11-30') }) },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.type, r.amount, r.categoryId, r.date, r.note]),
    [
      ['expense', 45000, 'food', '2026-12-03', 'Сільпо'],
      ['expense', 120000, 'car', '2026-12-02', 'WOG · бак'],
      ['income', 2500, 'cashback', '2026-12-01', 'Виведення кешбеку'],
      ['expense', 100, 'other', '2026-11-30', 'Невідомо що'],
    ],
  );
  assert.ok(rows.every((r) => r.selected && r.accountId === 'mono'));
});

test('твоя історія важить більше за MCC', () => {
  const s = makeState();
  s.txs.push({ id: 'x', type: 'expense', amount: 100, accountId: 'mono', categoryId: 'cafe', date: '2026-11-01', note: 'Сільпо кулінарія', tags: [] });
  s.txs.push({ id: 'y', type: 'expense', amount: 100, accountId: 'mono', categoryId: 'cafe', date: '2026-11-02', note: 'Сільпо', tags: [] });
  const [r] = plan(s, [{ account: 'black', item: item({ description: 'Сільпо', mcc: 5411, amount: -45000 }) }]);
  assert.equal(r.categoryId, 'cafe');
});

test('переказ на банку і валютний обмін між своїми — один переказ', () => {
  const s = makeState();
  const t = sec('2026-12-03', 10);
  const rows = plan(s, [
    { account: 'black', item: item({ description: 'На банку «Відпустка»', mcc: 4829, amount: -100000, time: t }) },
    { account: 'jarId', item: item({ description: 'З чорної картки', mcc: 4829, amount: 100000, time: t }) },
    { account: 'black', item: item({ description: 'Купівля USD', mcc: 4829, amount: -425000, operationAmount: -10000, currencyCode: 840, time: t + 600 }) },
    { account: 'dollars', item: item({ description: 'З гривневого рахунку', mcc: 4829, amount: 10000, operationAmount: -425000, currencyCode: 980, time: t + 601 }) },
  ]);
  assert.equal(rows.length, 2);
  const [fx, jar] = rows;
  assert.deepEqual([fx.type, fx.accountId, fx.toAccountId, fx.amount, fx.toAmount], ['transfer', 'mono', 'usd', 425000, 10000]);
  assert.deepEqual([jar.type, jar.accountId, jar.toAccountId, jar.amount, jar.toAmount], ['transfer', 'mono', 'jar', 100000, undefined]);
});

test('зняття готівки — переказ на готівку', () => {
  const s = makeState();
  const [r] = plan(s, [{ account: 'black', item: item({ description: 'Банкомат', mcc: 6011, amount: -200000 }) }]);
  assert.deepEqual([r.type, r.toAccountId, r.amount], ['transfer', 'cash', 200000]);
});

test('дублікати: записане вручну не позначене, повторний імпорт нічого не додає', () => {
  const s = makeState();
  s.txs.push({ id: 'manual', type: 'expense', amount: 8500, accountId: 'mono', categoryId: 'cafe', date: '2026-12-02', note: 'кава', tags: [] });
  const fetched = [
    { account: 'black', item: item({ description: 'Aroma Kava', mcc: 5814, amount: -8500, time: sec('2026-12-03', 0, 30) }) },
    { account: 'black', item: item({ description: 'Aroma Kava', mcc: 5814, amount: -8500, time: sec('2026-12-03', 9) }) },
    { account: 'black', item: item({ description: 'Сільпо', mcc: 5411, amount: -30000 }) },
    { account: 'unlinked', item: item({ description: 'Чужа картка', amount: -1 }) },
  ];
  const rows = plan(s, fetched);
  assert.equal(rows.length, 3, 'непов’язаний рахунок пропущено');
  assert.equal(rows.filter((r) => r.dup).length, 1, 'одна ручна операція — лише один дублікат');
  assert.equal(rows.find((r) => r.dup).dup.id, 'manual');
  assert.equal(rows.filter((r) => r.selected).length, 2);

  rows.find((r) => r.note === 'Сільпо').selected = false; // зняв позначку — більше не пропонувати
  M.applyImport(s, rows, { uid: S.uid, fetchedTo: sec('2026-12-04'), accountsFetched: ['black'], balancesNow: {} });
  assert.equal(s.txs.length, 2);
  assert.deepEqual(s.txs.find((x) => x.id === 'manual').ext.length, 1, 'ручна операція прив’язана до виписки');
  assert.equal(s.mono.last.black, sec('2026-12-04'));
  assert.deepEqual(plan(s, fetched), []);
});

test('новий рахунок отримує початковий залишок, щоб баланс збігся з банком', () => {
  const s = makeState();
  s.accounts.push({ id: 'new', name: 'Моно Біла', type: 'card', currency: 'UAH', initial: 0, monoFresh: true });
  s.mono.links.white = 'new';
  const fetched = [
    { account: 'white', item: item({ description: 'Сільпо', mcc: 5411, amount: -30000, balance: 970000, time: sec('2026-12-02') }) },
    { account: 'white', item: item({ description: 'Кафе', mcc: 5812, amount: -20000, balance: 950000, time: sec('2026-12-03') }) },
  ];
  const now = M.bankBalances(fetched, [{ id: 'white', balance: 1, creditLimit: 0 }]);
  assert.equal(now.white, 950000);
  M.applyImport(s, plan(s, fetched), { uid: S.uid, fetchedTo: sec('2026-12-04'), accountsFetched: ['white'], balancesNow: now });
  const a = s.accounts.find((x) => x.id === 'new');
  assert.equal(a.monoFresh, undefined);
  assert.equal(S.balances(s).new, 950000);
});

test('рахунки й банки клієнта, баланс без кредитного ліміту', () => {
  const list = M.monoAccounts({
    accounts: [
      { id: 'a', type: 'black', currencyCode: 980, balance: 1500000, creditLimit: 1000000, maskedPan: ['537541******1234'] },
      { id: 'b', type: 'white', currencyCode: 840, balance: 5000, creditLimit: 0, maskedPan: [] , iban: 'UA00000000000000000000005678' },
      { id: 'c', type: 'black', currencyCode: 999, balance: 1, creditLimit: 0 },
    ],
    jars: [{ id: 'j', title: 'Відпустка', currencyCode: 980, balance: 300000 }],
  });
  assert.deepEqual(list.map((x) => [x.id, x.kind, x.currency, x.balance]), [['a', 'card', 'UAH', 500000], ['b', 'card', 'USD', 5000], ['j', 'jar', 'UAH', 300000]]);
  assert.equal(list[0].name, 'Моно Чорна ₴ ·1234');
});

test('виписка: відрізки по 31 добі, пауза між запитами, догрузка після 500, повтор після 429', async () => {
  assert.deepEqual(M.ranges(0, M.MAX_RANGE * 2 + 10).length, 3);
  let clock = 0;
  const calls = [];
  const waits = [];
  let first429 = true;
  const fetchFn = async (url) => {
    const [, , , , , id, from, to] = url.split('/');
    calls.push([id, +from, +to, clock]);
    if (id === 'b' && first429) {
      first429 = false;
      return { ok: false, status: 429, json: async () => ({ errorDescription: 'Too many requests' }) };
    }
    const count = id === 'a' && calls.filter((c) => c[0] === 'a').length === 1 ? 500 : 1;
    const items = Array.from({ length: count }, (_, i) => ({ id: `${id}${to}-${i}`, time: +to - 1 - i }));
    return { ok: true, json: async () => items };
  };
  const out = await M.fetchStatements('tok', [{ id: 'a', from: 1000, to: 2000 }, { id: 'b', from: 1000, to: 2000 }], {
    fetchFn,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
  });
  assert.deepEqual(calls.map((c) => c[0]), ['a', 'a', 'b', 'b']);
  assert.equal(calls[1][2], 1500, 'догрузка — до найстарішої з першої порції');
  assert.ok(calls.slice(1).every((c, i) => c[3] - calls[i][3] >= M.WAIT_MS), 'не частіше разу на хвилину: ' + JSON.stringify(calls));
  assert.equal(out.length, 502);
});

test('регулярні платежі: збіг з випискою зараховує платіж, кредит — погашення з комісією', () => {
  const s = makeState();
  s.debts.push({ id: 'phone', person: 'Телефон', dir: 'owe', kind: 'loan', currency: 'UAH' });
  s.txs.push({ id: 'buy', type: 'expense', debtId: 'phone', amount: 3000000, accountId: '', categoryId: 'other', date: '2026-10-05', tags: [] });
  s.recurring.push(
    { id: 'loan', type: 'debt', debtId: 'phone', amount: 300000, fee: 8700, accountId: 'mono', freq: 'month', day: 5, next: '2026-12-05' },
    { id: 'net', type: 'expense', amount: 39900, accountId: 'mono', categoryId: 'cafe', freq: 'month', day: 1, next: '2026-12-01' },
  );
  const rows = plan(s, [
    { account: 'black', item: item({ description: 'Погашення розстрочки', mcc: 4829, amount: -308700, time: sec('2026-12-04') }) },
    { account: 'black', item: item({ description: 'Netflix', mcc: 4899, amount: -39900, time: sec('2026-12-02') }) },
  ]);
  const [loan, net] = rows;
  assert.deepEqual([loan.type, loan.debtId, loan.amount, loan.fee, loan.categoryId], ['debt', 'phone', 300000, 8700, S.feeCategoryId(s)]);
  assert.deepEqual([net.type, net.recurringId, net.categoryId], ['expense', 'net', 'cafe'], 'категорія з регулярного платежу');

  M.applyImport(s, rows, { uid: S.uid, fetchedTo: sec('2026-12-05'), accountsFetched: ['black'], balancesNow: {} });
  assert.equal(S.debtInfo(s).phone.balance, 2700000);
  assert.equal(S.monthStats('2026-12', s).expense, 8700 + 39900, 'тіло платежу не витрата');
  assert.deepEqual(s.recurring.map((r) => r.next), ['2027-01-05', '2027-01-01']);
});
