'use strict';

/* ---------- Settings (stored on this device only) ---------- */
const store = {
  get settings() { return JSON.parse(localStorage.getItem('settings') || '{}'); },
  set settings(v) { localStorage.setItem('settings', JSON.stringify(v)); },
  get cache() { return JSON.parse(localStorage.getItem('cache') || 'null'); },
  set cache(v) { localStorage.setItem('cache', JSON.stringify(v)); },
};

const $ = (id) => document.getElementById(id);
const DAY_MS = 86400000;

/* ---------- Dates ---------- */
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
function dayLabel(s, today) {
  if (s === addDays(today, 1)) return 'Tomorrow';
  return parseYmd(s).toLocaleDateString(undefined, { weekday: 'long' });
}
function shortDate(s) { return parseYmd(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }

/* ---------- Talking to the Apps Script ---------- */
const REACH_HINT = "the script didn't answer. Open the Script URL in Safari to see why (see the README).";

async function api(method, payload) {
  const { url, key } = store.settings;
  if (url === 'demo') return demoApi(method, payload);
  if (!/^https:\/\/script\.google\.com\/.*\/exec$/.test(url)) {
    throw new Error('the Script URL should start with https://script.google.com/ and end with /exec.');
  }
  let res;
  try {
    res = await request(url, key, method, payload);
  } catch {
    throw new Error(REACH_HINT);
  }
  let data;
  try { data = await res.json(); } catch { throw new Error(REACH_HINT); }
  if (!data.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

function request(url, key, method, payload) {
  if (method === 'GET') {
    return fetch(`${url}?${new URLSearchParams({ key, ...payload })}`);
  }
  // text/plain avoids a CORS preflight, which Apps Script can't answer.
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key, ...payload }) });
}

/* ---------- Rendering ---------- */
let items = [];

function itemLi(it) {
  const li = document.createElement('li');
  const b = document.createElement('button');
  const t = document.createElement('div');
  t.className = 'title';
  t.textContent = it.item;
  b.append(t);
  if (it.notes) {
    const n = document.createElement('div');
    n.className = 'notes';
    n.textContent = it.notes;
    b.append(n);
  }
  b.addEventListener('click', () => openItem(it));
  li.append(b);
  return li;
}

function render() {
  const now = new Date();
  const today = ymd(now);
  $('dow').textContent = now.toLocaleDateString(undefined, { weekday: 'long' });
  $('date-line').textContent = now.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

  const todays = items.filter((i) => i.date === today);
  const list = $('today-list');
  list.replaceChildren(...todays.map(itemLi));
  if (!todays.length) list.innerHTML = '<p class="empty">Nothing on the calendar today.</p>';

  // Coming up: date on the left, that day's events on the right.
  const up = $('upcoming-list');
  up.replaceChildren();
  const end = addDays(today, 14);
  const byDay = groupByDay(items.filter((it) => it.date > today && it.date <= end));
  for (const [date, dayItems] of byDay) {
    const d = parseYmd(date);
    const row = document.createElement('div');
    row.className = 'agenda-row' + (d.getDay() % 6 === 0 ? ' weekend' : '');
    const label = document.createElement('div');
    label.className = 'agenda-date';
    const wd = d.toLocaleDateString(undefined, { weekday: 'short' });
    label.innerHTML = `<span class="num">${d.getDate()}</span><span class="wd">${wd}</span>`;
    const ul = document.createElement('ul');
    ul.className = 'items';
    ul.append(...dayItems.map(itemLi));
    row.append(label, ul);
    up.append(row);
  }
  if (!byDay.size) up.innerHTML = '<p class="empty">Nothing in the next two weeks.</p>';
  renderTodos(today);
  renderMonth(today);
}

function groupByDay(list) {
  const byDay = new Map();
  for (const it of list) {
    if (!byDay.has(it.date)) byDay.set(it.date, []);
    byDay.get(it.date).push(it);
  }
  return byDay;
}

/* ---------- Month calendar ---------- */
let monthCursor = ymd(new Date()).slice(0, 7); // "YYYY-MM" being shown
let selectedDay = null;
const monthCache = new Map(); // other months' items, fetched when you page to them
let loadedRange = { from: '', to: '' };

function monthBounds(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { first: `${ym}-01`, last: ymd(new Date(y, m, 0)) };
}

function itemsForMonth(ym) {
  const { first, last } = monthBounds(ym);
  if (first >= loadedRange.from && last <= loadedRange.to) return items.filter((i) => i.date >= first && i.date <= last);
  return monthCache.get(ym) || null;
}

async function fetchMonth(ym) {
  if (itemsForMonth(ym) || store.settings.url === 'demo') return;
  const { first, last } = monthBounds(ym);
  try {
    const data = await api('GET', { from: first, to: last });
    monthCache.set(ym, data.items);
    if (monthCursor === ym) renderMonth(ymd(new Date()));
  } catch (err) {
    setStatus(`Couldn't load that month: ${err.message}`, true);
  }
}

function renderMonth(today) {
  const [y, m] = monthCursor.split('-').map(Number);
  const isThisYear = String(y) === today.slice(0, 4);
  $('month-title').textContent = new Date(y, m - 1, 1).toLocaleDateString(undefined, isThisYear ? { month: 'long' } : { month: 'short', year: 'numeric' });
  const monthItems = itemsForMonth(monthCursor) || (store.settings.url === 'demo' ? items : []);
  const byDay = groupByDay(monthItems);

  const table = $('month-table');
  const names = [...Array(7)].map((_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'narrow' }));
  let html = `<thead><tr>${names.map((n) => `<th scope="col">${n}</th>`).join('')}</tr></thead><tbody>`;
  const start = new Date(y, m - 1, 1);
  start.setDate(1 - start.getDay()); // back up to Sunday
  for (let w = 0; w < 6; w++) {
    if (w > 0 && start.getMonth() !== m - 1) break;
    html += '<tr>';
    for (let i = 0; i < 7; i++) {
      const date = ymd(start);
      const cls = [start.getMonth() !== m - 1 ? 'out' : '', date === today ? 'is-today' : '', date === selectedDay ? 'is-selected' : ''].join(' ').trim();
      const count = (byDay.get(date) || []).length;
      const dots = count ? `<span class="dots">${'<i></i>'.repeat(Math.min(count, 3))}</span>` : '';
      const label = start.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) + (count ? `, ${count} event${count > 1 ? 's' : ''}` : '');
      html += `<td class="${cls}"><button type="button" data-date="${date}" aria-label="${label}"><span class="n">${start.getDate()}</span>${dots}</button></td>`;
      start.setDate(start.getDate() + 1);
    }
    html += '</tr>';
  }
  table.innerHTML = html + '</tbody>';

  // The selected day's events, under the grid.
  const box = $('month-day');
  box.hidden = !selectedDay;
  if (!selectedDay) return;
  const dayItems = byDay.get(selectedDay) || [];
  const head = document.createElement('div');
  head.className = 'section-head';
  const h3 = document.createElement('h3');
  h3.textContent = parseYmd(selectedDay).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'link';
  add.textContent = '+ Event';
  const day = selectedDay;
  add.addEventListener('click', () => openItem(null, day));
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close';
  close.textContent = 'Close';
  close.addEventListener('click', () => { selectedDay = null; renderMonth(ymd(new Date())); });
  const actions = document.createElement('div');
  actions.className = 'head-actions';
  actions.append(add, close);
  head.append(h3, actions);
  const ul = document.createElement('ul');
  ul.className = 'items';
  ul.append(...dayItems.map(itemLi));
  box.replaceChildren(head, ul);
  if (!dayItems.length) box.insertAdjacentHTML('beforeend', '<p class="empty">Nothing planned.</p>');
}

function moveMonth(step) {
  const [y, m] = monthCursor.split('-').map(Number);
  monthCursor = ymd(new Date(y, m - 1 + step, 1)).slice(0, 7);
  selectedDay = null;
  renderMonth(ymd(new Date()));
  fetchMonth(monthCursor);
}

function setStatus(msg, isError = false) {
  const el = $('status');
  el.textContent = msg;
  el.classList.toggle('error', isError);
}

async function load() {
  const s = store.settings;
  if (!s.url || !s.key) {
    setStatus('Tap the gear to connect your Google Sheet.');
    openSettings();
    return;
  }
  setStatus('Updating…');
  try {
    const today = ymd(new Date());
    const from = today.slice(0, 8) + '01';
    const to = addDays(today, 60);
    const data = await api('GET', { from, to });
    items = data.items;
    loadedRange = { from, to };
    monthCache.clear();
    todos = data.todos || [];
    store.cache = { items, todos, range: loadedRange, at: Date.now() };
    render();
    setStatus(`Updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
  } catch (err) {
    setStatus(`Couldn't update: ${err.message}`, true);
  }
}

/* ---------- Add / edit ---------- */
let editing = null;

function openItem(it, presetDate) {
  editing = it || null;
  const f = $('item-form');
  $('item-dialog-title').textContent = it ? 'Edit event' : 'New event';
  f.date.value = it ? it.date : presetDate || ymd(new Date());
  f.item.value = it ? it.item : '';
  f.notes.value = it ? it.notes : '';
  $('delete-btn').hidden = !it;
  $('item-dialog').showModal();
  if (!it) f.item.focus();
}

async function saveItem(e) {
  e.preventDefault();
  const f = $('item-form');
  const payload = { date: f.date.value, item: f.item.value.trim(), notes: f.notes.value.trim() };
  if (!payload.date || !payload.item) return;
  await mutate(editing
    ? { action: 'update', id: editing.id, original: editing.item, ...payload }
    : { action: 'add', ...payload });
}

async function deleteItem() {
  if (!editing || !confirm(`Delete "${editing.item}"?`)) return;
  await mutate({ action: 'delete', id: editing.id, original: editing.item });
}

async function mutate(payload) {
  const buttons = $('item-form').querySelectorAll('button');
  buttons.forEach((b) => (b.disabled = true));
  setStatus('Saving…');
  try {
    await api('POST', payload);
    $('item-dialog').close();
    await load();
  } catch (err) {
    setStatus(`Couldn't save: ${err.message}`, true);
    alert(`Couldn't save: ${err.message}`);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

/* ---------- Settings ---------- */
function openSettings() {
  const f = $('settings-form');
  const s = store.settings;
  f.url.value = s.url || '';
  f.key.value = s.key || '';
  f.theme.value = s.theme || 'auto';
  f.weather.checked = !!s.weather;
  f.me.value = s.me || '';
  $('settings-dialog').showModal();
}

function saveSettings(e) {
  e.preventDefault();
  const f = $('settings-form');
  store.settings = { ...store.settings, url: f.url.value.trim(), key: f.key.value.trim(), theme: f.theme.value, weather: f.weather.checked, me: f.me.value };
  $('settings-dialog').close();
  applyTheme();
  render();
  load();
  loadWeather();
}

/* ---------- Weather (Open-Meteo, free, no account) ---------- */
const WEATHER = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Fog',
  51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers',
  85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorms', 96: 'Thunderstorms', 99: 'Thunderstorms',
};
function position() {
  const saved = JSON.parse(localStorage.getItem('pos') || 'null');
  if (saved && Date.now() - saved.at < 6 * 3600 * 1000) return Promise.resolve(saved);
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition((p) => {
      const pos = { lat: p.coords.latitude.toFixed(2), lon: p.coords.longitude.toFixed(2), at: Date.now() };
      localStorage.setItem('pos', JSON.stringify(pos));
      resolve(pos);
    }, reject, { maximumAge: 3600000, timeout: 10000 });
  });
}

async function loadWeather() {
  const el = $('weather');
  if (!store.settings.weather) { el.hidden = true; return; }
  try {
    const { lat, lon } = await position();
    const fahrenheit = ['en-US', 'en'].includes(navigator.language);
    const q = new URLSearchParams({
      latitude: lat, longitude: lon, timezone: 'auto', forecast_days: 1,
      current: 'temperature_2m,weather_code', daily: 'temperature_2m_max,temperature_2m_min',
      temperature_unit: fahrenheit ? 'fahrenheit' : 'celsius',
    });
    const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?${q}`)).json();
    const desc = WEATHER[w.current.weather_code] || '';
    const hi = Math.round(w.daily.temperature_2m_max[0]);
    const lo = Math.round(w.daily.temperature_2m_min[0]);
    el.textContent = `${Math.round(w.current.temperature_2m)}° ${desc.toLowerCase()}, high ${hi}° low ${lo}°`;
    el.hidden = false;
  } catch {
    el.hidden = true;
  }
}

/* ---------- To-dos ---------- */
let todos = [];
let editingTodo = null;

function dueInfo(due, today) {
  if (!due) return null;
  if (due < today) return { text: `Overdue · ${shortDate(due)}`, cls: 'overdue' };
  if (due === today) return { text: 'Today', cls: 'due-today' };
  if (due === addDays(today, 1)) return { text: 'Tomorrow', cls: '' };
  const d = parseYmd(due);
  const within = (d - parseYmd(today)) / DAY_MS < 7;
  return { text: d.toLocaleDateString(undefined, within ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' }), cls: '' };
}

function visibleTodos() {
  const { me, todoFilter } = store.settings;
  let list = todos;
  if (me && todoFilter !== 'all') list = list.filter((t) => !t.who || t.who === me || t.who === 'Both');
  const rank = (t) => (t.done ? 2 : t.due ? 0 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b) || (a.due || '').localeCompare(b.due || '') || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

function renderTodos(today) {
  const s = store.settings;
  const seg = $('todo-filter');
  seg.hidden = !s.me;
  seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (s.todoFilter || 'mine') === b.dataset.filter));

  const list = $('todo-list');
  const shown = visibleTodos();
  list.replaceChildren(...shown.map((t) => todoLi(t, today)));
  if (!shown.length) list.innerHTML = '<p class="empty">All clear.</p>';
}

function todoLi(t, today) {
  const li = document.createElement('li');
  if (t.done) li.className = 'done';
  const tick = document.createElement('button');
  tick.className = 'tick';
  tick.setAttribute('aria-label', t.done ? `Mark "${t.task}" not done` : `Mark "${t.task}" done`);
  if (t.done) tick.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7z"/></svg>';
  tick.addEventListener('click', () => toggleTodo(t));

  const body = document.createElement('button');
  body.className = 'body';
  const task = document.createElement('div');
  task.className = 'task';
  task.textContent = t.task;
  body.append(task);
  const meta = document.createElement('div');
  meta.className = 'meta';
  const due = !t.done && dueInfo(t.due, today);
  const bits = [];
  if (due) bits.push([due.text, due.cls]);
  if (t.repeat) bits.push([`↻ ${t.repeat}`, '']);
  if (t.who) bits.push([t.who, '']);
  if (t.notes) bits.push([t.notes, '']);
  for (const [text, cls] of bits) {
    const span = document.createElement('span');
    span.textContent = text;
    if (cls) span.className = cls;
    meta.append(span);
  }
  if (bits.length) body.append(meta);
  body.addEventListener('click', () => openTodo(t));
  li.append(tick, body);
  return li;
}

async function toggleTodo(t) {
  const done = !t.done;
  t.done = done; // show it straight away
  render();
  setStatus('Saving…');
  try {
    await api('POST', { action: 'todoToggle', id: t.id, original: t.task, done });
    await load(); // picks up the next one for repeating to-dos
  } catch (err) {
    t.done = !done;
    render();
    setStatus(`Couldn't save: ${err.message}`, true);
  }
}

function openTodo(t) {
  editingTodo = t || null;
  const f = $('todo-form');
  $('todo-dialog-title').textContent = t ? 'Edit to-do' : 'New to-do';
  f.task.value = t ? t.task : '';
  f.due.value = t ? t.due : '';
  f.repeat.value = t ? t.repeat : '';
  f.who.value = t ? t.who : (store.settings.me || '');
  f.notes.value = t ? t.notes : '';
  $('todo-delete-btn').hidden = !t;
  $('todo-dialog').showModal();
  if (!t) f.task.focus();
}

async function saveTodo(e) {
  e.preventDefault();
  const f = $('todo-form');
  const payload = { task: f.task.value.trim(), due: f.due.value, repeat: f.repeat.value, who: f.who.value, notes: f.notes.value.trim() };
  if (!payload.task) return;
  await mutateTodo(editingTodo
    ? { action: 'todoUpdate', id: editingTodo.id, original: editingTodo.task, ...payload }
    : { action: 'todoAdd', ...payload });
}

async function deleteTodo() {
  if (!editingTodo || !confirm(`Delete "${editingTodo.task}"?`)) return;
  await mutateTodo({ action: 'todoDelete', id: editingTodo.id, original: editingTodo.task });
}

async function mutateTodo(payload) {
  const buttons = $('todo-form').querySelectorAll('button');
  buttons.forEach((b) => (b.disabled = true));
  setStatus('Saving…');
  try {
    await api('POST', payload);
    $('todo-dialog').close();
    await load();
  } catch (err) {
    setStatus(`Couldn't save: ${err.message}`, true);
    alert(`Couldn't save: ${err.message}`);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

/* ---------- Demo mode: type "demo" as the Script URL to try it without a sheet ---------- */
let demoItems = null;
let demoTodos = null;
function demoApi(method, p) {
  const t = ymd(new Date());
  demoTodos ??= [
    { id: 'todo:2', task: 'Renew passports', due: addDays(t, -2), done: false, who: 'Both', repeat: '', notes: '', completed: '' },
    { id: 'todo:3', task: 'Water plants', due: t, done: false, who: 'Laurie', repeat: 'Weekly', notes: '', completed: '' },
    { id: 'todo:4', task: 'Book Taos dinner', due: addDays(t, 2), done: false, who: 'Alberto', repeat: '', notes: 'Somewhere with a view', completed: '' },
    { id: 'todo:5', task: 'Call the plumber', due: '', done: false, who: '', repeat: '', notes: '', completed: '' },
  ];
  if (p && p.action && p.action.startsWith('todo')) {
    if (p.action === 'todoAdd') demoTodos.push({ id: 'todo:' + (demoTodos.length + 10), task: p.task, due: p.due, done: false, who: p.who, repeat: p.repeat, notes: p.notes, completed: '' });
    if (p.action === 'todoUpdate') Object.assign(demoTodos.find((x) => x.id === p.id), { task: p.task, due: p.due, who: p.who, repeat: p.repeat, notes: p.notes });
    if (p.action === 'todoDelete') demoTodos = demoTodos.filter((x) => x.id !== p.id);
    if (p.action === 'todoToggle') Object.assign(demoTodos.find((x) => x.id === p.id), { done: p.done, completed: p.done ? t : '' });
    return Promise.resolve({ ok: true });
  }
  demoItems ??= [
    { id: 'd1', date: t, item: 'Dentist 3:30pm', notes: 'Bring insurance card' },
    { id: 'd2', date: t, item: 'Call Mom', notes: '' },
    { id: 'd3', date: addDays(t, 1), item: 'Team lunch', notes: 'Taqueria on 5th' },
    { id: 'd4', date: addDays(t, 3), item: 'Car registration due', notes: '' },
    { id: 'd5', date: addDays(t, 7), item: 'Holiday party', notes: 'Bring dessert' },
  ];
  if (method === 'POST') {
    if (p.action === 'add') demoItems.push({ id: 'd' + Date.now(), date: p.date, item: p.item, notes: p.notes });
    if (p.action === 'update') Object.assign(demoItems.find((i) => i.id === p.id), { date: p.date, item: p.item, notes: p.notes });
    if (p.action === 'delete') demoItems = demoItems.filter((i) => i.id !== p.id);
  }
  return Promise.resolve({ ok: true, items: [...demoItems].sort((a, b) => a.date.localeCompare(b.date)), todos: demoTodos.map((x) => ({ ...x })) });
}

/* ---------- Wire up ---------- */
$('add-btn').addEventListener('click', () => openItem(null));
$('settings-btn').addEventListener('click', openSettings);
$('month-prev').addEventListener('click', () => moveMonth(-1));
$('month-next').addEventListener('click', () => moveMonth(1));
$('month-table').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-date]');
  if (!b) return;
  const date = b.dataset.date;
  if (date.slice(0, 7) !== monthCursor) { monthCursor = date.slice(0, 7); fetchMonth(monthCursor); }
  selectedDay = selectedDay === date ? null : date;
  renderMonth(ymd(new Date()));
});
$('item-form').addEventListener('submit', saveItem);
$('delete-btn').addEventListener('click', deleteItem);
$('settings-form').addEventListener('submit', saveSettings);
$('todo-add-btn').addEventListener('click', () => openTodo(null));
$('todo-form').addEventListener('submit', saveTodo);
$('todo-delete-btn').addEventListener('click', deleteTodo);
$('todo-filter').addEventListener('click', (e) => {
  const f = e.target.dataset && e.target.dataset.filter;
  if (!f) return;
  store.settings = { ...store.settings, todoFilter: f };
  render();
});
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

// Show the last saved copy instantly, then refresh.
const cached = store.cache;
if (cached) { items = cached.items; todos = cached.todos || []; loadedRange = cached.range || loadedRange; }
render();
load();
loadWeather();

// Refresh when coming back to the app (Home Screen apps stay open in the background).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { applyTheme(); render(); load(); }
});
