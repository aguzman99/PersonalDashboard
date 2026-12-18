'use strict';
/*
 * Colour themes. Loaded in <head> so the right colours are there before anything draws.
 * Each theme is a set of CSS variables, light and dark. "auto" picks one by date.
 */
const THEMES = {
  classic: {
    name: 'Classic',
    light: { bg: '#f5f1e8', panel: '#fffdf8', text: '#24221f', muted: '#76716a', line: '#e2dbcc', accent: '#2f6f5e', accent2: '#b5852f', today: '#efe6d2' },
    dark: { bg: '#181715', panel: '#211f1c', text: '#ece7dd', muted: '#9c968c', line: '#35322d', accent: '#7cc4a8', accent2: '#d9ad5c', today: '#2a2620' },
  },
  christmas: {
    name: 'Christmas',
    light: { bg: '#f6f1ea', panel: '#fffcf7', text: '#2a1f1d', muted: '#7a6c66', line: '#e6d9cf', accent: '#a5302a', accent2: '#2e5c43', today: '#f1e0d8' },
    dark: { bg: '#121b16', panel: '#18241d', text: '#efe8e1', muted: '#9fa99f', line: '#2a3a30', accent: '#e46c62', accent2: '#7fbf95', today: '#2b1f1d' },
  },
  winter: {
    name: 'Winter',
    light: { bg: '#eef2f5', panel: '#fbfdfe', text: '#1d2630', muted: '#6b7784', line: '#d8e0e7', accent: '#2f5f8a', accent2: '#7b8fa6', today: '#dfe8f0' },
    dark: { bg: '#111720', panel: '#18202b', text: '#e6edf4', muted: '#93a1b0', line: '#29333f', accent: '#8fb8e0', accent2: '#b9c7d6', today: '#1d2a3a' },
  },
  valentine: {
    name: "Valentine's",
    light: { bg: '#faf2f1', panel: '#fffbfa', text: '#2e1e22', muted: '#816c71', line: '#eedadb', accent: '#b03455', accent2: '#d98a8a', today: '#f6e0e2' },
    dark: { bg: '#1b1315', panel: '#24191c', text: '#f2e6e8', muted: '#a8959a', line: '#3a2a2e', accent: '#ef8aa5', accent2: '#e7b0a8', today: '#301e23' },
  },
  spring: {
    name: 'Spring',
    light: { bg: '#f3f5ec', panel: '#fdfef9', text: '#222820', muted: '#6f7768', line: '#dde3d0', accent: '#4c7a37', accent2: '#c27a9a', today: '#e5edd6' },
    dark: { bg: '#141912', panel: '#1b2218', text: '#e8eee2', muted: '#99a48f', line: '#2c3626', accent: '#9ccb80', accent2: '#e2a5c0', today: '#22301c' },
  },
  summer: {
    name: 'Summer',
    light: { bg: '#fbf5e9', panel: '#fffdf7', text: '#2b2219', muted: '#7d7062', line: '#efe2cc', accent: '#c55a22', accent2: '#2a8a96', today: '#f9e3c6' },
    dark: { bg: '#1a1611', panel: '#231d16', text: '#f2e9dd', muted: '#a99c8b', line: '#3a3125', accent: '#f29d62', accent2: '#6cc5cf', today: '#33261a' },
  },
  autumn: {
    name: 'Autumn',
    light: { bg: '#f6efe4', panel: '#fffbf4', text: '#2a2119', muted: '#7b6e60', line: '#e8dac6', accent: '#9a4a1c', accent2: '#8a7a2a', today: '#efdcc4' },
    dark: { bg: '#1a1510', panel: '#231c15', text: '#efe5d8', muted: '#a69886', line: '#382d22', accent: '#e39a5e', accent2: '#cdbb6a', today: '#33251a' },
  },
  halloween: {
    name: 'Halloween',
    light: { bg: '#f3eee6', panel: '#fffbf5', text: '#221d24', muted: '#756c78', line: '#e3d9cc', accent: '#c85a12', accent2: '#5e3b7a', today: '#f0dcc2' },
    dark: { bg: '#16121b', panel: '#1e1925', text: '#ede6ee', muted: '#a097a6', line: '#322a3c', accent: '#f28c38', accent2: '#b48ad6', today: '#2e2219' },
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
