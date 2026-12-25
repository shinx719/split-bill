// Разбор текста чека в позиции. Цены — целые сотые, как в calc.js.

const TOTAL = /Всего|Итого|безналич|наличны|к оплате/i;
const HEADER = /именование|Кол\S*\s+Цен|Цена\s+Сум/i;
const SERVICE_LINE = /Дата|Счет|Счёт|Официант|Кассир|ККМ|ИНН|НДС|НсП|смена|чек\s|стол:|тел[.:]/i;
const MAX_QTY = 99;

export function parseReceipt(text) {
  const lines = text.split('\n').map((line) => line.trimEnd()).filter((line) => line.trim());
  const total = findTotal(lines);

  const header = lines.findIndex((line) => HEADER.test(line));
  let end = lines.findIndex((line, index) => index > header && TOTAL.test(line));
  if (end < 0) end = lines.length;

  const rows = lines
    .slice(header + 1, end)
    .filter((line) => header >= 0 || !SERVICE_LINE.test(line))
    .map(parseLine)
    .filter(Boolean);
  return summarize(rows, total);
}

function summarize(rows, total) {
  const items = rows.filter((row) => row.price !== 0);
  const sum = items.reduce((acc, item) => acc + item.qty * item.price, 0);
  // Совпадение с итогом подтверждает и строки, где не прочиталась сумма.
  const verified = items.length > 0 && items.every((item) => item.price !== null) && sum === total;
  return {
    items: verified ? items.map((item) => ({ ...item, ok: true })) : items,
    total,
    free: rows.length - items.length,
    verified,
    rows,
  };
}

// Собирает лучший результат из нескольких прочтений одного чека. Верные строки
// разных прочтений объединяются, только если вместе дают ровно итог чека.
export function mergeReadings(readings) {
  const totals = readings.map((reading) => reading.total).filter((value) => value !== null);
  const total = mostCommon(totals);
  const sets = [
    ...readings.map((reading) => [reading]),
    ...readings.flatMap((a, i) => readings.slice(i + 1).map((b) => [a, b])),
    readings,
  ];
  for (const set of sets) {
    for (const trusted of [(row) => row.ok, () => true]) {
      const union = summarize(set.map((reading) => reading.rows.filter(trusted)).reduce(unite), total);
      if (union.verified) return union;
    }
  }

  const score = ({ rows }) => rows.reduce((acc, row) => acc + (row.ok ? 10 : 2), 0);
  const best = readings.reduce((a, b) => (score(b) > score(a) ? b : a));
  const known = (row) => best.rows.some((other) => other.ok && other.qty === row.qty && other.price === row.price);
  const rows = best.rows.map((row, i) => row.ok ? row : readings
    .filter((other) => other.rows.length === best.rows.length)
    .map((other) => other.rows[i])
    .find((other) => other.ok && !known(other)) ?? row);
  return summarize(rows, total);
}

// Одинаковые строки (количество и цена) считаются одной, если только
// в каком-то прочтении их не было несколько.
function unite(a, b) {
  const result = [...a];
  const same = (row) => (other) => other.qty === row.qty && other.price === row.price;
  let position = 0;
  b.forEach((row, i) => {
    const needed = b.slice(0, i + 1).filter(same(row)).length;
    if (result.filter(same(row)).length < needed) result.splice(position, 0, row);
    const found = result.findIndex((other, j) => j >= position && same(row)(other));
    if (found >= 0) position = found + 1;
  });
  return result;
}

function mostCommon(values) {
  const votes = new Map();
  for (const value of values) votes.set(value, (votes.get(value) ?? 0) + 1);
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// Итог напечатан на чеке несколько раз, берём самое частое значение.
function findTotal(lines) {
  return mostCommon(lines.flatMap((line) => {
    const match = TOTAL.test(line) && /(\d[\d ]*)(?:[.,](\d{2}))?\D*$/.exec(line);
    return match ? [Number(match[1].replace(/ /g, '')) * 100 + Number(match[2] ?? 0)] : [];
  }));
}

function parseLine(line) {
  // Колонки обычно отделены широким пробелом, во вставленном тексте — одним.
  const gap = [...line.matchAll(/\s{3,}/g)].find((match) => {
    const rest = line.slice(match.index);
    return /[А-Яа-яЁё]{3}/.test(line.slice(0, match.index)) && /\d/.test(rest) && !/[А-Яа-яЁё]{4}/.test(rest);
  });
  let name;
  let numbers;
  if (gap) {
    name = line.slice(0, gap.index);
    numbers = line.slice(gap.index);
  } else {
    const match = /^(.*[А-Яа-яЁё]{2,}\S*(?:\s+\d+[.,]\d(?=\s+\d+\s+\d))?)\s+([\d|].*)$/.exec(line);
    if (!match) return null;
    [, name, numbers] = match;
  }
  name = cleanName(name);
  if (!/[А-Яа-яЁё]{3}/.test(name)) return null;
  const values = /\d[.,]\d{2}(?!\d)/.test(numbers) ? solveDecimal(numbers) : solveWhole(numbers);
  return values && { name, ...values };
}

function cleanName(raw) {
  return raw
    .replace(/^.*[@№|_®»]\s+(?=[А-Яа-яЁё]{3})/, '')
    .split(/\s{3,}/)
    .find((part) => /[А-Яа-яЁё]{3}/.test(part))
    ?.replace(/_+/g, ' ')
    .replace(/\\/g, '1')
    .replace(/‚/g, ',')
    .replace(/\s©\s/g, ' с ')
    .replace(/(\d)\s*,\s*(\d)/g, '$1,$2')
    .replace(/^[^А-Яа-яЁёA-Za-z\d]+/, '')
    .replace(/^\d+\s+(?=[А-Яа-яЁё])/, '')
    .replace(/^(?:[А-Яа-яЁё]|[А-Яа-яЁё]{1,3} —)\s+(?=[А-ЯЁ])/, '')
    .replace(/[^А-Яа-яЁёA-Za-z\d).]+$/, '')
    .slice(0, 40)
    .trim() ?? '';
}

// Ищет такое деление цифр на количество и цену, чтобы их произведение дало сумму
// строки. Допускает одну лишнюю цифру: пятна часто читаются как цифры.
function solveWhole(text) {
  const parts = text.replace(/[|lIі!]/g, '1').replace(/(?<=\d)[OОо]|[OОо](?=\d)/g, '0').match(/\d+/g);
  if (!parts) return null;
  // «1 170 17»: у суммы не прочитан хвост. Подгонять под неё цену нельзя.
  if (parts.length === 3 && Number(parts[2]) > 0) {
    const [qty, price] = parts.map(Number);
    const product = String(qty * price);
    if (qty <= MAX_QTY && product !== parts[2] && product.startsWith(parts[2])) return guess(qty, price * 100);
  }
  for (let end = parts.length; end >= 2; end--) {
    const sum = Number(parts[end - 1]);
    const digits = parts.slice(0, end - 1).join('');
    if (digits.length > 8) continue;
    for (const extra of [0, 1]) {
      for (let before = 0; before <= extra; before++) {
        for (let between = 0; between <= extra - before; between++) {
          for (const qtyLength of [1, 2]) {
            const after = extra - before - between;
            const qty = Number(digits.slice(before, before + qtyLength));
            const price = digits.slice(before + qtyLength + between, digits.length - after);
            if (!qty || !price || qty * Number(price) !== sum) continue;
            return { qty, price: Number(price) * 100, ok: true };
          }
        }
      }
    }
  }
  const [price, sum] = parts.slice(-2).map(Number);
  // Количество не прочитано, но цена равна сумме, значит оно равно 1.
  if (price === sum) return { qty: 1, price: price * 100, ok: true };
  const [a, b, c] = parts.slice(-3).map(Number);
  if (c !== undefined) return guess(a, b * 100);
  if (b !== undefined) return a < 50 ? guess(a, b * 100) : guess(1, a * 100);
  return guess(1, null);
}

function solveDecimal(text) {
  const values = (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((value) => Number(value.replace(',', '.')));
  if (values.length < 2) return values.length ? guess(1, Math.round(values[0] * 100)) : null;
  const sum = Math.round(values.at(-1) * 100);
  const price = Math.round(values.at(-2) * 100);
  const qty = values.length > 2 ? values.at(-3) : 1;
  const ok = Math.abs(qty * price - sum) <= 1;
  // Весовой товар делим как одну позицию стоимостью в сумму строки.
  if (ok && !Number.isInteger(qty)) return { qty: 1, price: sum, ok };
  return ok && qty >= 1 && qty <= MAX_QTY ? { qty, price, ok } : guess(qty, price);
}

function guess(qty, price) {
  return { qty: Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY ? qty : 1, price, ok: false };
}
