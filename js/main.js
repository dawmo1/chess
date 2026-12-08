import { Chess } from '../vendor/chess.js';
import { settings, saveSettings, profile, saveProfile, THEMES, games, deleteGame, myName } from './store.js';
import { Board } from './board.js';
import { $, esc, toast, timeAgo, confirmBox } from './ui.js';
import { initPlay, startBot, startLocal, createOnline, startHost, startGuest, normCode, onShow as onShowGame, hasActiveGame, G, BOTS } from './play.js';
import { initPuzzles, showPuzzles } from './puzzles.js';
import { initAnalysis, showAnalysis, leaveAnalysis, CLS } from './analysis.js';

const TIME_CONTROLS = [
  { group: 'Bullet', icon: '🚀', items: ['1+0', '1+1', '2+1'] },
  { group: 'Blitz', icon: '⚡', items: ['3+0', '3+2', '5+0'] },
  { group: 'Rapid', icon: '⏱️', items: ['10+0', '15+10', '30+0'] },
  { group: 'Other', icon: '♾️', items: ['60+0', '0+0'] },
];
const tcLabel = (tc) => { const [m, i] = tc.split('+'); return m === '0' ? 'Unlimited' : +i ? `${m} | ${i}` : `${m} min`; };

const AVATARS = ['♞', '♛', '♜', '🦁', '🐺', '🦉', '🐉', '👑', '🎩', '🧙', '🐸', '🐼', '🦄', '🔥', '⚡', '🍀'];

let setupColor = 'random', botColor = 'w', selectedTc = localStorage.getItem('kc2-tc') || '10+0', selectedBot = localStorage.getItem('kc2-bot') || 'luna';
let heroBoard, setupBoard;

function init() {
  initPlay();
  initPuzzles();
  initAnalysis();

  // decorative boards
  heroBoard = new Board($('hero-board'));
  heroBoard.set({ fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 3 5', lastMove: ['d2', 'd3'] });
  setupBoard = new Board($('setup-board'));
  setupBoard.set({ fen: new Chess().fen() });
  animateHero();

  // play setup
  $('tc-grid').innerHTML = TIME_CONTROLS.map((g) => `<div class="tc-group"><div class="tc-head">${g.icon} ${g.group}</div><div class="tc-row">${g.items.map((t) => `<button data-tc="${t}">${tcLabel(t)}</button>`).join('')}</div></div>`).join('');
  $('tc-grid').querySelectorAll('button').forEach((b) => (b.onclick = () => { selectedTc = b.dataset.tc; localStorage.setItem('kc2-tc', selectedTc); markTc(); }));
  markTc();
  pickColor($('color-pick'), (c) => (setupColor = c));
  pickColor($('bot-color-pick'), (c) => (botColor = c));
  $('setup-name').value = settings.name;
  $('setup-name').oninput = (e) => { settings.name = e.target.value; saveSettings(); renderSideProfile(); };
  $('btn-create').onclick = () => {
    const [time, inc] = selectedTc.split('+').map(Number);
    createOnline({ color: setupColor, time, inc });
    route();
  };

  // join with a room code
  for (const [formId, inputId] of [['join-form', 'join-code'], ['home-join-form', 'home-join-code']]) {
    const input = $(inputId);
    input.oninput = () => { input.value = normCode(input.value).slice(0, 4); };
    $(formId).onsubmit = (e) => {
      e.preventDefault();
      const code = normCode(input.value);
      if (code.length !== 4) { toast('Room codes are 4 letters'); input.focus(); return; }
      location.href = `${location.pathname}?join=${code}#/game`;
    };
  }

  // bots
  renderBots();
  $('btn-bot-play').onclick = () => { history.replaceState(null, '', location.pathname + '#/game'); startBot(selectedBot, botColor, $('bot-hints').checked); route(); };

  window.addEventListener('hashchange', route);

  // online boot
  const params = new URLSearchParams(location.search);
  if (params.get('join')) {
    if (!settings.name) {
      const n = (prompt('You\'ve been challenged to a game of chess! What\'s your name?') || '').trim().slice(0, 20);
      if (n) { settings.name = n; saveSettings(); }
    }
    startGuest(params.get('join'));
    if (!location.hash.startsWith('#/game')) location.hash = '#/game';
  } else if (params.get('host')) {
    if (startHost(params.get('host'))) { if (!location.hash.startsWith('#/game')) location.hash = '#/game'; }
  }
  renderSideProfile();
  route();
}

function markTc() { $('tc-grid').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tc === selectedTc)); }
function pickColor(el, cb) {
  el.querySelectorAll('button').forEach((b) => (b.onclick = () => { el.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); cb(b.dataset.c); }));
}

function renderBots() {
  $('bot-grid').innerHTML = BOTS.map((b) => `<button class="bot ${b.id === selectedBot ? 'on' : ''}" data-id="${b.id}" title="${esc(b.name)} (${b.rating})"><span class="bot-av">${b.avatar}</span><small>${b.rating}</small></button>`).join('');
  $('bot-grid').querySelectorAll('.bot').forEach((el) => (el.onclick = () => { selectedBot = el.dataset.id; localStorage.setItem('kc2-bot', selectedBot); renderBots(); }));
  const b = BOTS.find((x) => x.id === selectedBot) || BOTS[3];
  $('bot-hero').innerHTML = `<div class="bot-big">${b.avatar}</div><div class="bot-bubble">${esc(b.lines.hi)}</div><h2>${esc(b.name)} <span class="prating">${b.rating}</span></h2><p class="muted">${esc(b.blurb)}</p><p class="small muted">Your bot rating: <b>${profile.botRating}</b></p>`;
}

/* ---------------------------------------------------------------- router */
const VIEWS = ['home', 'play', 'bots', 'game', 'puzzles', 'analysis', 'games', 'settings'];
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [view, arg] = h.split('/');
  let v = view || 'home';
  if (!VIEWS.includes(v) && v !== 'review') v = 'home';

  if (v === 'play' && arg === 'local') { startLocal(); history.replaceState(null, '', location.pathname + location.search + '#/game'); v = 'game'; }
  if (v === 'game' && !G.active) { location.hash = '#/play'; return; }

  const viewId = v === 'review' ? 'analysis' : v;
  for (const id of VIEWS) $('view-' + id).classList.toggle('active', id === viewId);
  document.body.className = 'on-' + viewId;
  const navKey = { review: 'games', game: G.mode === 'bot' ? 'bots' : 'play', analysis: 'analysis' }[v] || v;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === navKey));

  if (viewId !== 'analysis') leaveAnalysis();
  if (v === 'home') renderHome();
  if (v === 'game') onShowGame();
  if (v === 'puzzles') showPuzzles(arg === 'rush' ? 'rush' : 'rated');
  if (v === 'analysis') showAnalysis(arg || null, false);
  if (v === 'review') showAnalysis(arg, true);
  if (v === 'games') renderGames();
  if (v === 'settings') renderSettings();
  if (v === 'bots') renderBots();
  if (v === 'play') { setupBoard.refresh(); $('setup-name').value = settings.name; }
  renderSideProfile();
  window.scrollTo(0, 0);
}

/* ---------------------------------------------------------------- home */
function animateHero() {
  const line = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4', 'cxd4', 'Bb4+', 'Nc3', 'Nxe4', 'O-O', 'Bxc3', 'd5', 'Bf6', 'Re1', 'Ne7', 'Rxe4', 'd6', 'Bg5', 'Bxg5', 'Nxg5', 'h6', 'Qe2', 'hxg5', 'Re1', 'Be6', 'dxe6', 'f6', 'Re3', 'c6', 'Rh3', 'Rxh3', 'gxh3', 'g6', 'Qf3', 'Qa5', 'Rd1', 'Qf5', 'Qb3', 'O-O-O', 'Qa3', 'Qc5', 'Qe3'];
  let c = new Chess(), i = 0;
  setInterval(() => {
    if (!document.body.classList.contains('on-home')) return;
    if (i >= line.length) { c = new Chess(); i = 0; heroBoard.set({ fen: c.fen(), lastMove: null }); return; }
    try { const m = c.move(line[i++]); heroBoard.set({ fen: c.fen(), lastMove: [m.from, m.to] }); } catch { i = line.length; }
  }, 1400);
}

function renderHome() {
  heroBoard.refresh();
  const gs = games();
  const wins = gs.filter((g) => g.myColor && g.winner === g.myColor).length;
  $('hero-stats').innerHTML = `
    <div><b>${profile.puzzleRating}</b><small>🧩 Puzzles</small></div>
    <div><b>${profile.botRating}</b><small>🤖 vs Bots</small></div>
    <div><b>${profile.rushBest}</b><small>⏱️ Rush best</small></div>
    <div><b>${wins}</b><small>🏆 Wins</small></div>`;
  $('home-recent').innerHTML = gs.length ? gs.slice(0, 5).map(gameRow).join('') : '<div class="empty">No games yet — play one and it will show up here with a free Game Review.</div>';
  wireGameRows($('home-recent'));
}

/* ---------------------------------------------------------------- games */
function gameRow(g) {
  const me = g.myColor;
  let res = 'draw', label = '½';
  if (g.winner) { if (!me) { res = 'na'; label = g.winner === 'w' ? '1-0' : '0-1'; } else if (g.winner === me) { res = 'win'; label = '+'; } else { res = 'loss'; label = '−'; } }
  const mode = { bot: '🤖', online: '🌐', local: '👥' }[g.mode] || '♟';
  const acc = g.review ? `<span class="acc">${g.review.accuracy.w} · ${g.review.accuracy.b}</span>` : '';
  return `<div class="grow-row" data-id="${g.id}">
    <span class="gmode" title="${g.mode}">${mode}</span>
    <div class="gplayers"><div><span class="sq-w"></span>${esc(g.white?.name)} ${g.white?.rating ? `<small>(${g.white.rating})</small>` : ''}</div><div><span class="sq-b"></span>${esc(g.black?.name)} ${g.black?.rating ? `<small>(${g.black.rating})</small>` : ''}</div></div>
    <div class="gres ${res}">${label}</div>
    <div class="gmeta"><small>${esc(g.opening?.name || '')}</small><small>${Math.ceil((g.plies || 0) / 2)} moves · ${esc(g.reason || '')} · ${timeAgo(g.date)}</small></div>
    ${acc}
    <div class="gbtns"><button class="btn sm primary" data-act="review">⭐ Review</button><button class="btn sm" data-act="analyze">🔍</button><button class="btn sm ghost" data-act="del" title="Delete">🗑</button></div>
  </div>`;
}
function wireGameRows(el) {
  el.querySelectorAll('.grow-row').forEach((row) => {
    const id = row.dataset.id;
    row.querySelector('[data-act=review]').onclick = (e) => { e.stopPropagation(); location.hash = `#/review/${id}`; };
    row.querySelector('[data-act=analyze]').onclick = (e) => { e.stopPropagation(); location.hash = `#/analysis/${id}`; };
    row.querySelector('[data-act=del]').onclick = async (e) => { e.stopPropagation(); if (await confirmBox('Delete this game?', 'Delete')) { deleteGame(id); route(); } };
    row.onclick = () => { location.hash = `#/analysis/${id}`; };
  });
}
function renderGames() {
  const gs = games();
  const mine = gs.filter((g) => g.myColor);
  const w = mine.filter((g) => g.winner === g.myColor).length;
  const l = mine.filter((g) => g.winner && g.winner !== g.myColor).length;
  const d = mine.filter((g) => !g.winner).length;
  $('games-stats').innerHTML = `
    <div class="stat"><b>${gs.length}</b><small>Games</small></div>
    <div class="stat win"><b>${w}</b><small>Won</small></div>
    <div class="stat loss"><b>${l}</b><small>Lost</small></div>
    <div class="stat"><b>${d}</b><small>Drawn</small></div>
    <div class="stat"><b>${profile.botRating}</b><small>Bot rating</small></div>
    <div class="stat"><b>${profile.puzzleRating}</b><small>Puzzle rating</small></div>`;
  $('games-list').innerHTML = gs.length ? gs.map(gameRow).join('') : '<div class="empty">No games yet. Your finished games are saved in this browser.</div>';
  wireGameRows($('games-list'));
}

/* ---------------------------------------------------------------- settings */
function renderSettings() {
  const toggle = (key, label, desc = '') => `<label class="set-row"><div><b>${label}</b>${desc ? `<small>${desc}</small>` : ''}</div><span class="switch"><input type="checkbox" data-key="${key}" ${settings[key] ? 'checked' : ''}/><span></span></span></label>`;
  $('settings-body').innerHTML = `
    <h3>Profile</h3>
    <label class="set-row"><div><b>Display name</b><small>Shown to friends you play online</small></div><input class="input" id="set-name" maxlength="20" value="${esc(settings.name)}" placeholder="Guest" /></label>
    <div class="set-row col"><b>Avatar</b><div class="avatars">${AVATARS.map((a) => `<button class="${a === profile.avatar ? 'on' : ''}" data-av="${a}">${a}</button>`).join('')}</div></div>
    <h3>Board</h3>
    <div class="set-row col"><b>Board theme</b><div class="themes">${Object.entries(THEMES).map(([k, t]) => `<button class="theme ${k === settings.theme ? 'on' : ''}" data-theme="${k}" title="${t.name}"><span style="background:${t.light}"></span><span style="background:${t.dark}"></span><span style="background:${t.dark}"></span><span style="background:${t.light}"></span></button>`).join('')}</div></div>
    ${toggle('coords', 'Show coordinates')}
    ${toggle('showLegal', 'Show legal moves')}
    ${toggle('highlightLast', 'Highlight last move')}
    ${toggle('animation', 'Piece animation')}
    ${toggle('evalBar', 'Show engine arrow in analysis')}
    <h3>Gameplay</h3>
    ${toggle('premoves', 'Premoves', 'Queue your next move while your opponent thinks')}
    ${toggle('autoQueen', 'Always promote to queen')}
    ${toggle('flipLocal', 'Flip board each turn in Pass & Play')}
    ${toggle('sound', 'Sound effects')}
    <h3>Data</h3>
    <div class="set-row"><div><b>Reset stats</b><small>Clears ratings, puzzle history and saved games in this browser</small></div><button class="btn sm danger" id="set-reset">Reset</button></div>`;
  $('settings-body').querySelectorAll('[data-key]').forEach((i) => (i.onchange = () => { settings[i.dataset.key] = i.checked; saveSettings(); }));
  $('settings-body').querySelectorAll('[data-theme]').forEach((b) => (b.onclick = () => { settings.theme = b.dataset.theme; saveSettings(); renderSettings(); }));
  $('settings-body').querySelectorAll('[data-av]').forEach((b) => (b.onclick = () => { profile.avatar = b.dataset.av; saveProfile(); renderSettings(); renderSideProfile(); }));
  $('set-name').oninput = (e) => { settings.name = e.target.value; saveSettings(); renderSideProfile(); };
  $('set-reset').onclick = async () => {
    if (!(await confirmBox('Reset all stats and delete saved games?', 'Reset everything'))) return;
    for (const k of Object.keys(localStorage)) if (k.startsWith('kc2-') && k !== 'kc2-settings') localStorage.removeItem(k);
    location.reload();
  };
}

function renderSideProfile() {
  const active = hasActiveGame() && !document.body.classList.contains('on-game');
  $('side-profile').innerHTML = `
    ${active ? '<a class="btn primary sm back-game" href="#/game">↩ Back to your game</a>' : ''}
    <a class="me" href="#/settings"><span class="avatar">${profile.avatar}</span><span><b>${esc(myName())}</b><small>🧩 ${profile.puzzleRating} · 🤖 ${profile.botRating}</small></span></a>`;
}

init();
