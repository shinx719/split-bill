// Деньги хранятся целыми сотыми, чтобы не копить ошибки дробных чисел.

function parseHundredths(text) {
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text.replace(/\s/g, ''));
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export function parsePrice(text) {
  return parseHundredths(text) || null;
}

export function parsePercent(text) {
  if (!text.trim()) return 0;
  const value = parseHundredths(text);
  return value !== null && value <= 10000 ? value : null;
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

export function calculate({ people, items, service }) {
  const shared = items.filter((item) => item.who.length > 0);
  const unassigned = items
    .filter((item) => item.who.length === 0)
    .reduce((sum, item) => sum + item.price * item.qty, 0);

  // Если все цены целые, итоги тоже целые, иначе считаем до сотых.
  const unit = items.every((item) => item.price % 100 === 0) ? 100 : 1;

  // Точные доли: числители с общим знаменателем, без промежуточных округлений.
  const common = shared
    .map((item) => BigInt(item.who.length))
    .reduce((a, b) => (a * b) / gcd(a, b), 1n);
  const divisor = common * 10000n * BigInt(unit);
  const exact = new Map(people.map(({ id }) => [id, 0n]));
  for (const item of shared) {
    const cost = BigInt(item.price * item.qty) * BigInt(10000 + service);
    const share = (cost * common) / BigInt(item.who.length);
    for (const id of item.who) exact.set(id, exact.get(id) + share);
  }

  const sum = [...exact.values()].reduce((a, b) => a + b, 0n);
  const totalUnits = (sum * 2n + divisor) / (divisor * 2n);

  // Метод наибольшего остатка: сумма по людям всегда равна общему итогу.
  const rows = [...exact].map(([id, value]) => ({
    id,
    units: value / divisor,
    rest: value % divisor,
  }));
  let left = totalUnits - rows.reduce((a, row) => a + row.units, 0n);
  for (const row of [...rows].sort((a, b) => (a.rest === b.rest ? 0 : a.rest > b.rest ? -1 : 1))) {
    if (left <= 0n) break;
    row.units += 1n;
    left -= 1n;
  }

  return {
    perPerson: Object.fromEntries(rows.map((row) => [row.id, Number(row.units) * unit])),
    total: Number(totalUnits) * unit,
    unassigned,
  };
}

export function formatMoney(hundredths) {
  const whole = String(Math.floor(hundredths / 100)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  const rest = hundredths % 100;
  return rest ? `${whole},${String(rest).padStart(2, '0')}` : whole;
}
