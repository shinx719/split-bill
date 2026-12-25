// Окно фото чека: ход распознавания, проверка позиций, вставка текста.
import { formatMoney, parsePrice } from './calc.js';
import { el, button } from './dom.js';
import { parseReceipt } from './receipt.js';

const MAX_QTY = 99;
const $ = (id) => document.getElementById(id);

let job = null; // AbortController текущего распознавания
let rows = [];
let total = null;
let addItems = () => {};

export function initScan(onAdd) {
  addItems = onAdd;
  $('photo').onchange = () => {
    const [file] = $('photo').files;
    $('photo').value = ''; // чтобы то же фото можно было выбрать ещё раз
    if (file) scan(file);
  };
  $('paste').onclick = () => {
    $('receipt-text').value = '';
    show('text');
    $('receipt-text').focus();
  };
  $('parse-text').onclick = () => {
    const result = parseReceipt($('receipt-text').value);
    if (result.items.length) review(result);
    else fail('В тексте не нашлось строк с названием и ценой. Добавь позиции вручную.');
  };
  $('scan-add').onclick = () => {
    addItems(rows.map(({ name, qty, price }) => ({ name, qty, price })));
    $('scan').close();
  };
  for (const node of document.querySelectorAll('[data-close]')) node.onclick = () => $('scan').close();
  $('scan').onclose = () => {
    job?.abort();
    job = null;
  };
}

function show(step) {
  for (const node of $('scan').querySelectorAll('[data-step]')) node.hidden = node.dataset.step !== step;
  if (!$('scan').open) $('scan').showModal();
}

function fail(text) {
  $('scan-error').textContent = text;
  show('error');
}

async function scan(file) {
  const current = new AbortController();
  job = current;
  $('scan-status').textContent = 'Готовлю фото';
  show('progress');
  try {
    const { scanReceipt } = await import('./scan.js');
    // Даём окну появиться до тяжёлых вычислений.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const result = await scanReceipt(file, {
      signal: current.signal,
      onStatus: (text) => { if (job === current) $('scan-status').textContent = text; },
    });
    if (job !== current) return;
    if (result.items.length) review(result);
    else fail('Не получилось найти позиции. Сними чек ближе, ровно и без бликов, или вставь его текст.');
  } catch (error) {
    if (job !== current) return;
    console.error(error);
    fail(navigator.onLine
      ? 'Не получилось прочитать фото. Попробуй другое или вставь текст чека.'
      : 'Для первого распознавания нужен интернет. Подключись или добавь позиции вручную.');
  } finally {
    if (job === current) job = null;
  }
}

function review(result) {
  total = result.total;
  rows = result.items.map(({ name, qty, price, ok }) => ({
    name,
    qty,
    price: price === null ? '' : formatMoney(price),
    doubtful: !ok,
  }));
  $('scan-free').hidden = !result.free;
  $('scan-free').textContent = `Пропущено позиций с ценой 0: ${result.free}`;
  renderRows();
  show('review');
}

function renderRows() {
  $('scan-items').replaceChildren(...rows.map((row) => {
    const field = (key, label, props) => {
      const input = el('input', { value: row[key], autocomplete: 'off', ...props });
      input.setAttribute('aria-label', label);
      return input;
    };
    const name = field('name', 'Название', { className: 'name', maxLength: 40 });
    name.oninput = () => { row.name = name.value; };
    const qty = field('qty', 'Количество', { className: 'count', inputMode: 'numeric', maxLength: 2 });
    qty.oninput = () => {
      const value = Number(qty.value);
      const valid = Number.isInteger(value) && value >= 1 && value <= MAX_QTY;
      row.qty = valid ? value : null;
      edited();
    };
    const price = field('price', 'Цена за штуку', { className: 'price', inputMode: 'decimal', maxLength: 13 });
    price.oninput = () => { row.price = price.value; edited(); };

    const node = el('li', {},
      el('div', { className: 'row' }, name, Object.assign(button('×', `Убрать: ${row.name}`, () => {
        rows = rows.filter((other) => other !== row);
        renderRows();
      }), { className: 'icon' })),
      el('div', { className: 'row' }, qty, el('span', { textContent: '×' }), price));
    function edited() {
      row.doubtful = false;
      node.classList.remove('doubtful');
      qty.setAttribute('aria-invalid', String(row.qty === null));
      price.setAttribute('aria-invalid', String(parsePrice(row.price) === null));
      updateSummary();
    }
    node.classList.toggle('doubtful', row.doubtful);
    return node;
  }));
  updateSummary();
}

function updateSummary() {
  const sum = rows.reduce((acc, row) => acc + (row.qty ?? 0) * (parsePrice(row.price) ?? 0), 0);
  const doubtful = rows.some((row) => row.doubtful);
  const matches = total !== null && sum === total && !doubtful;
  $('scan-summary').classList.toggle('match', matches);
  if (matches) $('scan-summary').textContent = `Сошлось с чеком: ${formatMoney(total)}`;
  else {
    const found = total === null
      ? `Найдено на ${formatMoney(sum)}, итог чека не прочитан.`
      : `Найдено на ${formatMoney(sum)}, в чеке ${formatMoney(total)}.`;
    $('scan-summary').textContent = `${found} ${doubtful ? 'Проверь жёлтые строки.' : 'Сверь список с чеком.'}`;
  }
  $('scan-add').disabled = !rows.length || rows.some((row) => row.qty === null);
}
