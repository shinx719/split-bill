import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReceipt, mergeReadings } from '../receipt.js';

const short = (result) => result.items.map(({ name, qty, price, ok }) => [name, qty, price, ok]);

// Строки ниже — то, что Tesseract реально прочитал на чеках, вместе с мусором.
test('чек с колонками, единица прочитана как черта', () => {
  const r = parseReceipt(`Чек продажа #24479
Счет      ;46
Дата      125.12.2026 12:25 - 25.12.2026 12:40
Наименование                    Кол Цена Сумма
Чай черный                        |    60    60
Кола 1,5                          2 150 300
Самсы большой                     8 220 1760
Кебаб говядина                    1 320 320
-  ‚                ‚              Всего: 2440
ро” >   _ Полный расчет безналичными ; 2440
|          Итого: 2440`);
  assert.deepEqual(short(r), [
    ['Чай черный', 1, 6000, true],
    ['Кола 1,5', 2, 15000, true],
    ['Самсы большой', 8, 22000, true],
    ['Кебаб говядина', 1, 32000, true],
  ]);
  assert.equal(r.total, 244000);
  assert.equal(r.verified, true);
});

test('склеенные и лишние цифры восстанавливаются по сумме строки', () => {
  const r = parseReceipt(`Наименование              Кол Цена Сумма —
3 Хлеб                           2040 80 #8
® Кола 1,5             10150 150
Сметана        ‚        |         1 60 60
у    Жаровня С говядиной            56° 450 2250 №,
Чечевичный                        2 0240 480
Всего: 3020`);
  assert.deepEqual(short(r), [
    ['Хлеб', 2, 4000, true],
    ['Кола 1,5', 1, 15000, true],
    ['Сметана', 1, 6000, true],
    ['Жаровня С говядиной', 5, 45000, true],
    ['Чечевичный', 2, 24000, true],
  ]);
  assert.equal(r.verified, true);
});

test('название чистится от мусора по краям и внутри', () => {
  const r = parseReceipt(`Наименование                   Кол Цена Сумма
щен @ Хлеб                            |    40    40
‚Кола \\ ‚5     ‚               1150 150
Боорсоки 0, 5кг                   2 250 500            у:
}       Жаровня © говядиной             5 450 2250           *
Лимонад Клубника & Грейпфрут 1л     1 440 440
Айран               й           1 140 140
Итого: 3520`);
  assert.deepEqual(r.items.map((item) => item.name), [
    'Хлеб', 'Кола 1,5', 'Боорсоки 0,5кг', 'Жаровня с говядиной', 'Лимонад Клубника & Грейпфрут 1л', 'Айран',
  ]);
  assert.equal(r.verified, true);
});

test('бесплатные позиции пропускаются и считаются', () => {
  const r = parseReceipt(`Наименование         Кол Цена Сумма
Айран                 1 140 140
Суп чичевичный Ланч   4 0 0
Суп Эзо-Гелин Ланч    2    0    0
Всего:140`);
  assert.equal(r.items.length, 1);
  assert.equal(r.free, 2);
  assert.equal(r.verified, true);
});

test('несходящаяся строка помечается, чек не считается проверенным', () => {
  const r = parseReceipt(`Наименование         Кол Цена Сумма
Кебаб говядина         1 320 320
Лаваш дурум            2 150 500
Всего: 1820`);
  assert.deepEqual(r.items.map((item) => item.ok), [true, false]);
  assert.equal(r.verified, false);
});

test('все строки верны, но одна потеряна: итог не сходится', () => {
  const r = parseReceipt(`Наименование         Кол Цена Сумма
Кебаб говядина         1 320 320
Всего: 380`);
  assert.equal(r.verified, false);
});

test('итог выбирается по большинству, если одна из строк прочитана неверно', () => {
  const r = parseReceipt(`Наименование         Кол Цена Сумма
Хлеб         43 40 1720
Всего: 1120
Полный расчет безналичными: 1720
Итого:1720`);
  assert.equal(r.total, 172000);
  assert.equal(r.verified, true);
});

test('цены с копейками', () => {
  const r = parseReceipt(`Наименование         Кол Цена Сумма
Кофе латте         2 149,50 299,00
Сыр весовой        0,350 1000.00 350.00
Итого: 649,00`);
  assert.deepEqual(short(r), [
    ['Кофе латте', 2, 14950, true],
    ['Сыр весовой', 1, 35000, true],
  ]);
  assert.equal(r.verified, true);
});

test('вставленный текст с одиночными пробелами и без шапки', () => {
  const r = parseReceipt(`Официант :2 зал
Дата :25.12.2026 12:25
Чай черный 1 60 60
Кола 1,5 2 150 300
Итого: 360`);
  assert.deepEqual(short(r), [['Чай черный', 1, 6000, true], ['Кола 1,5', 2, 15000, true]]);
  assert.equal(r.verified, true);
});

test('текст без позиций', () => {
  for (const text of ['', 'просто какой-то текст', '|\n!  ъ']) {
    assert.deepEqual(parseReceipt(text), { items: [], total: null, free: 0, verified: false, rows: [] });
  }
});

const reading = (rows, total) => parseReceipt(`Наименование   Кол Цена Сумма\n${rows.join('\n')}\nВсего: ${total}`);

test('верные строки собираются из двух прочтений', () => {
  const a = reading(['Хлеб    1 40 40', 'Самсы средний    4 20 800'], 840);
  const b = reading(['Хлеб    1 70 40', 'Самсы средний    4 200 800'], 840);
  assert.equal(a.verified || b.verified, false);
  assert.equal(mergeReadings([a, b]).verified, true);
});

test('прочтение, где сомнительная строка пропала, не вытесняет полное', () => {
  const full = reading(['Хлеб    1 40 40', 'Самсы средний    4 200 8'], 840);
  const partial = reading(['Хлеб    1 40 40'], 840);
  assert.equal(mergeReadings([full, partial]).items.length, 2);
});

test('строки, потерянные в разных прочтениях, объединяются по порядку', () => {
  const a = reading(['Хлеб    1 40 40', 'Кола    2 120 240'], 730);
  const b = reading(['Хлеб    1 40 40', 'Самсы    3 150 450', 'мусор    7 7 1'], 730);
  const merged = mergeReadings([a, b]);
  assert.equal(merged.verified, true);
  assert.deepEqual(merged.items.map((item) => item.name), ['Хлеб', 'Самсы', 'Кола']);
});

test('две одинаковые по цене позиции не схлопываются в одну', () => {
  const rows = ['Лимонад клубника    1 440 440', 'Лимонад манго    1 440 440'];
  const merged = mergeReadings([reading(rows, 880), reading(rows, 880)]);
  assert.equal(merged.items.length, 2);
  assert.equal(merged.verified, true);
});

test('обрезанная сумма строки не искажает цену, а итог подтверждает строку', () => {
  const rows = ['Чай черный    1 60 60', 'Самсы маленький    1 170 17'];
  const wrong = reading(rows, 999);
  assert.deepEqual(short(wrong)[1], ['Самсы маленький', 1, 17000, false]);
  assert.equal(reading(rows, 230).verified, true);
});

test('непрочитанное количество равно 1, если цена равна сумме', () => {
  const r = reading(['| Чай черный    Кол  Ч 60  › 60', 'Самсы средний    4 200 800'], 860);
  assert.deepEqual(short(r)[0], ['Чай черный', 1, 6000, true]);
  assert.equal(r.verified, true);
});

test('обрывки букв перед названием убираются', () => {
  const r = reading(['в Самсы маленький    1150 150  В', 'ча — Фрикадельки по-шведски    1 380 380'], 530);
  assert.deepEqual(r.items.map((item) => item.name), ['Самсы маленький', 'Фрикадельки по-шведски']);
});
