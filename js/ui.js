// Shared UI helpers: toast, modal, move list, eval bar, player bars, openings.
import { winPct, fmtScore } from './engine.js';
import { PIECE_URL } from './board.js';

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(msg, ms = 2400) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

export function modal(html, { onClose, dismissable = true } = {}) {
  const m = $('modal');
  const card = $('modal-card');
  card.innerHTML = html;
  m.classList.remove('hidden');
  const close = () => { m.classList.add('hidden'); m.onclick = null; onClose?.(); };
  m.onclick = (e) => { if (e.target === m && dismissable) close(); };
  card.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));
  return { card, close };
}
export function closeModal() { $('modal').classList.add('hidden'); }

export function confirmBox(text, yes = 'Yes', no = 'Cancel') {
  return new Promise((resolve) => {
    const { card, close } = modal(`<p class="confirm-text">${esc(text)}</p><div class="row end"><button class="btn" data-no>${esc(no)}</button><button class="btn primary" data-yes>${esc(yes)}</button></div>`, { onClose: () => resolve(false) });
    card.querySelector('[data-yes]').onclick = () => { $('modal').classList.add('hidden'); resolve(true); };
    card.querySelector('[data-no]').onclick = () => { close(); };
  });
}

export function fmtClock(ms) {
  if (ms == null) return '';
  ms = Math.max(0, ms);
  if (ms < 10000) return `0:${(ms / 1000).toFixed(1).padStart(4, '0')}`;
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}

/* ---------- openings ---------- */
let OPENINGS = null;
export async function loadOpenings() {
  if (!OPENINGS) OPENINGS = fetch('data/openings.json').then((r) => r.json()).catch(() => ({}));
  return OPENINGS;
}
export const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');
// Given an array of fens (after each ply), returns [{eco,name}|null for the latest known, bookPlies]
export async function openingFor(fens) {
  const db = await loadOpenings();
  let found = null, bookPlies = 0;
  fens.forEach((f, i) => { const o = db[epd(f)]; if (o) { found = { eco: o[0], name: o[1] }; bookPlies = i + 1; } });
  return { opening: found, bookPlies, isBook: (fen) => !!db[epd(fen)] };
}

/* ---------- material ---------- */
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
export function material(chess) {
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const cnt = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const row of chess.board()) for (const p of row) if (p && p.type !== 'k') cnt[p.color][p.type]++;
  const score = (c) => Object.entries(cnt[c]).reduce((s, [t, n]) => s + VAL[t] * n, 0);
  const diff = score('w') - score('b');
  const captured = (by) => { // pieces captured BY color `by`
    const victim = by === 'w' ? 'b' : 'w';
    const out = [];
    for (const t of ['p', 'n', 'b', 'r', 'q']) for (let i = 0; i < Math.max(0, start[t] - cnt[victim][t]); i++) out.push(victim + t.toUpperCase());
    return out;
  };
  return { diff, captured };
}

/* ---------- player bar ---------- */
export function playerBar(el, { name, rating, avatar, color, captured = [], adv = 0, clock, clockActive, clockLow, flag, thinking, online }) {
  const caps = captured.map((c) => `<img src="${PIECE_URL(c)}" alt="" />`).join('');
  el.innerHTML = `
    <div class="avatar ${color === 'w' ? 'aw' : 'ab'}">${avatar || (color === 'w' ? '♔' : '♚')}${online != null ? `<span class="online-dot ${online ? 'on' : ''}"></span>` : ''}</div>
    <div class="pinfo">
      <div class="pname">${esc(name)} ${rating ? `<span class="prating">(${rating})</span>` : ''} ${flag ? `<span class="flag">${flag}</span>` : ''} ${thinking ? '<span class="thinking"><i></i><i></i><i></i></span>' : ''}</div>
      <div class="pcaps">${caps}${adv > 0 ? `<span class="adv">+${adv}</span>` : ''}</div>
    </div>
    ${clock != null ? `<div class="clock ${clockActive ? 'active' : ''} ${clockLow ? 'low' : ''} ${color === 'w' ? 'clk-w' : 'clk-b'}">${clockActive ? '<span class="clock-icon">◷</span>' : ''}${fmtClock(clock)}</div>` : ''}`;
}

/* ---------- eval bar ---------- */
export function evalBar(el, line, orientation = 'w', finalText) {
  const p = winPct(line);
  const fill = el.querySelector('.eval-fill');
  const num = el.querySelector('.eval-num');
  el.classList.toggle('flipped', orientation === 'b');
  fill.style.height = `${p}%`;
  const txt = finalText || fmtScore(line).replace('+', '');
  num.textContent = txt;
  num.classList.toggle('top', (p < 50) !== (orientation === 'b'));
  num.classList.toggle('dark', p < 50);
}

/* ---------- move list ---------- */
// moves: [{san, cls?, icon?}], cur: number of plies shown, onClick(ply)
export function moveList(el, moves, cur, onClick, startPly = 0) {
  const parts = [];
  let i = 0;
  if (startPly % 2 === 1 && moves.length) {
    parts.push(row(Math.floor(startPly / 2) + 1, null, 0));
    i = 1;
  }
  for (; i < moves.length; i += 2) parts.push(row(Math.floor((startPly + i) / 2) + 1, i, i + 1));
  function cell(j) {
    if (j == null) return '<span class="mv empty">…</span>';
    const m = moves[j];
    if (!m) return '<span class="mv"></span>';
    return `<span class="mv ${j + 1 === cur ? 'cur' : ''} ${m.cls || ''}" data-ply="${j + 1}">${m.icon ? `<i class="cls-icon ${m.cls}">${m.icon}</i>` : ''}${esc(m.san)}</span>`;
  }
  function row(n, a, b) { return `<div class="mrow"><span class="mnum">${n}.</span>${cell(a)}${cell(b)}</div>`; }
  el.innerHTML = parts.join('') || '<div class="muted small empty-moves">No moves yet</div>';
  el.querySelectorAll('[data-ply]').forEach((s) => (s.onclick = () => onClick(+s.dataset.ply)));
  const c = el.querySelector('.cur');
  if (c) {
    const top = c.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - el.clientHeight / 2;
  } else if (cur >= moves.length) el.scrollTop = el.scrollHeight;
}

export function tabs(container, onChange) {
  const btns = container.querySelectorAll('button[data-tab]');
  const root = container.parentElement;
  const show = (name) => {
    btns.forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    root.querySelectorAll(':scope > .tab-body').forEach((t) => t.classList.toggle('hidden', t.dataset.tab !== name));
    onChange?.(name);
  };
  btns.forEach((b) => (b.onclick = () => show(b.dataset.tab)));
  return show;
}

export function timeAgo(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
