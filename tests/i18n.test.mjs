// Запуск: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan } from './i18n-keys.mjs';
import EN from '../i18n-en.js';
import { tr } from '../i18n.js';

// Рядки з кирилицею, які не показуються користувачу.
const NOT_UI = new Set(['Курси НБУ']);
const FILES = ['app.js', 'store.js', 'mono.js'];

test('кожен український рядок інтерфейсу має англійський переклад', () => {
  for (const file of FILES) {
    const { keys, leftovers } = scan(file);
    assert.deepEqual(leftovers, [], `${file}: текст у шаблоні без T()`);
    const missing = [...keys].filter((k) => !NOT_UI.has(k) && !(k in EN));
    assert.deepEqual(missing, [], `${file}: немає перекладу`);
  }
});

test('переклади узгоджені з ключами: параметри й форми множини', () => {
  const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [uk, en] of Object.entries(EN)) {
    assert.ok(en && en !== uk, `порожній переклад: ${uk}`);
    if (uk.includes('|')) {
      assert.equal(uk.split('|').length, 3, `українська множина — 3 форми: ${uk}`);
      assert.equal(en.split('|').length, 2, `англійська множина — 2 форми: ${uk}`);
      for (const f of en.split('|')) assert.deepEqual(params(f), params(uk.split('|')[0]), uk);
    } else assert.deepEqual(params(en), params(uk), `параметри: ${uk}`);
  }
});

test('словник не тримає застарілих ключів', () => {
  const used = new Set(FILES.flatMap((f) => [...scan(f).keys]));
  assert.deepEqual(Object.keys(EN).filter((k) => !used.has(k)), []);
});

test('tr: підстановка параметрів і запасний варіант', () => {
  assert.equal(tr('en', 'лишилось {sum}', { sum: '5 ₴' }), '5 ₴ left');
  assert.equal(tr('en', 'Невідомий рядок'), 'Невідомий рядок');
  assert.equal(tr('uk', 'лишилось {sum}', { sum: '5 ₴' }), 'лишилось 5 ₴');
});
