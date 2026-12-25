# Split Bill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Телефонный сайт, который делит чек между людьми по позициям и работает без интернета.

**Architecture:** `calc.js` — чистый расчёт без DOM; `app.js` — состояние, экран, сохранение; `sw.js` — офлайн-кэш. Деньги — целые сотые, доли считаются точно на BigInt и округляются один раз в конце.

**Tech Stack:** HTML, CSS, ES-модули, `node --test`. Зависимостей нет.

**Spec:** `docs/superpowers/specs/2026-12-26-split-bill-design.md`

## Global Constraints

- Без фреймворков, сборки и внешних запросов; все пути относительные.
- Интерфейс на русском, валюта не указывается.
- Сумма по людям всегда равна общему итогу.
- Публикация только после отдельного разрешения.

## Review Focus

- Цена «1 500,50» и мусор «12abc»: первая принимается, вторая нет.
- 1000 на троих и процент с дробью: сумма людей равна итогу.
- Удалён последний участник позиции: позиция становится нераспределённой.
- Испорченные данные в хранилище: открывается пустой чек, а не белый экран.
- Имя с HTML-разметкой: показывается как текст.

---

### Task 1: Расчёт

**Files:** Create `package.json`, `calc.js`; Test `tests/calc.test.js`

**Interfaces (Produces):**
- `parsePrice(text: string): number | null` — сотые, больше 0
- `parsePercent(text: string): number | null` — сотые процента, 0–100 %; пусто = 0
- `calculate({people: {id}[], items: {price, qty, who: id[]}[], service: number}): {perPerson: Record<id, number>, total: number, unassigned: number}` — всё в сотых
- `formatMoney(hundredths: number): string`

- [x] Тесты: пример из дизайна (2200/2200/550, итог 4950); 1000 на троих = 334/333/333; 10,00+0,01 на троих до сотых; нераспределённая позиция; разбор цен
- [x] `npm test` падает: модуля нет
- [x] Реализация: общий знаменатель = НОК числа участников; метод наибольшего остатка, при равенстве — порядок людей
- [x] `npm test` проходит; commit

### Task 2: Экран и офлайн

**Files:** Create `index.html`, `style.css`, `app.js`, `sw.js`, `manifest.webmanifest`, иконки, `README.md`

**Interfaces (Consumes):** всё из Task 1.

- [x] Экран и правила 1–10 дизайна; ввод не теряет фокус при пересчёте
- [x] Полностью пустая строка игнорируется; строка с неверной ценой блокирует «Отправить»
- [x] Service worker: кэш с версией, сначала кэш
- [x] Проверка в браузере 375×812: пример из дизайна, удаление человека, перезагрузка, испорченное хранилище, имя с HTML, работа при выключенном сервере, ошибок в консоли нет
- [x] commit
