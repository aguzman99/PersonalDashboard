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
  const today = ymd(new Date());
  const name = store.settings.name;
  const h = new Date().getHours();
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  $('greeting').textContent = name ? `${part}, ${name}` : part;
  $('today-label').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  const todays = items.filter((i) => i.date === today);
  const list = $('today-list');
  list.replaceChildren(...todays.map(itemLi));
  if (!todays.length) list.innerHTML = '<p class="empty">Nothing scheduled today.</p>';
  $('today-count').textContent = todays.length ? `${todays.length} item${todays.length > 1 ? 's' : ''}` : '';

  const up = $('upcoming-list');
  up.replaceChildren();
  const end = addDays(today, 14);
  const byDay = new Map();
  for (const it of items) {
    if (it.date > today && it.date <= end) {
      if (!byDay.has(it.date)) byDay.set(it.date, []);
      byDay.get(it.date).push(it);
    }
  }
  for (const [date, list] of byDay) {
    const box = document.createElement('div');
    box.className = 'day';
    const label = document.createElement('p');
    label.className = 'day-label';
    label.innerHTML = `<strong></strong> · ${shortDate(date)}`;
    label.querySelector('strong').textContent = dayLabel(date, today);
    const ul = document.createElement('ul');
    ul.className = 'items';
    ul.append(...list.map(itemLi));
    box.append(label, ul);
    up.append(box);
  }
  if (!byDay.size) up.innerHTML = '<p class="empty">Nothing in the next two weeks.</p>';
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
    const data = await api('GET', { from: addDays(today, -1), to: addDays(today, 60) });
    items = data.items;
    store.cache = { items, at: Date.now() };
    render();
    setStatus(`Updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
  } catch (err) {
    setStatus(`Couldn't update: ${err.message}`, true);
  }
}

/* ---------- Add / edit ---------- */
let editing = null;

function openItem(it) {
  editing = it || null;
  const f = $('item-form');
  $('item-dialog-title').textContent = it ? 'Edit item' : 'New item';
  f.date.value = it ? it.date : ymd(new Date());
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
  f.name.value = s.name || '';
  f.weather.checked = !!s.weather;
  $('settings-dialog').showModal();
}

function saveSettings(e) {
  e.preventDefault();
  const f = $('settings-form');
  store.settings = { url: f.url.value.trim(), key: f.key.value.trim(), name: f.name.value.trim(), weather: f.weather.checked };
  $('settings-dialog').close();
  load();
  loadWeather();
}

/* ---------- Weather (Open-Meteo, free, no account) ---------- */
const WEATHER = {
  0: ['☀️', 'Clear'], 1: ['🌤️', 'Mostly clear'], 2: ['⛅', 'Partly cloudy'], 3: ['☁️', 'Cloudy'],
  45: ['🌫️', 'Fog'], 48: ['🌫️', 'Fog'], 51: ['🌦️', 'Drizzle'], 53: ['🌦️', 'Drizzle'], 55: ['🌦️', 'Drizzle'],
  61: ['🌧️', 'Rain'], 63: ['🌧️', 'Rain'], 65: ['🌧️', 'Heavy rain'], 66: ['🌧️', 'Freezing rain'], 67: ['🌧️', 'Freezing rain'],
  71: ['🌨️', 'Snow'], 73: ['🌨️', 'Snow'], 75: ['❄️', 'Heavy snow'], 77: ['🌨️', 'Snow'],
  80: ['🌦️', 'Showers'], 81: ['🌧️', 'Showers'], 82: ['⛈️', 'Heavy showers'], 85: ['🌨️', 'Snow showers'], 86: ['🌨️', 'Snow showers'],
  95: ['⛈️', 'Thunderstorm'], 96: ['⛈️', 'Thunderstorm'], 99: ['⛈️', 'Thunderstorm'],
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
    const [emoji, desc] = WEATHER[w.current.weather_code] || ['🌡️', ''];
    const hi = Math.round(w.daily.temperature_2m_max[0]);
    const lo = Math.round(w.daily.temperature_2m_min[0]);
    el.innerHTML = `<span class="emoji">${emoji}</span><span class="temp">${Math.round(w.current.temperature_2m)}°</span>
      <span class="desc">${desc}<br>High ${hi}° · Low ${lo}°</span>`;
    el.hidden = false;
  } catch {
    el.hidden = true;
  }
}

/* ---------- Demo mode: type "demo" as the Script URL to try it without a sheet ---------- */
let demoItems = null;
function demoApi(method, p) {
  const t = ymd(new Date());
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
  return Promise.resolve({ ok: true, items: [...demoItems].sort((a, b) => a.date.localeCompare(b.date)) });
}

/* ---------- Wire up ---------- */
$('add-btn').addEventListener('click', () => openItem(null));
$('settings-btn').addEventListener('click', openSettings);
$('item-form').addEventListener('submit', saveItem);
$('delete-btn').addEventListener('click', deleteItem);
$('settings-form').addEventListener('submit', saveSettings);
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

// Show the last saved copy instantly, then refresh.
const cached = store.cache;
if (cached) { items = cached.items; render(); } else { render(); }
load();
loadWeather();

// Refresh when coming back to the app (Home Screen apps stay open in the background).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { render(); load(); }
});
