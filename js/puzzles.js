// Rated puzzles and Puzzle Rush. Puzzles: Lichess puzzle database (CC0).
import { Chess } from '../vendor/chess.js';
import { Board, destsOf, checkSquare } from './board.js';
import { play, playMove } from './sound.js';
import { profile, saveProfile, eloUpdate } from './store.js';
import { $, esc, toast, fmtClock } from './ui.js';
import { uciToMove } from './engine.js';

let DB = null;
let board = null;
const P = {
  mode: 'rated', puzzle: null, chess: null, solution: [], step: 0, color: 'w',
  failed: false, done: false, history: [], busy: false,
  rush: null, // {score, strikes, end, level, results:[]}
};

const THEME_NAMES = {
  mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', mateIn4: 'Mate in 4', mate: 'Checkmate', fork: 'Fork', pin: 'Pin',
  skewer: 'Skewer', hangingPiece: 'Hanging piece', discoveredAttack: 'Discovered attack', sacrifice: 'Sacrifice', endgame: 'Endgame',
  middlegame: 'Middlegame', opening: 'Opening', crushing: 'Crushing', advantage: 'Advantage', deflection: 'Deflection', attraction: 'Attraction',
  backRankMate: 'Back rank mate', promotion: 'Promotion', advancedPawn: 'Advanced pawn', trappedPiece: 'Trapped piece', short: 'Short',
  long: 'Long', veryLong: 'Very long', oneMove: 'One move', defensiveMove: 'Defensive move', quietMove: 'Quiet move', kingsideAttack: 'Kingside attack',
  queensideAttack: 'Queenside attack', exposedKing: 'Exposed king', doubleCheck: 'Double check', intermezzo: 'Intermezzo', clearance: 'Clearance',
  interference: 'Interference', xRayAttack: 'X-ray attack', zugzwang: 'Zugzwang', smotheredMate: 'Smothered mate', capturingDefender: 'Capturing defender',
  rookEndgame: 'Rook endgame', pawnEndgame: 'Pawn endgame', queenEndgame: 'Queen endgame', bishopEndgame: 'Bishop endgame', knightEndgame: 'Knight endgame',
  equality: 'Equality', master: 'Master game', enPassant: 'En passant', castling: 'Castling', underPromotion: 'Underpromotion',
};

async function loadDB() {
  if (!DB) DB = await fetch('data/puzzles.json').then((r) => r.json());
  return DB;
}

export function initPuzzles() {
  board = new Board($('pz-board'), { onMove: userMove });
  $('pz-tabs').querySelectorAll('button').forEach((b) => (b.onclick = () => { location.hash = b.dataset.mode === 'rush' ? '#/puzzles/rush' : '#/puzzles'; }));
  setInterval(rushTick, 100);
}

export async function showPuzzles(mode = 'rated') {
  await loadDB();
  $('pz-tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  board.refresh();
  if (mode === 'rush') {
    if (P.mode !== 'rush' || !P.rush) { P.mode = 'rush'; rushIntro(); }
  } else if (P.mode !== 'rated' || !P.puzzle) {
    P.mode = 'rated';
    P.rush = null;
    nextRated();
  }
}

/* ---------- picking ---------- */
function pickNear(rating, spread = 100) {
  const seen = new Set(profile.seenPuzzles);
  let pool = DB.filter((p) => Math.abs(p[3] - rating) <= spread && !seen.has(p[0]));
  if (pool.length < 5) pool = DB.filter((p) => Math.abs(p[3] - rating) <= spread * 3);
  if (!pool.length) pool = DB;
  return pool[Math.floor(Math.random() * pool.length)];
}

function nextRated() {
  load(pickNear(profile.puzzleRating));
}

/* ---------- loading & flow ---------- */
function load(p) {
  P.puzzle = { id: p[0], fen: p[1], moves: p[2].split(' '), rating: p[3], themes: p[4].split(' ') };
  P.chess = new Chess(P.puzzle.fen);
  P.solution = P.puzzle.moves.map(uciToMove);
  P.step = 0;
  P.failed = false;
  P.done = false;
  P.hintLevel = 0;
  P.color = P.chess.turn() === 'w' ? 'b' : 'w';
  P.lastMove = null;
  board.setOrientation(P.color);
  board.setAutoArrows([]);
  board.clearShapes();
  board.cancelPremove();
  $('pz-over').classList.add('hidden');
  render();
  renderSide();
  P.busy = true;
  setTimeout(() => { P.busy = false; oppMove(); }, 600);
  if (!profile.seenPuzzles.includes(p[0])) { profile.seenPuzzles.push(p[0]); profile.seenPuzzles = profile.seenPuzzles.slice(-1500); saveProfile(); }
}

function oppMove() {
  const m = P.solution[P.step];
  if (!m) return;
  const mv = P.chess.move(m);
  P.lastMove = [mv.from, mv.to];
  P.step++;
  playMove(mv, P.chess, false);
  render();
  renderSide();
}

async function userMove(from, to) {
  if (P.busy || P.done) return;
  const legal = P.chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!legal.length) return render();
  let promotion;
  if (legal.some((m) => m.promotion)) {
    promotion = await board.askPromotion(P.chess.turn(), to);
    if (!promotion) return render();
  }
  const expected = P.solution[P.step];
  const mv = P.chess.move({ from, to, promotion });
  P.lastMove = [mv.from, mv.to];
  const correct = (expected.from === mv.from && expected.to === mv.to && (expected.promotion || undefined) === (mv.promotion || undefined)) || P.chess.isCheckmate();
  playMove(mv, P.chess, true);
  board.setAutoArrows([]);
  if (!correct) {
    render();
    board.setBadge({ sq: mv.to, cls: 'blunder', icon: '✕' });
    play('wrong');
    fail();
    return;
  }
  P.step++;
  board.setBadge({ sq: mv.to, cls: 'best', icon: '✓' });
  if (P.step >= P.solution.length || P.chess.isCheckmate()) { render(); solved(); return; }
  play('correct');
  P.busy = true;
  render();
  renderSide();
  setTimeout(() => { P.busy = false; board.setBadge(null); oppMove(); }, 450);
}

function fail() {
  const first = !P.failed;
  P.failed = true;
  if (P.mode === 'rush') {
    P.rush.strikes++;
    P.rush.results.push({ ok: false, rating: P.puzzle.rating, id: P.puzzle.id });
    P.done = true;
    renderSide();
    if (P.rush.strikes >= 3) setTimeout(rushEnd, 600);
    else setTimeout(rushNext, 700);
    return;
  }
  if (first) {
    const before = profile.puzzleRating;
    profile.puzzleRating = Math.max(100, eloUpdate(before, P.puzzle.rating, 0, 24));
    profile.puzzleCount++;
    profile.puzzleStreak = 0;
    P.delta = profile.puzzleRating - before;
    P.history.push(false);
    saveProfile();
  }
  P.done = true;
  render();
  renderSide();
}

function solved() {
  P.done = true;
  play('win');
  if (P.mode === 'rush') {
    P.rush.score++;
    P.rush.results.push({ ok: true, rating: P.puzzle.rating, id: P.puzzle.id });
    renderSide();
    setTimeout(rushNext, 500);
    return;
  }
  if (!P.failed) {
    const before = profile.puzzleRating;
    profile.puzzleRating = eloUpdate(before, P.puzzle.rating, 1, 24);
    profile.puzzleCount++;
    profile.puzzleSolved++;
    profile.puzzleStreak++;
    P.delta = profile.puzzleRating - before;
    P.history.push(true);
    saveProfile();
  }
  renderSide();
}

function retry() {
  // rewind to just after the opponent's setup move
  const c = new Chess(P.puzzle.fen);
  c.move(P.solution[0]);
  P.chess = c;
  P.step = 1;
  P.done = false;
  P.lastMove = [P.solution[0].from, P.solution[0].to];
  board.setBadge(null);
  render();
  renderSide();
}

async function showSolution() {
  if (!P.failed && !P.done) fail();
  retry();
  P.done = true;
  P.busy = true;
  for (let i = P.step; i < P.solution.length; i++) {
    await new Promise((r) => setTimeout(r, 650));
    const mv = P.chess.move(P.solution[i]);
    P.lastMove = [mv.from, mv.to];
    playMove(mv, P.chess, i % 2 === 1);
    render();
  }
  P.busy = false;
  renderSide();
}

function hint() {
  const m = P.solution[P.step];
  if (!m || P.done) return;
  P.hintLevel++;
  if (P.hintLevel === 1) { board.clearShapes(); board.userShapes.circles = [{ sq: m.from, color: 'blue' }]; board.renderHighlights(); }
  else board.setAutoArrows([{ from: m.from, to: m.to, color: 'blue' }]);
  if (P.mode === 'rated' && !P.failed) { P.failed = true; P.hinted = true; fail(); P.done = false; render(); renderSide(); }
}

/* ---------- rendering ---------- */
function render() {
  const myTurn = !P.done && !P.busy && P.chess.turn() === P.color;
  board.set({
    fen: P.chess.fen(), lastMove: P.lastMove, check: checkSquare(P.chess), turnColor: P.chess.turn(),
    movableColor: P.done ? null : P.color, dests: myTurn ? destsOf(P.chess) : new Map(), premovable: false,
  });
  const colorName = P.color === 'w' ? 'White' : 'Black';
  let msg, cls = '';
  if (P.mode === 'rush' && P.rush && !P.rush.running) msg = 'Puzzle Rush';
  else if (P.done && !P.failed) { msg = '✓ Solved!'; cls = 'ok'; }
  else if (P.done && P.failed) { msg = '✕ Incorrect'; cls = 'bad'; }
  else if (P.busy) msg = 'Correct! Keep going…';
  else msg = `Your turn — find the best move for ${colorName}`;
  $('pz-top').innerHTML = `<div class="pz-banner ${cls}"><span class="to-move ${P.color}"></span>${msg}</div>`;
}

function renderSide() {
  const el = $('pz-side');
  if (P.mode === 'rush') return renderRushSide();
  const p = P.puzzle;
  const hist = P.history.slice(-12).map((ok) => `<span class="hdot ${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✕'}</span>`).join('');
  const themes = p.themes.filter((t) => THEME_NAMES[t]).map((t) => `<span class="chip static">${THEME_NAMES[t]}</span>`).join('');
  let status;
  if (P.done && !P.failed) status = `<div class="pz-result ok"><b>🎉 Solved!</b>${P.delta != null && !P.hinted ? `<span class="up">+${P.delta}</span>` : ''}</div>`;
  else if (P.done || P.failed) status = `<div class="pz-result bad"><b>${P.hinted ? '💡 Hint used' : '✕ Incorrect'}</b>${P.delta != null ? `<span class="down">${P.delta}</span>` : ''}</div>`;
  else status = `<div class="pz-result"><span class="to-move ${P.color}"></span><b>${P.color === 'w' ? 'White' : 'Black'} to move</b></div>`;
  el.innerHTML = `
    <div class="pz-rating"><div><small>Puzzle rating</small><b>${profile.puzzleRating}</b></div>
      <div><small>Solved</small><b>${profile.puzzleSolved}/${profile.puzzleCount}</b></div>
      <div><small>Streak</small><b>🔥 ${profile.puzzleStreak}</b></div></div>
    ${status}
    <div class="pz-info"><span>Puzzle #${esc(p.id)}</span><span>Rating: <b>${P.done ? p.rating : '?'}</b></span></div>
    ${P.done ? `<div class="chips">${themes}</div>` : ''}
    <div class="pz-btns">
      ${!P.done ? '<button class="btn" id="pz-hint">💡 Hint</button><button class="btn" id="pz-sol">👁 Solution</button>' : ''}
      ${P.done && P.failed ? '<button class="btn" id="pz-retry">↻ Retry</button><button class="btn" id="pz-sol">👁 Solution</button>' : ''}
      <button class="btn ${P.done ? 'primary' : ''}" id="pz-next">Next Puzzle ➜</button>
    </div>
    <div class="pz-hist">${hist}</div>
    <p class="muted small">Puzzles from the Lichess open database (CC0).</p>`;
  $('pz-hint')?.addEventListener('click', hint);
  $('pz-sol')?.addEventListener('click', showSolution);
  $('pz-retry')?.addEventListener('click', retry);
  $('pz-next').onclick = () => { P.delta = null; P.hinted = false; nextRated(); };
}

/* ---------- Puzzle Rush ---------- */
function rushIntro() {
  P.rush = { running: false, score: 0, strikes: 0, results: [] };
  P.puzzle = null;
  P.chess = new Chess();
  P.done = true;
  P.lastMove = null;
  board.setOrientation('w');
  render();
  $('pz-side').innerHTML = `
    <div class="rush-intro">
      <div class="rush-icon">⏱️</div>
      <h2>Puzzle Rush</h2>
      <p>Solve as many puzzles as you can in <b>3 minutes</b>. Puzzles get harder as you go. Three mistakes and you're out!</p>
      <div class="pz-rating"><div><small>Best score</small><b>🏆 ${profile.rushBest}</b></div></div>
      <button class="btn primary xl" id="rush-start">Start</button>
    </div>`;
  $('rush-start').onclick = rushStart;
}
function rushStart() {
  P.rush = { running: true, score: 0, strikes: 0, results: [], end: performance.now() + 180000, level: 500 };
  play('start');
  rushNext();
}
function rushNext() {
  if (!P.rush?.running) return;
  P.rush.level = 450 + P.rush.results.length * 55 + Math.random() * 80;
  load(pickNear(P.rush.level, 60));
}
function rushTick() {
  if (!P.rush?.running || P.mode !== 'rush') return;
  const left = P.rush.end - performance.now();
  const t = document.getElementById('rush-time');
  if (t) { t.textContent = fmtClock(left); t.classList.toggle('low', left < 20000); }
  if (left <= 0) rushEnd();
}
function rushEnd() {
  if (!P.rush?.running) return;
  P.rush.running = false;
  P.done = true;
  const best = P.rush.score > profile.rushBest;
  if (best) { profile.rushBest = P.rush.score; saveProfile(); }
  play('end');
  render();
  const r = P.rush;
  $('pz-side').innerHTML = `
    <div class="rush-intro">
      <div class="rush-icon">${best ? '🏆' : '⏱️'}</div>
      <h2>${best ? 'New personal best!' : 'Time\'s up!'}</h2>
      <div class="rush-score">${r.score}</div>
      <p class="muted">Best: ${profile.rushBest}</p>
      <div class="rush-grid">${r.results.map((x) => `<span class="hdot ${x.ok ? 'ok' : 'bad'}" title="${x.rating}">${x.ok ? '✓' : '✕'}</span>`).join('')}</div>
      <button class="btn primary xl" id="rush-again">Play Again</button>
    </div>`;
  $('rush-again').onclick = rushStart;
}
function renderRushSide() {
  const r = P.rush;
  if (!r || !r.running) return;
  $('pz-side').innerHTML = `
    <div class="rush-live">
      <div class="rush-time" id="rush-time">${fmtClock(r.end - performance.now())}</div>
      <div class="rush-score">${r.score}</div>
      <div class="strikes">${[0, 1, 2].map((i) => `<span class="${i < r.strikes ? 'x' : ''}">✕</span>`).join('')}</div>
      <div class="rush-grid">${r.results.map((x) => `<span class="hdot ${x.ok ? 'ok' : 'bad'}">${x.ok ? '✓' : '✕'}</span>`).join('')}</div>
      <button class="btn sm" id="rush-quit">End run</button>
    </div>`;
  $('rush-quit').onclick = rushEnd;
}

export function leavePuzzles() { /* keep state so users can come back */ }
