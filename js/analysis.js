// Analysis board with live Stockfish lines, plus full Game Review.
import { Chess } from '../vendor/chess.js';
import { Board, destsOf, checkSquare } from './board.js';
import { playMove } from './sound.js';
import { getGame, saveGame, settings } from './store.js';
import { $, esc, toast, evalBar, moveList, tabs, openingFor, playerBar, material } from './ui.js';
import { engine, uciToMove, winPct, fmtScore } from './engine.js';

let board = null;
let showTab = null;
const A = {
  startFen: new Chess().fen(),
  moves: [], fens: [], ply: 0,
  variation: null, // {base, moves, fens, ply}
  game: null, review: null, reviewing: false,
  engineOn: true, token: 0, lines: [],
  bookPlies: 0,
};

export const CLS = {
  brilliant: { icon: '!!', label: 'Brilliant', color: '#1baca6' },
  great: { icon: '!', label: 'Great', color: '#5c8bb0' },
  best: { icon: '★', label: 'Best', color: '#81b64c' },
  excellent: { icon: '👍', label: 'Excellent', color: '#81b64c' },
  good: { icon: '✓', label: 'Good', color: '#95b776' },
  book: { icon: '📖', label: 'Book', color: '#a88865' },
  inaccuracy: { icon: '?!', label: 'Inaccuracy', color: '#f7c631' },
  mistake: { icon: '?', label: 'Mistake', color: '#e58f2a' },
  miss: { icon: '✕', label: 'Miss', color: '#ee6b55' },
  blunder: { icon: '??', label: 'Blunder', color: '#ca3431' },
};

export function initAnalysis() {
  board = new Board($('an-board'), { onMove: userMove });
  showTab = tabs($('an-tabs'), (t) => { if (t === 'review' && A.game) startReview(); });
  $('an-first').onclick = () => goto(0);
  $('an-prev').onclick = () => goto(curPly() - 1);
  $('an-next').onclick = () => goto(curPly() + 1);
  $('an-last').onclick = () => goto(Infinity);
  $('an-flip').onclick = () => { board.flip(); renderBars(); evalNow(); };
  $('an-engine').onchange = (e) => { A.engineOn = e.target.checked; if (!A.engineOn) engine.stop(); analyzeCurrent(); };
  $('an-load').onclick = loadInput;
  $('an-reset').onclick = () => { setGame(null); };
  $('an-copy-pgn').onclick = () => copy(pgnOf(), 'PGN copied');
  $('an-copy-fen').onclick = () => copy(cur().fen, 'FEN copied');
  document.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('on-analysis') || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') $('an-prev').click();
    else if (e.key === 'ArrowRight') $('an-next').click();
    else if (e.key === 'ArrowUp') { e.preventDefault(); $('an-first').click(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); $('an-last').click(); }
    else if (e.key === 'f') $('an-flip').click();
  });
  setGame(null);
}

async function copy(t, msg) { try { await navigator.clipboard.writeText(t); toast(msg); } catch { toast('Copy failed'); } }

/* ---------- entry points ---------- */
export function showAnalysis(gameId, review = false) {
  board.refresh();
  if (gameId) {
    const g = getGame(gameId);
    if (!g) { toast('Game not found'); setGame(null); return; }
    if (A.game?.id !== gameId) setGame(g);
    if (review) { showTab('review'); startReview(); }
    else showTab('analysis');
  } else {
    if (A.game) setGame(null);
    showTab('analysis');
  }
  $('an-tab-review').classList.toggle('hidden', !A.game);
  render();
  analyzeCurrent();
}
export function leaveAnalysis() { A.token++; engine.stop(); }

function setGame(g) {
  A.game = g;
  A.review = g?.review || null;
  A.variation = null;
  const c = new Chess();
  if (g) c.loadPgn(g.pgn);
  const hist = c.history({ verbose: true });
  const start = new Chess(hist.length ? hist[0].before : c.fen());
  A.startFen = start.fen();
  A.moves = hist;
  A.fens = [A.startFen, ...hist.map((m) => m.after)];
  A.ply = g ? 0 : A.moves.length;
  board.setOrientation(g?.myColor === 'b' ? 'b' : 'w');
  board.setBadge(null);
  board.setAutoArrows([]);
  $('an-tab-review').classList.toggle('hidden', !g);
  $('rv-body').innerHTML = '';
  refreshOpening();
  render();
  analyzeCurrent();
}

function loadInput() {
  const text = $('an-input').value.trim();
  if (!text) return;
  const c = new Chess();
  let ok = false;
  try { c.load(text); ok = true; } catch { /* not a FEN */ }
  if (!ok) { try { c.loadPgn(text); ok = true; } catch { /* not PGN */ } }
  if (!ok) { toast('Could not read that PGN/FEN'); return; }
  const hist = c.history({ verbose: true });
  A.game = null; A.review = null; A.variation = null;
  A.startFen = hist.length ? hist[0].before : c.fen();
  A.moves = hist;
  A.fens = [A.startFen, ...hist.map((m) => m.after)];
  A.ply = A.moves.length;
  A.imported = c.getHeaders?.() || {};
  $('an-tab-review').classList.toggle('hidden', !hist.length);
  if (hist.length) {
    // allow reviewing imported games too
    A.game = { id: 'import', pgn: c.pgn(), white: { name: A.imported.White || 'White' }, black: { name: A.imported.Black || 'Black' }, transient: true };
  }
  showTab('analysis');
  refreshOpening();
  render();
  analyzeCurrent();
  toast('Loaded');
}

/* ---------- position helpers ---------- */
function curPly() { return A.variation ? A.variation.base + A.variation.ply : A.ply; }
function cur() {
  if (A.variation) {
    const v = A.variation;
    return { fen: v.ply ? v.fens[v.ply - 1] : A.fens[v.base], last: v.ply ? v.moves[v.ply - 1] : (v.base ? A.moves[v.base - 1] : null), inVar: true };
  }
  return { fen: A.fens[A.ply], last: A.ply ? A.moves[A.ply - 1] : null, inVar: false };
}

function goto(ply) {
  if (A.variation) {
    const v = A.variation;
    const p = ply - v.base;
    if (p < 0) { A.variation = null; A.ply = Math.max(0, Math.min(A.moves.length, ply)); }
    else v.ply = Math.min(v.moves.length, p);
  } else A.ply = Math.max(0, Math.min(A.moves.length, ply));
  render();
  analyzeCurrent();
}

async function userMove(from, to) {
  const { fen } = cur();
  const c = new Chess(fen);
  const legal = c.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!legal.length) return render();
  let promotion;
  if (legal.some((m) => m.promotion)) {
    promotion = await board.askPromotion(c.turn(), to);
    if (!promotion) return render();
  }
  const mv = c.move({ from, to, promotion });
  playMove(mv, c, true);
  const locked = !!A.game && !A.game.transient ? true : !!A.review;
  if (A.variation) {
    const v = A.variation;
    v.moves.splice(v.ply); v.fens.splice(v.ply);
    v.moves.push(mv); v.fens.push(mv.after); v.ply++;
  } else if (A.ply < A.moves.length && A.moves[A.ply].san === mv.san) {
    A.ply++;
  } else if (locked && A.ply < A.moves.length) {
    A.variation = { base: A.ply, moves: [mv], fens: [mv.after], ply: 1 };
  } else if (locked) {
    A.variation = { base: A.ply, moves: [mv], fens: [mv.after], ply: 1 };
  } else {
    A.moves.splice(A.ply); A.fens.splice(A.ply + 1);
    A.moves.push(mv); A.fens.push(mv.after); A.ply++;
    refreshOpening();
  }
  render();
  analyzeCurrent();
}

async function refreshOpening() {
  const r = await openingFor(A.fens.slice(1, 30));
  A.bookPlies = r.bookPlies;
  $('an-opening').innerHTML = r.opening ? `<b>${esc(r.opening.eco)}</b> ${esc(r.opening.name)}` : '';
}

function pgnOf() {
  const c = new Chess(A.startFen);
  if (A.startFen !== new Chess().fen()) { c.setHeader('SetUp', '1'); c.setHeader('FEN', A.startFen); }
  for (const m of A.moves) c.move(m);
  return c.pgn();
}

/* ---------- rendering ---------- */
function render() {
  const { fen, last, inVar } = cur();
  const c = new Chess(fen);
  board.set({ fen, lastMove: last ? [last.from, last.to] : null, check: checkSquare(c), turnColor: c.turn(), movableColor: 'both', dests: destsOf(c), premovable: false });
  // move list with classifications
  const rv = A.review;
  const list = A.moves.map((m, i) => {
    const cl = rv?.moves[i]?.cls;
    return { san: m.san, cls: cl ? 'c-' + cl : '', icon: cl && ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder', 'best', 'book'].includes(cl) ? CLS[cl].icon : '' };
  });
  const startPly = (new Chess(A.startFen).turn() === 'b') ? 1 : 0;
  moveList($('an-moves'), list, inVar ? A.variation.base : A.ply, goto, startPly);
  if (inVar) {
    const v = A.variation;
    const varHtml = v.moves.map((m, i) => `<span class="mv ${i + 1 === v.ply ? 'cur' : ''}" data-vp="${i + 1}">${esc(m.san)}</span>`).join(' ');
    $('an-moves').insertAdjacentHTML('beforeend', `<div class="variation"><div class="var-head">Variation <button class="btn sm" id="var-back">↩ Back to game</button></div>${varHtml}</div>`);
    $('an-moves').querySelectorAll('[data-vp]').forEach((s) => (s.onclick = () => { v.ply = +s.dataset.vp; render(); analyzeCurrent(); }));
    $('var-back').onclick = () => { const b = A.variation.base; A.variation = null; A.ply = b; render(); analyzeCurrent(); };
  }
  // review badge & arrows
  board.setBadge(null);
  if (rv && !inVar && A.ply > 0) {
    const m = rv.moves[A.ply - 1];
    if (m) {
      board.setBadge({ sq: A.moves[A.ply - 1].to, cls: 'c-' + m.cls, icon: CLS[m.cls].icon });
      const bm = uciToMove(m.best);
      const isBestish = ['best', 'brilliant', 'great', 'book'].includes(m.cls);
      board.setAutoArrows(!isBestish && bm ? [{ from: bm.from, to: bm.to, color: 'best' }] : []);
    }
  } else if (!A.engineOn) board.setAutoArrows([]);
  renderBars(c);
  if (rv) renderReviewSide();
  if (rv) evalNow();
}

function renderBars(c) {
  c = c || new Chess(cur().fen);
  const mat = material(c);
  const g = A.game;
  const top = board.orientation === 'w' ? 'b' : 'w';
  for (const [el, col] of [[$('an-top'), top], [$('an-bottom'), board.orientation]]) {
    const p = g ? (col === 'w' ? g.white : g.black) : { name: col === 'w' ? 'White' : 'Black' };
    playerBar(el, { name: p?.name || (col === 'w' ? 'White' : 'Black'), avatar: p?.avatar, rating: p?.rating, color: col, captured: mat.captured(col), adv: col === 'w' ? mat.diff : -mat.diff });
  }
}

function evalNow() {
  const ply = curPly();
  if (A.review && !A.variation && A.review.evals[ply]) {
    const e = A.review.evals[ply];
    evalBar($('an-eval'), e, board.orientation, e.over);
  }
}

/* ---------- live engine ---------- */
let debounce = null;
function analyzeCurrent() {
  clearTimeout(debounce);
  const token = ++A.token;
  if (!A.engineOn || A.reviewing || !document.body.classList.contains('on-analysis')) {
    $('an-lines').innerHTML = A.engineOn ? '' : '<div class="muted small">Engine off</div>';
    return;
  }
  const { fen } = cur();
  const c = new Chess(fen);
  if (c.isGameOver()) {
    const txt = c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '½-½';
    const line = c.isCheckmate() ? { mate: c.turn() === 'w' ? -0.1 : 0.1 } : { cp: 0 };
    evalBar($('an-eval'), c.isCheckmate() ? { mate: c.turn() === 'w' ? -1 : 1 } : line, board.orientation, txt);
    $('an-score').textContent = txt;
    $('an-lines').innerHTML = `<div class="muted small">${c.isCheckmate() ? 'Checkmate' : 'Draw'}</div>`;
    $('an-depth').textContent = '';
    return;
  }
  debounce = setTimeout(() => {
    engine.stop();
    engine.analyze(fen, {
      depth: 22, multipv: 3,
      onInfo: (lines) => {
        if (token !== A.token) return;
        A.lines = lines;
        renderLines(fen, lines);
      },
    });
  }, 120);
}

function renderLines(fen, lines) {
  const top = lines[0];
  if (!top) return;
  if (!A.review || A.variation) evalBar($('an-eval'), top, board.orientation);
  $('an-score').textContent = fmtScore(top);
  $('an-depth').textContent = `depth ${top.depth}`;
  const html = lines.slice(0, 3).map((l, i) => {
    const c = new Chess(fen);
    const sans = [];
    let num = c.moveNumber();
    let first = true;
    for (const u of l.pv.slice(0, 10)) {
      let mv;
      try { mv = c.move(uciToMove(u)); } catch { break; }
      const prefix = mv.color === 'w' ? `${num}.` : first ? `${num}…` : '';
      if (mv.color === 'b') num++;
      sans.push(prefix + mv.san);
      first = false;
    }
    const pos = (l.mate != null ? l.mate > 0 : l.cp >= 0);
    return `<div class="eline" data-i="${i}"><span class="escore ${pos ? 'pos' : 'neg'}">${fmtScore(l)}</span><span class="epv">${esc(sans.join(' '))}</span></div>`;
  }).join('');
  $('an-lines').innerHTML = html;
  $('an-lines').querySelectorAll('.eline').forEach((el) => (el.onclick = () => {
    const l = lines[+el.dataset.i];
    const m = uciToMove(l?.pv[0]);
    if (m) userMove(m.from, m.to);
  }));
  if (!A.review || A.variation) {
    const arrows = [];
    lines.slice(0, 2).forEach((l, i) => { const m = uciToMove(l.pv[0]); if (m) arrows.push({ from: m.from, to: m.to, color: i === 0 ? 'best' : 'blue' }); });
    board.setAutoArrows(settings.evalBar ? arrows.slice(0, 1) : []);
  }
}

/* ================================================================ REVIEW */
async function startReview() {
  if (A.review && A.review.done) { A.ply = A.ply || 1; render(); renderReviewSide(); return; }
  if (A.reviewing) return;
  A.reviewing = true;
  A.token++;
  engine.stop();
  const n = A.fens.length;
  const evals = new Array(n);
  const body = $('rv-body');
  body.innerHTML = `<div class="rv-loading"><div class="rv-spinner">⭐</div><h3>Reviewing your game…</h3><div class="progress"><div id="rv-prog"></div></div><p class="muted small" id="rv-prog-t">Starting Stockfish…</p></div>`;
  const depth = n > 120 ? 10 : n > 70 ? 11 : 12;
  for (let i = 0; i < n; i++) {
    const c = new Chess(A.fens[i]);
    if (c.isCheckmate()) evals[i] = { mate: c.turn() === 'w' ? -1 : 1, over: c.turn() === 'w' ? '0-1' : '1-0', lines: [] };
    else if (c.isGameOver()) evals[i] = { cp: 0, over: '½-½', lines: [] };
    else {
      const res = await engine.analyze(A.fens[i], { depth, multipv: 2 });
      if (!res) { A.reviewing = false; return; } // cancelled
      const l = res.lines[0] || { cp: 0 };
      evals[i] = { cp: l.cp, mate: l.mate, best: res.bestmove, lines: res.lines.slice(0, 2).map((x) => ({ cp: x.cp, mate: x.mate, pv: x.pv.slice(0, 6) })) };
    }
    const pct = Math.round(((i + 1) / n) * 100);
    const pr = document.getElementById('rv-prog');
    if (pr) { pr.style.width = pct + '%'; document.getElementById('rv-prog-t').textContent = `Analyzing move ${Math.ceil(i / 2) || 1} of ${Math.ceil((n - 1) / 2)}… ${pct}%`; }
  }
  const { isBook } = await openingFor([]);
  A.review = classify(evals, isBook);
  A.reviewing = false;
  if (A.game && !A.game.transient) { A.game.review = A.review; saveGame(A.game); }
  A.ply = 0;
  render();
  renderReviewSide();
}

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function isSacrifice(mv) {
  if (VAL[mv.piece] < 3) return false;
  const c = new Chess(mv.after);
  const them = mv.color === 'w' ? 'b' : 'w';
  const attackers = c.attackers ? c.attackers(mv.to, them) : [];
  if (!attackers.length) return false;
  const lost = VAL[mv.piece] - (mv.captured ? VAL[mv.captured] : 0);
  if (lost < 2) return false;
  const defenders = c.attackers ? c.attackers(mv.to, mv.color) : [];
  const minAtt = Math.min(...attackers.map((s) => VAL[c.get(s).type] || 99));
  return !defenders.length || minAtt < VAL[mv.piece];
}

function classify(evals, isBook) {
  const moves = [];
  const acc = { w: [], b: [] };
  const counts = { w: {}, b: {} };
  let inBook = true;
  for (let i = 0; i < A.moves.length; i++) {
    const mv = A.moves[i];
    const me = mv.color;
    const sign = me === 'w' ? 1 : -1;
    const pov = (e) => (sign === 1 ? winPct(e) : 100 - winPct(e));
    const before = pov(evals[i]);
    const after = pov(evals[i + 1]);
    const loss = Math.max(0, before - after);
    const uci = mv.from + mv.to + (mv.promotion || '');
    const best = evals[i].best;
    const isBest = uci === best;
    let cls;
    if (inBook && i < 24 && isBook(mv.after) && loss < 5) cls = 'book';
    else {
      inBook = false;
      if (isBest || loss < 1) {
        cls = 'best';
        const second = evals[i].lines?.[1];
        const gap = second ? before - pov(second) : 0;
        if (isBest && loss < 2 && isSacrifice(mv) && after > 45 && before < 97) cls = 'brilliant';
        else if (isBest && second && gap > 18 && before < 90 && after > 35) cls = 'great';
        else if (!isBest && loss >= 0.3) cls = 'excellent';
      } else if (loss < 2.5) cls = 'excellent';
      else if (loss < 6) cls = 'good';
      else if (loss < 12) cls = 'inaccuracy';
      else if (loss < 22) cls = 'mistake';
      else cls = 'blunder';
      const prev = moves[i - 1];
      if (prev && ['mistake', 'blunder'].includes(prev.cls) && ['inaccuracy', 'mistake', 'blunder'].includes(cls) && after < 70) cls = 'miss';
    }
    const a = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
    acc[me].push(cls === 'book' ? 100 : a);
    counts[me][cls] = (counts[me][cls] || 0) + 1;
    moves.push({ cls, loss, best, before, after });
  }
  const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const harm = (xs) => (xs.length ? xs.length / xs.reduce((s, x) => s + 1 / Math.max(x, 5), 0) : 0);
  const accuracy = { w: Math.round(((mean(acc.w) + harm(acc.w)) / 2) * 10) / 10, b: Math.round(((mean(acc.b) + harm(acc.b)) / 2) * 10) / 10 };
  return { done: true, evals, moves, accuracy, counts };
}

function renderReviewSide() {
  const rv = A.review;
  if (!rv) return;
  const g = A.game || {};
  const ply = A.variation ? null : A.ply;
  const order = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
  const table = order.map((k) => `<div class="rv-row"><span class="n">${rv.counts.w[k] || 0}</span><span class="lbl"><i class="cls-icon c-${k}">${CLS[k].icon}</i>${CLS[k].label}</span><span class="n">${rv.counts.b[k] || 0}</span></div>`).join('');
  let coach;
  if (ply && rv.moves[ply - 1]) {
    const m = rv.moves[ply - 1];
    const mv = A.moves[ply - 1];
    const info = CLS[m.cls];
    let bestSan = '';
    if (m.best && !['best', 'brilliant', 'great', 'book'].includes(m.cls)) {
      try { bestSan = new Chess(A.fens[ply - 1]).move(uciToMove(m.best)).san; } catch { /* ignore */ }
    }
    const phrase = {
      brilliant: 'is brilliant!', great: 'is a great move — the only good option.', best: 'is the best move.', excellent: 'is excellent.',
      good: 'is good.', book: 'is a book move.', inaccuracy: 'is an inaccuracy.', mistake: 'is a mistake.', miss: 'is a miss — you had a chance to punish your opponent.', blunder: 'is a blunder.',
    }[m.cls];
    const e = rv.evals[ply];
    coach = `<div class="coach c-${m.cls}"><div class="coach-icon">${info.icon}</div><div><b>${esc(mv.san)}</b> ${phrase}${bestSan ? `<div class="muted small">Best was <b>${esc(bestSan)}</b></div>` : ''}</div><span class="coach-eval">${e.over || fmtScore(e)}</span></div>`;
  } else {
    coach = `<div class="coach"><div class="coach-icon">⭐</div><div>Step through the moves to see how each one was rated. Press <b>Next</b> or use ← →.</div></div>`;
  }
  $('rv-body').innerHTML = `
    ${coach}
    <div class="rv-graph" id="rv-graph">${graphSvg(rv, ply)}</div>
    <div class="rv-acc">
      <div class="accbox w"><small>${esc(g.white?.name || 'White')}</small><b>${rv.accuracy.w}</b><span>Accuracy</span></div>
      <div class="accbox b"><small>${esc(g.black?.name || 'Black')}</small><b>${rv.accuracy.b}</b><span>Accuracy</span></div>
    </div>
    <div class="rv-table">${table}</div>
    <div class="row"><button class="btn" id="rv-prev">◀ Prev</button><button class="btn primary grow" id="rv-next">Next ▶</button></div>`;
  $('rv-prev').onclick = () => goto(curPly() - 1);
  $('rv-next').onclick = () => goto(curPly() + 1);
  const svg = $('rv-graph').querySelector('svg');
  svg.onclick = (e) => {
    const r = svg.getBoundingClientRect();
    goto(Math.round(((e.clientX - r.left) / r.width) * (rv.evals.length - 1)));
  };
}

function graphSvg(rv, ply) {
  const n = rv.evals.length;
  const W = 300, H = 70;
  const pts = rv.evals.map((e, i) => [(i / Math.max(1, n - 1)) * W, H - (winPct(e) / 100) * H]);
  const area = `M0,${H} ` + pts.map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + ` L${W},${H} Z`;
  const dots = rv.moves.map((m, i) => (['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(m.cls) ? `<circle cx="${pts[i + 1][0]}" cy="${pts[i + 1][1]}" r="2.6" fill="${CLS[m.cls].color}"/>` : '')).join('');
  const cx = ply != null ? (ply / Math.max(1, n - 1)) * W : -10;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><rect width="${W}" height="${H}" fill="#403d39"/><path d="${area}" fill="#f2f2f2"/><line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#888" stroke-width=".5"/><line x1="${cx}" y1="0" x2="${cx}" y2="${H}" stroke="#81b64c" stroke-width="1.5"/>${dots}</svg>`;
}
