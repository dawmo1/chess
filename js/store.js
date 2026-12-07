// Persistent settings, profile, ratings and game archive (localStorage).
const KEY = 'kc2-';
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(KEY + k)); return v ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(KEY + k, JSON.stringify(v));

const DEFAULT_SETTINGS = {
  name: localStorage.getItem('kc-name') || '',
  theme: 'green',
  coords: true,
  animation: true,
  sound: true,
  autoQueen: false,
  showLegal: true,
  highlightLast: true,
  premoves: true,
  flipLocal: false,
  evalBar: true,
};

export const settings = Object.assign({}, DEFAULT_SETTINGS, load('settings', {}));
export function saveSettings() { save('settings', settings); applyTheme(); }

export const THEMES = {
  green:  { name: 'Green',  light: '#ebecd0', dark: '#739552' },
  brown:  { name: 'Brown',  light: '#f0d9b5', dark: '#b58863' },
  blue:   { name: 'Blue',   light: '#dee3e6', dark: '#8ca2ad' },
  walnut: { name: 'Walnut', light: '#e8c9a0', dark: '#8a5a37' },
  purple: { name: 'Purple', light: '#ece6f5', dark: '#8877b7' },
  ice:    { name: 'Ice',    light: '#e9f1f7', dark: '#7ea4c1' },
  coral:  { name: 'Coral',  light: '#f4e4d8', dark: '#d27c64' },
  slate:  { name: 'Slate',  light: '#c9cdd3', dark: '#59606b' },
};
export function applyTheme() {
  const t = THEMES[settings.theme] || THEMES.green;
  document.documentElement.style.setProperty('--sq-light', t.light);
  document.documentElement.style.setProperty('--sq-dark', t.dark);
}

export const myName = () => (settings.name || '').trim() || 'Guest';

/* ---------- profile / ratings ---------- */
export const profile = Object.assign({
  puzzleRating: 1200,
  puzzleCount: 0,
  puzzleSolved: 0,
  puzzleStreak: 0,
  rushBest: 0,
  botRating: 800,
  seenPuzzles: [],
  avatar: '♞',
}, load('profile', {}));
export function saveProfile() { save('profile', profile); }

export function eloUpdate(r, opp, score, k = 32) {
  const exp = 1 / (1 + 10 ** ((opp - r) / 400));
  return Math.round(r + k * (score - exp));
}

/* ---------- archive ---------- */
export function games() { return load('games', []); }
export function saveGame(g) {
  const list = games();
  const i = list.findIndex((x) => x.id === g.id);
  if (i >= 0) list[i] = g; else list.unshift(g);
  save('games', list.slice(0, 200));
}
export function getGame(id) { return games().find((g) => g.id === id); }
export function deleteGame(id) { save('games', games().filter((g) => g.id !== id)); }

export function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

applyTheme();
