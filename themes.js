'use strict';
/*
 * Colour themes. Loaded in <head> so the right colours are there before anything draws.
 * Each theme is a set of CSS variables, light and dark. "auto" picks one by date.
 */
const THEMES = {
  classic: {
    name: 'Classic',
    light: { bg: '#efe3c6', panel: '#fffbf1', text: '#231f1a', muted: '#645d52', line: '#d8c69c', accent: '#1d7a5a', accent2: '#a24a1a', today: '#e3cb8f' },
    dark: { bg: '#16140f', panel: '#211d16', text: '#f1eadc', muted: '#a59a86', line: '#3a3326', accent: '#5fd3a4', accent2: '#f0a060', today: '#3a3018' },
  },
  christmas: {
    name: 'Christmas',
    light: { bg: '#f3dad2', panel: '#fffaf5', text: '#2a1a18', muted: '#68524d', line: '#e2bfb4', accent: '#c4202a', accent2: '#16683f', today: '#f0b3a9' },
    dark: { bg: '#0e281b', panel: '#143524', text: '#f7efe6', muted: '#a8c3b1', line: '#245039', accent: '#ff6158', accent2: '#86dca5', today: '#4b1c1c' },
  },
  winter: {
    name: 'Winter',
    light: { bg: '#d8e7f5', panel: '#f8fbfe', text: '#14233a', muted: '#4b5f77', line: '#b8cfe6', accent: '#1a74c9', accent2: '#183f6e', today: '#b3d2f0' },
    dark: { bg: '#0c1a2c', panel: '#12253c', text: '#e8f1fb', muted: '#9cb4cd', line: '#21395c', accent: '#62b6ff', accent2: '#b3d7f7', today: '#173860' },
  },
  valentine: {
    name: "Valentine's",
    light: { bg: '#f9d6df', panel: '#fff7f9', text: '#2c1219', muted: '#6e4b56', line: '#ecb8c7', accent: '#d81e5b', accent2: '#8a1640', today: '#f4adc1' },
    dark: { bg: '#220e16', panel: '#2f1420', text: '#fcedf2', muted: '#c29aa8', line: '#4c2232', accent: '#ff74a0', accent2: '#ffb1c8', today: '#511a2d' },
  },
  spring: {
    name: 'Spring',
    light: { bg: '#dcedca', panel: '#fbfef6', text: '#1b2716', muted: '#56684d', line: '#bfd9a6', accent: '#328321', accent2: '#b33a72', today: '#bfe09c' },
    dark: { bg: '#0e1d0c', panel: '#162b13', text: '#eef8e8', muted: '#a2c196', line: '#294625', accent: '#88e264', accent2: '#f497c3', today: '#1f4419' },
  },
  summer: {
    name: 'Summer',
    light: { bg: '#ffe3b8', panel: '#fffbf1', text: '#2a1c10', muted: '#705b43', line: '#eecb94', accent: '#c54d0e', accent2: '#08717f', today: '#ffc47d' },
    dark: { bg: '#1e140a', panel: '#2b1c0f', text: '#fff1df', muted: '#c8aa88', line: '#4a331c', accent: '#ff964c', accent2: '#4ad4e2', today: '#4d2b0e' },
  },
  autumn: {
    name: 'Autumn',
    light: { bg: '#f2d9b7', panel: '#fffaf1', text: '#2a1c12', muted: '#64503e', line: '#ddbf94', accent: '#bf4a12', accent2: '#7a5408', today: '#eab47a' },
    dark: { bg: '#1d1209', panel: '#2a190d', text: '#f8eadb', muted: '#c4a283', line: '#48301b', accent: '#f58a40', accent2: '#e6c45a', today: '#48250c' },
  },
  halloween: {
    name: 'Halloween',
    light: { bg: '#f6d9b8', panel: '#fffaf2', text: '#21172a', muted: '#605369', line: '#e4c49c', accent: '#b94b08', accent2: '#5a2489', today: '#f7b676' },
    dark: { bg: '#150e1d', panel: '#21162c', text: '#f4ecf7', muted: '#b4a2c3', line: '#3b294d', accent: '#ff8526', accent2: '#c79bf3', today: '#41233f' },
  },
};

/** Which theme "Automatic" uses on a given date. */
function seasonalTheme(d = new Date()) {
  const m = d.getMonth() + 1, day = d.getDate();
  if (m === 12) return day <= 26 ? 'christmas' : 'winter';
  if (m === 1) return 'winter';
  if (m === 2) return day <= 14 ? 'valentine' : 'winter';
  if (m <= 5) return 'spring';
  if (m <= 8) return 'summer';
  if (m === 10 && day >= 15) return 'halloween';
  return 'autumn';
}

function applyTheme() {
  let choice = 'auto';
  try { choice = (JSON.parse(localStorage.getItem('settings') || '{}').theme) || 'auto'; } catch {}
  const key = THEMES[choice] ? choice : seasonalTheme();
  const t = THEMES[key];
  const css = (vars) => Object.entries(vars).map(([k, v]) => `--${k}:${v};`).join('');
  let style = document.getElementById('theme-vars');
  if (!style) {
    style = document.createElement('style');
    style.id = 'theme-vars';
    document.head.append(style);
  }
  style.textContent = `:root{${css(t.light)}}@media (prefers-color-scheme: dark){:root{${css(t.dark)}}}`;
  document.documentElement.dataset.theme = key;
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => {
    m.content = m.media.includes('dark') ? t.dark.bg : t.light.bg;
  });
}

applyTheme();
