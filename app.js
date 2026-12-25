import { parsePrice, parsePercent, calculate, formatMoney } from './calc.js';
import { el, button } from './dom.js';
import { initScan } from './scan-ui.js';

const STORAGE_KEY = 'split-bill:v1';
const MAX_QTY = 99;
// На каждом цвете читается белый текст.
const COLORS = ['#c2255c', '#1864ab', '#2a7a34', '#a34700', '#6741d9', '#0b7285', '#8a5a00', '#9c36b5', '#495057', '#c92a2a'];

const $ = (id) => document.getElementById(id);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const state = load();
let itemViews = [];

/* ---------- Сохранение ---------- */

function load() {
  const empty = { people: [], items: [], service: '' };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved) return empty;
    const people = saved.people.map(({ id, name, color }) => ({
      id: String(id),
      name: String(name),
      color: Number.isInteger(color) ? color : 0,
    }));
    const known = new Set(people.map((person) => person.id));
    const items = saved.items.map(({ id, name, price, qty, who }) => limitPortions({
      id: String(id),
      name: String(name),
      price: String(price),
      qty: Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY ? qty : 1,
      who: who.filter((personId) => known.has(personId)),
    }));
    return { people, items, service: String(saved.service) };
  } catch {
    return empty;
  }
}

// item.who — список порций: кто взял 2 штуки, записан в нём дважды.
function portions(item, person) {
  return item.who.filter((id) => id === person.id).length;
}

function setPortions(item, person, count) {
  item.who = [...item.who.filter((id) => id !== person.id), ...Array(count).fill(person.id)];
}

// Одному человеку не может достаться больше штук, чем есть в позиции.
function limitPortions(item) {
  const seen = new Map();
  item.who = item.who.filter((id) => {
    seen.set(id, (seen.get(id) ?? 0) + 1);
    return seen.get(id) <= item.qty;
  });
  return item;
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Приватный режим или нет места: чек продолжает работать до закрытия.
  }
}

/* ---------- Экран ---------- */

function paint(node, person) {
  node.style.setProperty('--person', COLORS[person.color % COLORS.length]);
  return node;
}

// Полная перерисовка нужна, только когда меняется состав людей или позиций.
function render() {
  $('people').replaceChildren(...state.people.map((person) => paint(
    el('li', {},
      el('span', { textContent: person.name }),
      button('×', `Убрать: ${person.name}`, () => removePerson(person))),
    person)));
  itemViews = state.items.map(createItemView);
  $('items').replaceChildren(...itemViews.map((view) => view.root));
  $('service').value = state.service;
  refresh();
}

function createItemView(item) {
  const name = el('input', { className: 'name', value: item.name, placeholder: 'Что заказали', maxLength: 40, autocomplete: 'off', enterKeyHint: 'next' });
  name.setAttribute('aria-label', 'Название');
  name.oninput = () => { item.name = name.value; refresh(); };

  const price = el('input', { className: 'price', value: item.price, placeholder: 'Цена за 1', inputMode: 'decimal', maxLength: 13, autocomplete: 'off', enterKeyHint: 'next' });
  price.setAttribute('aria-label', 'Цена за штуку');
  price.oninput = () => { item.price = price.value; refresh(); };

  name.onkeydown = (event) => { if (event.key === 'Enter') price.focus(); };
  price.onkeydown = (event) => { if (event.key === 'Enter') addItem(); };

  const qty = el('output');
  const changeQty = (delta) => { item.qty += delta; limitPortions(item); refresh(); };
  const less = button('−', 'Меньше', () => changeQty(-1));
  const more = button('+', 'Больше', () => changeQty(1));

  const chips = state.people.map((person) => {
    const change = (count) => { setPortions(item, person, count); refresh(); };
    const toggle = button(person.name, '', () => change(portions(item, person) ? 0 : 1));
    const fewer = button('−', `${person.name}: меньше`, () => {
      change(portions(item, person) - 1);
      if (fewer.hidden) toggle.focus();
    });
    const extra = button('+', `${person.name}: больше`, () => change(portions(item, person) + 1));
    const node = paint(el('span', { className: 'chip' }, fewer, toggle, extra), person);
    return { person, node, toggle, fewer, extra };
  });
  const isAll = () => state.people.every((person) => portions(item, person) === 1);
  const all = button('Все', '', () => {
    item.who = isAll() ? [] : state.people.map((person) => person.id);
    refresh();
  });
  const who = el('div', { className: 'who', hidden: !state.people.length }, ...chips.map((chip) => chip.node), all);
  who.setAttribute('role', 'group');
  who.setAttribute('aria-label', 'Кто платит');

  const cut = el('div', { className: 'cut' });
  const note = el('p', { className: 'note' });

  const root = el('li', {},
    el('div', { className: 'row' }, name, Object.assign(button('×', 'Удалить позицию', () => removeItem(item)), { className: 'icon' })),
    el('div', { className: 'row' }, el('div', { className: 'qty' }, less, qty, more), price),
    who, cut, note);

  function update() {
    const value = parsePrice(item.price);
    const cost = value && value * item.qty;
    price.setAttribute('aria-invalid', String(value === null && item.price.trim() !== ''));
    qty.textContent = `×${item.qty}`;
    less.disabled = item.qty <= 1;
    more.disabled = item.qty >= MAX_QTY;
    for (const { person, node, toggle, fewer, extra } of chips) {
      const count = portions(item, person);
      node.classList.toggle('on', count > 0);
      toggle.setAttribute('aria-pressed', String(count > 0));
      toggle.textContent = count && item.qty > 1 ? `${person.name} ${count}` : person.name;
      fewer.hidden = extra.hidden = !count || item.qty === 1;
      extra.disabled = count >= item.qty;
    }
    all.setAttribute('aria-pressed', String(isAll()));

    cut.replaceChildren(...state.people
      .filter((person) => item.who.includes(person.id))
      .map((person) => {
        const part = paint(el('i'), person);
        part.style.flexGrow = portions(item, person);
        return part;
      }));
    cut.hidden = !item.who.length;

    note.classList.toggle('warn', Boolean(cost) && (!item.who.length || portionsMismatch(item)));
    note.textContent = noteText(item, cost);
    note.hidden = !note.textContent;
  }

  return { root, name, update };
}

function noteText(item, cost) {
  if (!cost) return item.price.trim() ? 'Цена — число больше нуля, например 1500 или 99,50' : '';
  if (!item.who.length) return state.people.length ? 'Отметь, кто это заказал' : 'Добавь людей вверху';
  const sum = item.qty > 1 ? `Всего ${formatMoney(cost)}` : '';
  const shareOf = (count) => formatMoney(Math.round((cost * count) / item.who.length));
  const eaters = state.people.filter((person) => portions(item, person));
  if (eaters.some((person) => portions(item, person) > 1)) {
    const shares = eaters.map((person) => `${person.name} ${shareOf(portions(item, person))}`).join(', ');
    return portionsMismatch(item)
      ? `Отмечено ${item.who.length} шт. из ${item.qty}. Пока так: ${shares}`
      : `${sum}: ${shares}`;
  }
  const share = item.who.length > 1 ? `по ${shareOf(1)}` : '';
  return [sum, share].filter(Boolean).join(', ');
}

// По одной отметке на человека — это «поровну», считать штуки незачем.
function portionsMismatch(item) {
  return new Set(item.who).size < item.who.length && item.who.length !== item.qty;
}

function summarize() {
  // Полностью пустая строка — это просто ещё не заполненная позиция.
  const filled = state.items.filter((item) => item.name.trim() || item.price.trim());
  const priced = filled
    .map((item) => ({ price: parsePrice(item.price), qty: item.qty, who: item.who }))
    .filter((item) => item.price !== null);
  const service = parsePercent(state.service);
  const result = calculate({ people: state.people, items: priced, service: service ?? 0 });

  let problem = '';
  if (!state.people.length) problem = 'Добавь людей, между которыми делим';
  else if (!filled.length) problem = 'Добавь позиции из чека';
  else if (priced.length < filled.length) problem = 'Проверь цены: не у всех позиций они указаны';
  else if (result.unassigned) problem = 'Отметь людей у каждой позиции';
  else if (service === null) problem = 'Проверь процент за обслуживание';
  return { ...result, service, problem };
}

function refresh() {
  save();
  for (const view of itemViews) view.update();

  const { perPerson, total, unassigned, service, problem } = summarize();
  $('service').setAttribute('aria-invalid', String(service === null));
  $('service-error').hidden = service !== null;
  $('totals').replaceChildren(...state.people.map((person) => paint(
    el('li', {},
      el('span', { textContent: person.name }),
      el('span', { textContent: formatMoney(perPerson[person.id]) })),
    person)));
  $('total').textContent = formatMoney(total);
  $('unassigned').hidden = !unassigned;
  $('unassigned').textContent = `Не распределено: ${formatMoney(unassigned)}`;
  $('hint').textContent = problem;
  $('share').disabled = Boolean(problem);
}

/* ---------- Действия ---------- */

function showPersonError(text) {
  $('person-error').textContent = text;
  $('person-error').hidden = !text;
}

function addPerson(event) {
  event.preventDefault();
  const input = $('person-name');
  const name = input.value.trim();
  if (!name) return;
  if (state.people.some((person) => person.name.toLowerCase() === name.toLowerCase())) {
    showPersonError(`${name} уже есть, добавь букву фамилии`);
    return;
  }
  const used = new Set(state.people.map((person) => person.color));
  const free = COLORS.findIndex((_, index) => !used.has(index));
  state.people.push({ id: newId(), name, color: free === -1 ? state.people.length % COLORS.length : free });
  input.value = '';
  showPersonError('');
  render();
  input.focus();
}

function removePerson(person) {
  const marked = state.items.some((item) => item.who.includes(person.id));
  if (marked && !confirm(`Убрать ${person.name}? Отметки в позициях тоже снимутся.`)) return;
  state.people = state.people.filter((other) => other !== person);
  for (const item of state.items) item.who = item.who.filter((id) => id !== person.id);
  render();
}

function addItem() {
  state.items.push({ id: newId(), name: '', price: '', qty: 1, who: [] });
  render();
  itemViews.at(-1).name.focus();
}

// Позиции с фото встают после введённых; пустые строки-заготовки больше не нужны.
function addScannedItems(scanned) {
  state.items = state.items.filter((item) => item.name.trim() || item.price.trim());
  state.items.push(...scanned.map((item) => ({ ...item, id: newId(), who: [] })));
  render();
}

function removeItem(item) {
  state.items = state.items.filter((other) => other !== item);
  render();
  $('add-item').focus();
}

async function share() {
  const { perPerson, total } = summarize();
  const lines = state.people
    .filter((person) => perPerson[person.id] > 0)
    .map((person) => `${person.name} — ${formatMoney(perPerson[person.id])}`);
  const text = [...lines, `Итого — ${formatMoney(total)}`].join('\n');

  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    $('hint').textContent = 'Итог скопирован, вставь его в чат';
  } catch {
    prompt('Скопируй итог', text);
  }
}

function reset() {
  if (state.items.length && !confirm('Начать новый чек? Позиции удалятся, люди останутся.')) return;
  state.items = [];
  addItem();
}

$('person-form').onsubmit = addPerson;
$('person-name').oninput = () => showPersonError('');
$('add-item').onclick = addItem;
$('service').oninput = (event) => { state.service = event.target.value; refresh(); };
$('share').onclick = share;
$('reset').onclick = reset;
initScan(addScannedItems);

render();

navigator.serviceWorker?.register('sw.js').catch((error) => console.warn('Офлайн-режим недоступен', error));
