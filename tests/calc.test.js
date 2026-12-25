import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePrice, parsePercent, calculate, formatMoney } from '../calc.js';

const people = (...ids) => ids.map((id) => ({ id }));
const item = (price, who, qty = 1) => ({ price: price * 100, qty, who });
const sum = (r) => Object.values(r.perPerson).reduce((a, b) => a + b, 0);

test('пример из дизайна: на двоих, на всех, количество, обслуживание', () => {
  const r = calculate({
    people: people('a', 'b', 'v'),
    items: [item(3000, ['a', 'b']), item(500, ['a', 'b', 'v'], 3)],
    service: 1000,
  });
  assert.deepEqual(r, { perPerson: { a: 220000, b: 220000, v: 55000 }, total: 495000, unassigned: 0 });
});

test('личная позиция достаётся одному, остальные платят 0', () => {
  const r = calculate({ people: people('a', 'b'), items: [item(4500, ['a'])], service: 0 });
  assert.deepEqual(r.perPerson, { a: 450000, b: 0 });
});

test('1000 на троих делится целыми и сходится', () => {
  const r = calculate({ people: people('a', 'b', 'v'), items: [item(1000, ['a', 'b', 'v'])], service: 0 });
  assert.deepEqual(r.perPerson, { a: 33400, b: 33300, v: 33300 });
  assert.equal(r.total, 100000);
});

test('дробные цены округляются до сотых и сходятся', () => {
  const r = calculate({
    people: people('a', 'b', 'v'),
    items: [{ price: 1001, qty: 1, who: ['a', 'b', 'v'] }],
    service: 0,
  });
  assert.deepEqual(r.perPerson, { a: 334, b: 334, v: 333 });
});

test('сумма людей равна итогу при любых долях и процентах', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  for (let n = 1; n <= 7; n++) {
    for (const service of [0, 750, 1000, 1234]) {
      for (const price of [100, 9900, 99999, 123456]) {
        const r = calculate({
          people: people(...ids),
          items: [
            { price, qty: 3, who: ids.slice(0, n) },
            { price: 77700, qty: 1, who: ids.slice(n - 1) },
          ],
          service,
        });
        assert.equal(sum(r), r.total);
        const unit = price % 100 ? 1 : 100;
        const exact = ((price * 3 + 77700) * (10000 + service)) / 10000;
        assert.ok(Math.abs(r.total - exact) <= unit / 2 + 1e-6);
      }
    }
  }
});

test('позиция без людей не входит в итог и считается нераспределённой', () => {
  const r = calculate({ people: people('a'), items: [item(100, ['a']), item(250, [], 2)], service: 0 });
  assert.equal(r.total, 10000);
  assert.equal(r.unassigned, 50000);
});

test('пустой чек', () => {
  assert.deepEqual(calculate({ people: [], items: [], service: 0 }), { perPerson: {}, total: 0, unassigned: 0 });
});

test('разбор цены', () => {
  assert.equal(parsePrice('1500'), 150000);
  assert.equal(parsePrice('1 500,50'), 150050);
  assert.equal(parsePrice('0.29'), 29);
  assert.equal(parsePrice('12,5'), 1250);
  for (const bad of ['', '0', '0,00', '-5', '12abc', '1.234', '1,2,3', '12345678901']) {
    assert.equal(parsePrice(bad), null, bad);
  }
});

test('разбор процента', () => {
  assert.equal(parsePercent(''), 0);
  assert.equal(parsePercent('0'), 0);
  assert.equal(parsePercent('12,5'), 1250);
  assert.equal(parsePercent('100'), 10000);
  for (const bad of ['101', '-1', 'x']) assert.equal(parsePercent(bad), null, bad);
});

test('формат суммы', () => {
  assert.equal(formatMoney(0), '0');
  assert.equal(formatMoney(33300), '333');
  assert.equal(formatMoney(33305), '333,05');
  assert.equal(formatMoney(123456700), '1\u00a0234\u00a0567');
});

test('разное количество штук: у кого две порции, тот платит вдвое больше', () => {
  const r = calculate({ people: people('a', 'b', 'v'), items: [item(220, ['a', 'b', 'a'], 3)], service: 0 });
  assert.deepEqual(r.perPerson, { a: 44000, b: 22000, v: 0 });
  assert.equal(r.total, 66000);
});
