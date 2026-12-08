// Game controller: bots, pass & play, and peer-to-peer games with friends.
import { Chess } from '../vendor/chess.js';
import { Board, destsOf, checkSquare } from './board.js';
import { play, playMove } from './sound.js';
import { settings, profile, saveProfile, myName, saveGame, uid, eloUpdate } from './store.js';
import { $, esc, toast, modal, closeModal, confirmBox, playerBar, material, moveList, tabs, openingFor } from './ui.js';
import { BOTS, botById, botMove } from './bots.js';
import { engine, uciToMove } from './engine.js';

const PEER_PREFIX = 'knightclub-';
const opp = (c) => (c === 'w' ? 'b' : 'w');
const QUICK_CHAT = ['Hi! 👋', 'Good luck!', 'Have fun!', 'Nice move!', 'Oops 😅', 'Thanks!', 'Good game!', 'Rematch?'];

let board = null;
let showTab = null;

export const G = {
  active: false,
  mode: null, // 'bot' | 'local' | 'online'
  chess: new Chess(),
  fens: [],
  moves: [], // verbose
  myColor: 'w',
  viewPly: null,
  clocks: null,
  inc: 0,
  base: 0,
  lastTick: 0,
  result: null,
  players: { w: {}, b: {} },
  bot: null,
  assist: true,
  botThinking: false,
  id: null,
  opening: null,
  // online
  role: null, peer: null, conn: null, connected: false, gameId: null, hostColor: 'w',
  oppName: null, oppAvatar: null, offerIn: null, offerOut: null, unread: 0,
};

/* ---------------------------------------------------------------- setup */
export function initPlay() {
  board = new Board($('game-board'), { onMove: userMove, onPremoveCancel: () => {} });
  showTab = tabs($('game-tabs'), (t) => { if (t === 'chat') { G.unread = 0; $('chat-dot').classList.add('hidden'); } });
  $('game-eval').classList.add('hidden');

  $('g-first').onclick = () => goto(0);
  $('g-prev').onclick = () => goto((G.viewPly ?? G.moves.length) - 1);
  $('g-next').onclick = () => goto((G.viewPly ?? G.moves.length) + 1);
  $('g-last').onclick = () => goto(G.moves.length);
  $('g-flip').onclick = () => { board.flip(); renderBars(); };
  $('g-resign').onclick = resign;
  $('g-draw').onclick = offerDraw;
  $('g-undo').onclick = takeback;
  $('g-abort').onclick = abort;
  $('g-hint').onclick = hint;
  $('g-offer-yes').onclick = () => answerOffer(true);
  $('g-offer-no').onclick = () => answerOffer(false);
  $('btn-copy').onclick = copyInvite;
  $('btn-copy-code').onclick = () => copyText($('invite-code').textContent, 'Room code copied');
  $('btn-share').onclick = async () => {
    try { await navigator.share({ title: 'Play chess with me!', text: 'Join my chess game on Knight Club', url: $('invite-link').value }); }
    catch { copyInvite(); }
  };
  $('quick-chat').innerHTML = QUICK_CHAT.map((q) => `<button class="chip">${q}</button>`).join('');
  $('quick-chat').querySelectorAll('button').forEach((b) => (b.onclick = () => sendChat(b.textContent)));
  $('chat-form').onsubmit = (e) => { e.preventDefault(); sendChat($('chat-input').value.trim()); $('chat-input').value = ''; };

  document.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('on-game') || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') $('g-prev').click();
    else if (e.key === 'ArrowRight') $('g-next').click();
    else if (e.key === 'ArrowUp') { e.preventDefault(); $('g-first').click(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); $('g-last').click(); }
    else if (e.key === 'f') $('g-flip').click();
  });

  setInterval(clockLoop, 100);
  window.addEventListener('beforeunload', (e) => {
    if (G.active && !G.result && G.mode === 'online' && G.moves.length) { e.preventDefault(); e.returnValue = ''; }
  });
}

function resetGame({ mode, myColor = 'w', time = 0, inc = 0 }) {
  closeOverlay();
  G.active = true;
  G.mode = mode;
  G.chess = new Chess();
  G.fens = [G.chess.fen()];
  G.moves = [];
  G.myColor = myColor;
  G.viewPly = null;
  G.base = time;
  G.inc = inc * 1000;
  G.clocks = time ? { w: time * 60000, b: time * 60000 } : null;
  G.lastTick = performance.now();
  G.result = null;
  G.botThinking = false;
  G.offerIn = G.offerOut = null;
  G.id = uid();
  G.opening = null;
  G.lowWarned = false;
  board.cancelPremove();
  board.clearShapes();
  board.setAutoArrows([]);
  board.setOrientation(mode === 'local' ? 'w' : myColor);
  $('g-offer').classList.add('hidden');
  $('chat-log').innerHTML = '';
  $('g-opening').textContent = '';
}

export function startBot(botId, color, assist = true) {
  const bot = botById(botId);
  if (color === 'random') color = Math.random() < 0.5 ? 'w' : 'b';
  resetGame({ mode: 'bot', myColor: color });
  G.bot = bot;
  G.assist = assist;
  G.players[color] = { name: myName(), avatar: profile.avatar, rating: profile.botRating };
  G.players[opp(color)] = { name: bot.name, avatar: bot.avatar, rating: bot.rating, bot: true };
  setupChrome();
  botSay(bot.lines.hi);
  play('start');
  update();
  if (color === 'b') scheduleBot();
  engine.init().catch(() => {});
}

export function startLocal() {
  resetGame({ mode: 'local', myColor: 'w' });
  G.players = { w: { name: 'White', avatar: '♔' }, b: { name: 'Black', avatar: '♚' } };
  setupChrome();
  play('start');
  update();
}

function setupChrome() {
  const online = G.mode === 'online';
  $('invite-box').classList.toggle('hidden', !(online && G.role === 'host' && !G.connected && !G.moves.length));
  $('tab-chat-btn').classList.toggle('hidden', G.mode === 'local');
  $('g-hint').classList.toggle('hidden', !(G.mode === 'bot' && G.assist) && G.mode !== 'local');
  $('g-undo').classList.toggle('hidden', G.mode === 'bot' && !G.assist);
  $('g-draw').classList.toggle('hidden', G.mode !== 'online');
  $('g-conn').classList.toggle('hidden', !online);
  $('quick-chat').classList.toggle('hidden', !online);
  $('chat-form').classList.toggle('hidden', !online);
  showTab('moves');
  renderInfo();
}

/* ---------------------------------------------------------------- moves */
async function userMove(from, to) {
  const legal = G.chess.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!legal.length) { play('illegal'); update(); return; }
  let promotion;
  if (legal.some((m) => m.promotion)) {
    promotion = await board.askPromotion(G.chess.turn(), to);
    if (!promotion) { update(); return; }
  }
  applyMove({ from, to, promotion }, true);
}

function applyMove(m, mine, { remote = false, clocks = null } = {}) {
  if (G.result) return false;
  const mover = G.chess.turn();
  tickClock();
  let mv;
  try { mv = G.chess.move(m); } catch { return false; }
  G.moves.push(mv);
  G.fens.push(G.chess.fen());
  if (G.clocks) {
    if (G.moves.length > 2) G.clocks[mover] += G.inc;
    if (clocks) G.clocks = { ...clocks };
    G.lastTick = performance.now();
  }
  G.viewPly = null;
  board.setAutoArrows([]);
  if (G.offerIn === 'draw') { G.offerIn = null; $('g-offer').classList.add('hidden'); }
  if (G.offerOut === 'draw') G.offerOut = null;
  if (G.mode === 'online' && !remote) send({ type: 'move', move: { from: mv.from, to: mv.to, promotion: mv.promotion }, clocks: G.clocks });
  if (G.mode === 'online' && G.role === 'host') saveHost();
  if (G.mode === 'online' && G.moves.length === 1) $('invite-box').classList.add('hidden');
  playMove(mv, G.chess, G.mode === 'local' ? true : mine);
  if (G.mode === 'local' && settings.flipLocal) board.setOrientation(G.chess.turn());
  checkOver();
  update();
  updateOpening();
  if (!G.result) {
    if (G.mode === 'bot' && G.chess.turn() !== G.myColor) scheduleBot();
    else tryPremove();
  }
  return true;
}

function tryPremove() {
  const pm = board.premove;
  if (!pm || G.chess.turn() !== G.myColor) return;
  board.cancelPremove();
  const legal = G.chess.moves({ square: pm.from, verbose: true }).filter((m) => m.to === pm.to);
  if (!legal.length) { update(); return; }
  const promotion = legal.some((m) => m.promotion) ? 'q' : undefined;
  setTimeout(() => applyMove({ from: pm.from, to: pm.to, promotion }, true), 30);
}

async function updateOpening() {
  const { opening } = await openingFor(G.fens.slice(1, 30));
  if (opening) { G.opening = opening; $('g-opening').innerHTML = `<b>${esc(opening.eco)}</b> ${esc(opening.name)}`; }
}

function scheduleBot() {
  if (G.mode !== 'bot' || G.result) return;
  G.botThinking = true;
  update();
  const myGame = G.id;
  const started = performance.now();
  const fen = G.chess.fen();
  botMove(G.bot, new Chess(fen)).then((m) => {
    const wait = Math.max(0, (G.bot.rating < 1000 ? 700 : 400) + Math.random() * 500 - (performance.now() - started));
    setTimeout(() => {
      if (G.id !== myGame || G.result || G.chess.fen() !== fen) return;
      G.botThinking = false;
      if (m) applyMove(m, false);
      if (!G.result && Math.random() < 0.08) botSay(G.bot.lines.move[Math.floor(Math.random() * G.bot.lines.move.length)]);
    }, wait);
  });
}

function botSay(text) { chatLine(G.bot.name, text, G.bot.avatar); }

function checkOver() {
  const c = G.chess;
  if (!c.isGameOver()) return;
  if (c.isCheckmate()) endGame(opp(c.turn()), 'checkmate');
  else if (c.isStalemate()) endGame(null, 'stalemate');
  else if (c.isThreefoldRepetition()) endGame(null, 'repetition');
  else if (c.isInsufficientMaterial()) endGame(null, 'insufficient material');
  else endGame(null, '50-move rule');
}

function endGame(winner, reason, { aborted = false } = {}) {
  if (G.result) return;
  tickClock();
  G.result = { winner, reason, aborted };
  G.botThinking = false;
  board.cancelPremove();
  if (G.mode === 'online' && G.role === 'host') saveHost();
  const won = G.mode !== 'local' && winner === G.myColor;
  play(won ? 'win' : 'end');

  let ratingDelta = null;
  if (G.mode === 'bot' && !aborted) {
    const score = winner === null ? 0.5 : winner === G.myColor ? 1 : 0;
    const before = profile.botRating;
    profile.botRating = Math.max(100, eloUpdate(before, G.bot.rating, score, 40));
    ratingDelta = profile.botRating - before;
    saveProfile();
    botSay(score === 1 ? G.bot.lines.lose : score === 0 ? G.bot.lines.win : 'A draw! Good game.');
  }
  if (!aborted && G.moves.length) archive();
  update();
  setTimeout(() => showOverlay(ratingDelta), 450);
}

function resultStr() {
  if (!G.result) return '*';
  return G.result.winner === null ? '1/2-1/2' : G.result.winner === 'w' ? '1-0' : '0-1';
}

function pgnOf() {
  const c = new Chess();
  c.setHeader('Event', G.mode === 'bot' ? `vs ${G.bot.name}` : G.mode === 'online' ? 'Friendly game' : 'Pass & play');
  c.setHeader('Site', 'Knight Club');
  c.setHeader('Date', new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
  c.setHeader('White', G.players.w.name || 'White');
  c.setHeader('Black', G.players.b.name || 'Black');
  c.setHeader('Result', resultStr());
  if (G.base) c.setHeader('TimeControl', `${G.base * 60}+${G.inc / 1000}`);
  for (const m of G.moves) c.move(m);
  return c.pgn();
}

function archive() {
  saveGame({
    id: G.id, date: Date.now(), mode: G.mode, myColor: G.mode === 'local' ? null : G.myColor,
    white: G.players.w, black: G.players.b, result: resultStr(), reason: G.result.reason,
    winner: G.result.winner, tc: G.base ? `${G.base}+${G.inc / 1000}` : null, pgn: pgnOf(),
    plies: G.moves.length, opening: G.opening, bot: G.bot?.id,
  });
}

/* ---------------------------------------------------------------- overlay */
function headline() {
  const r = G.result;
  if (r.aborted) return 'Game Aborted';
  if (r.winner === null) return 'Draw';
  if (G.mode === 'local') return `${r.winner === 'w' ? 'White' : 'Black'} Won`;
  return r.winner === G.myColor ? 'You Won!' : `${G.players[r.winner].name} Won`;
}
function reasonText() {
  const r = G.result;
  if (r.aborted) return '';
  const map = { checkmate: 'by checkmate', resignation: 'by resignation', timeout: 'on time', agreement: 'by agreement', stalemate: 'by stalemate', repetition: 'by repetition', 'insufficient material': 'by insufficient material', '50-move rule': 'by 50-move rule', abandoned: 'by abandonment' };
  return map[r.reason] || r.reason;
}

function showOverlay(ratingDelta) {
  if (!G.result) return;
  const el = $('game-over');
  const w = G.players.w, b = G.players.b;
  const winCls = (c) => (G.result.winner === c ? 'winner' : '');
  el.innerHTML = `<div class="go-card">
      <button class="go-x" data-x>✕</button>
      <div class="go-head ${G.result.winner && G.mode !== 'local' ? (G.result.winner === G.myColor ? 'won' : 'lost') : ''}">
        <div class="go-trophy">${G.result.winner === null ? '🤝' : G.mode !== 'local' && G.result.winner !== G.myColor ? '🏳️' : '🏆'}</div>
        <h2>${headline()}</h2><p>${reasonText()}</p>
      </div>
      <div class="go-players">
        <div class="go-p ${winCls('w')}"><div class="avatar aw">${w.avatar || '♔'}</div><span>${esc(w.name)}</span></div>
        <div class="go-score">${G.result.aborted ? '–' : resultStr().replace('1/2', '½').replace('1/2', '½')}</div>
        <div class="go-p ${winCls('b')}"><div class="avatar ab">${b.avatar || '♚'}</div><span>${esc(b.name)}</span></div>
      </div>
      ${ratingDelta != null ? `<div class="go-rating">Bot rating <b>${profile.botRating}</b> <span class="${ratingDelta >= 0 ? 'up' : 'down'}">${ratingDelta >= 0 ? '+' : ''}${ratingDelta}</span></div>` : ''}
      ${!G.result.aborted && G.moves.length >= 2 ? '<button class="btn primary xl" data-review>⭐ Game Review</button>' : ''}
      <div class="row">
        ${G.mode !== 'local' ? '<button class="btn" data-rematch>Rematch</button>' : '<button class="btn" data-again>Play Again</button>'}
        <button class="btn" data-new>New Game</button>
      </div>
    </div>`;
  el.classList.remove('hidden');
  el.querySelector('[data-x]').onclick = closeOverlay;
  el.querySelector('[data-review]')?.addEventListener('click', () => { location.hash = `#/review/${G.id}`; });
  el.querySelector('[data-new]').onclick = () => { location.hash = G.mode === 'bot' ? '#/bots' : '#/play'; };
  el.querySelector('[data-again]')?.addEventListener('click', startLocal);
  el.querySelector('[data-rematch]')?.addEventListener('click', rematch);
}
function closeOverlay() { $('game-over').classList.add('hidden'); }

/* ---------------------------------------------------------------- render */
function displayed() {
  const ply = G.viewPly ?? G.moves.length;
  return { ply, fen: G.fens[ply], last: ply ? G.moves[ply - 1] : null };
}

export function update() {
  if (!board) return;
  const { ply, fen, last } = displayed();
  const live = G.viewPly === null;
  const pos = live ? G.chess : new Chess(fen);
  let movable = null;
  if (live && !G.result) {
    if (G.mode === 'local') movable = 'both';
    else if (G.mode === 'bot') movable = G.myColor;
    else if (G.mode === 'online' && G.connected) movable = G.myColor;
  }
  const myTurn = movable === 'both' || (movable && G.chess.turn() === movable && !G.botThinking);
  board.set({
    fen, lastMove: last ? [last.from, last.to] : null, check: checkSquare(pos),
    turnColor: pos.turn(), movableColor: movable, dests: myTurn ? destsOf(G.chess) : new Map(),
    premovable: G.mode !== 'local',
  });
  renderBars(pos);
  moveList($('g-moves'), G.moves.map((m) => ({ san: m.san })), ply, goto);
  renderStatus();
  renderButtons();
}

function renderBars(pos) {
  pos = pos || (G.viewPly === null ? G.chess : new Chess(G.fens[G.viewPly]));
  const mat = material(pos);
  const top = opp(board.orientation), bottom = board.orientation;
  for (const [el, c] of [[$('g-top'), top], [$('g-bottom'), bottom]]) {
    const p = G.players[c] || {};
    const running = clockRunning() && G.chess.turn() === c;
    let online;
    if (G.mode === 'online') online = c === G.myColor ? true : G.connected;
    playerBar(el, {
      name: p.name || '…', rating: p.rating, avatar: p.avatar, color: c,
      captured: mat.captured(c), adv: c === 'w' ? mat.diff : -mat.diff,
      clock: G.clocks ? G.clocks[c] : null, clockActive: running, clockLow: G.clocks && G.clocks[c] < 20000,
      thinking: G.botThinking && p.bot, online,
      flag: G.result && G.result.winner === c ? '🏆' : '',
    });
  }
}

function renderStatus() {
  let t = '';
  const c = G.chess;
  if (G.result) t = `${headline()} ${reasonText()}`;
  else if (G.mode === 'online' && !G.connected) t = G.role === 'host' && !G.moves.length ? 'Waiting for your friend to join…' : 'Waiting for opponent to reconnect…';
  else if (G.botThinking) t = `${G.bot.name} is thinking…`;
  else if (G.mode === 'local') t = `${c.turn() === 'w' ? 'White' : 'Black'} to move${c.inCheck() ? ' — Check!' : ''}`;
  else t = c.turn() === G.myColor ? `Your move${c.inCheck() ? ' — you\'re in check!' : ''}` : `Waiting for ${G.players[opp(G.myColor)].name}…`;
  $('g-status').textContent = t;
}

function renderButtons() {
  const over = !!G.result;
  const n = G.moves.length;
  const canAbort = !over && n < 2 && G.mode !== 'local';
  $('g-abort').classList.toggle('hidden', !canAbort);
  $('g-resign').classList.toggle('hidden', canAbort && G.mode !== 'local');
  $('g-resign').disabled = over || (G.mode === 'online' && !G.connected);
  $('g-draw').disabled = over || !G.connected || G.offerOut === 'draw' || n < 2;
  $('g-undo').disabled = (G.mode === 'online' ? (over || !G.connected || !n || G.offerOut === 'takeback') : !n) || G.botThinking;
  $('g-hint').disabled = over || G.botThinking || (G.mode === 'bot' && G.chess.turn() !== G.myColor);
}

function renderInfo() {
  const tc = G.base ? `${G.base} min${G.inc ? ` + ${G.inc / 1000}s` : ''}` : 'Unlimited';
  const mode = { bot: `vs Bot — ${G.bot?.name}`, local: 'Pass & Play', online: 'Online — friend' }[G.mode];
  $('g-info').innerHTML = `
    <div class="kv"><span>Mode</span><b>${esc(mode)}</b></div>
    <div class="kv"><span>Time control</span><b>${tc}</b></div>
    ${G.bot ? `<div class="kv"><span>Bot</span><b>${G.bot.avatar} ${esc(G.bot.name)} (${G.bot.rating})</b></div><p class="muted small">${esc(G.bot.blurb)}</p>` : ''}
    <button class="btn sm" id="g-copy-pgn">Copy PGN</button>
    <p class="muted small">Tip: right-click & drag to draw arrows. Shift/Alt/Ctrl change the color.</p>`;
  $('g-copy-pgn').onclick = async () => { try { await navigator.clipboard.writeText(pgnOf()); toast('PGN copied'); } catch { toast('Copy failed'); } };
}

function goto(ply) {
  ply = Math.max(0, Math.min(G.moves.length, ply));
  G.viewPly = ply === G.moves.length ? null : ply;
  update();
}

/* ---------------------------------------------------------------- clocks */
function clockRunning() { return !!G.clocks && !G.result && G.moves.length >= 2; }
function tickClock() {
  const now = performance.now();
  if (clockRunning()) G.clocks[G.chess.turn()] -= now - G.lastTick;
  G.lastTick = now;
}
function clockLoop() {
  if (!G.active || !G.clocks || G.result) return;
  tickClock();
  const t = G.chess.turn();
  if (G.clocks[t] <= 0 && clockRunning()) {
    G.clocks[t] = 0;
    // In online games only the flagged player's side declares it (their clock is authoritative)
    if (G.mode !== 'online' || t === G.myColor) {
      if (G.mode === 'online') send({ type: 'flag', color: t });
      const winner = insufficientToWin(opp(t)) ? null : opp(t);
      endGame(winner, winner ? 'timeout' : 'insufficient material');
    }
  }
  if (G.mode !== 'local' && t === G.myColor && G.clocks[t] < 10000 && !G.lowWarned && clockRunning()) { G.lowWarned = true; play('lowtime'); }
  if (document.body.classList.contains('on-game')) renderBars();
}
function insufficientToWin(color) {
  const pcs = [];
  for (const row of G.chess.board()) for (const p of row) if (p && p.color === color && p.type !== 'k') pcs.push(p.type);
  return pcs.length === 0 || (pcs.length === 1 && (pcs[0] === 'n' || pcs[0] === 'b'));
}

/* ---------------------------------------------------------------- actions */
async function resign() {
  if (G.result) return;
  if (!(await confirmBox('Are you sure you want to resign?', 'Resign'))) return;
  const loser = G.mode === 'local' ? G.chess.turn() : G.myColor;
  if (G.mode === 'online') send({ type: 'resign' });
  endGame(opp(loser), 'resignation');
}
function abort() {
  if (G.result) return;
  if (G.mode === 'online') send({ type: 'abort' });
  endGame(null, 'aborted', { aborted: true });
}
function offerDraw() {
  if (G.mode !== 'online' || G.result) return;
  G.offerOut = 'draw';
  send({ type: 'offer', kind: 'draw' });
  chatSys('You offered a draw.');
  toast('Draw offer sent');
  renderButtons();
}
function takeback() {
  if (G.mode === 'online') {
    G.offerOut = 'takeback';
    send({ type: 'offer', kind: 'takeback' });
    chatSys('You asked for a takeback.');
    toast('Takeback request sent');
    renderButtons();
    return;
  }
  if (!G.moves.length || G.botThinking) return;
  if (G.result) { G.result = null; closeOverlay(); }
  undoPlies(G.mode === 'bot' ? (G.chess.turn() === G.myColor ? 2 : 1) : 1);
}
function undoPlies(n) {
  for (let i = 0; i < n && G.moves.length; i++) { G.chess.undo(); G.moves.pop(); G.fens.pop(); }
  G.viewPly = null;
  board.setAutoArrows([]);
  if (G.mode === 'local' && settings.flipLocal) board.setOrientation(G.chess.turn());
  update();
}
async function hint() {
  if (G.result) return;
  $('g-hint').disabled = true;
  const res = await engine.analyze(G.chess.fen(), { depth: 14 });
  const m = uciToMove(res?.bestmove);
  if (m) board.setAutoArrows([{ from: m.from, to: m.to, color: 'blue' }]);
  renderButtons();
}
function rematch() {
  if (G.mode === 'bot') { startBot(G.bot.id, opp(G.myColor), G.assist); return; }
  if (G.mode === 'online') {
    if (!G.connected) { toast('Opponent is not connected'); return; }
    if (G.offerIn === 'rematch') { answerOffer(true); return; }
    G.offerOut = 'rematch';
    send({ type: 'offer', kind: 'rematch' });
    toast('Rematch offer sent');
    chatSys('You offered a rematch.');
  }
}
function answerOffer(yes) {
  const kind = G.offerIn;
  G.offerIn = null;
  $('g-offer').classList.add('hidden');
  if (!kind) return;
  send({ type: yes ? 'accept' : 'decline', kind });
  if (yes) acceptOffer(kind);
}
function acceptOffer(kind) {
  closeModal();
  if (kind === 'draw') endGame(null, 'agreement');
  else if (kind === 'takeback') { const n = G.chess.turn() === G.offerFrom ? 2 : 1; undoPlies(n); saveHost(); }
  else if (kind === 'rematch') doRematch();
}
function showOffer(kind) {
  G.offerIn = kind;
  const who = G.players[opp(G.myColor)].name;
  const text = { draw: `${who} offers a draw`, takeback: `${who} asks for a takeback`, rematch: `${who} wants a rematch!` }[kind];
  $('g-offer-text').textContent = text;
  $('g-offer').classList.remove('hidden');
  play('notify');
  if (kind === 'rematch' && G.result) {
    const el = $('game-over').querySelector('[data-rematch]');
    if (el) { el.textContent = 'Accept Rematch'; el.classList.add('primary', 'pulse'); }
  }
}

/* ---------------------------------------------------------------- chat */
function chatLine(name, text, avatar = '') {
  const d = document.createElement('div');
  d.className = 'cmsg';
  d.innerHTML = `<b>${esc(avatar)} ${esc(name)}</b> <span>${esc(text)}</span>`;
  $('chat-log').append(d);
  $('chat-log').scrollTop = 1e9;
  if ($('tab-chat-btn').classList.contains('on') === false) { G.unread++; $('chat-dot').classList.remove('hidden'); }
}
function chatSys(text) {
  const d = document.createElement('div');
  d.className = 'cmsg sys';
  d.textContent = text;
  $('chat-log').append(d);
  $('chat-log').scrollTop = 1e9;
}
function sendChat(text) {
  if (!text) return;
  if (G.mode !== 'online' || !G.connected) { toast('Your opponent isn\'t connected'); return; }
  send({ type: 'chat', text: text.slice(0, 200) });
  chatLine(myName(), text, profile.avatar);
  $('chat-dot').classList.add('hidden');
}

/* ================================================================ ONLINE */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O (look like 1 and 0)
function makeCode() { let c = ''; for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return c; }
export const normCode = (c) => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
function peerId(code) { return PEER_PREFIX + code.toLowerCase(); }
function makePeer(code) { return new Peer(code ? peerId(code) : undefined, { debug: 1 }); }
function setConn(t) { $('g-conn').innerHTML = t; }
function send(msg) { if (G.conn && G.conn.open) G.conn.send(msg); }
function copyText(v, msg) {
  navigator.clipboard?.writeText(v).then(() => toast(msg), () => toast('Copy failed — select it and copy manually'));
}
function copyInvite() { copyText($('invite-link').value, 'Link copied — send it to your friend!'); }
function showInvite(code) {
  $('invite-code').textContent = code;
  $('invite-link').value = `${location.origin}${location.pathname}?join=${code}`;
}

export function createOnline({ color, time, inc }) {
  if (color === 'random') color = Math.random() < 0.5 ? 'w' : 'b';
  const id = makeCode();
  sessionStorage.setItem('kc-host-' + id, JSON.stringify({ hostColor: color, time, inc, moves: [], clocks: null, result: null, gid: uid(), fresh: true }));
  history.replaceState(null, '', `?host=${id}#/game`);
  startHost(id);
}

export function startHost(id) {
  id = normCode(id);
  const saved = JSON.parse(sessionStorage.getItem('kc-host-' + id) || 'null');
  if (!saved) { toast('That game was created in another tab or browser.'); history.replaceState(null, '', location.pathname + '#/play'); return false; }
  G.role = 'host';
  G.gameId = id;
  G.hostColor = saved.hostColor;
  resetGame({ mode: 'online', myColor: saved.hostColor, time: saved.time, inc: saved.inc });
  G.id = saved.gid || G.id;
  for (const m of saved.moves) { const mv = G.chess.move(m); G.moves.push(mv); G.fens.push(G.chess.fen()); }
  if (saved.clocks) G.clocks = saved.clocks;
  G.result = saved.result;
  setPlayersOnline();
  showInvite(id);
  setupChrome();
  setConn('⏳ Starting…');
  update();
  updateOpening();

  const open = (attempt = 0) => {
    const peer = makePeer(id);
    G.peer = peer;
    peer.on('open', () => {
      setConn(G.connected ? '🟢 Connected' : '⏳ Waiting for opponent…');
      if (saved.fresh) { saved.fresh = false; saveHost(); }
    });
    peer.on('connection', (conn) => {
      if (G.conn && G.conn.open) { conn.on('open', () => { conn.send({ type: 'full' }); setTimeout(() => conn.close(), 500); }); return; }
      attachConn(conn);
    });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && saved.fresh) {
        // Brand-new room and someone else is using this code: pick another one.
        peer.destroy();
        sessionStorage.removeItem('kc-host-' + id);
        id = makeCode();
        G.gameId = id;
        sessionStorage.setItem('kc-host-' + id, JSON.stringify(saved));
        history.replaceState(null, '', `?host=${id}#/game`);
        showInvite(id);
        open(attempt);
      } else if (err.type === 'unavailable-id' && attempt < 15) { setConn('⏳ Reconnecting…'); peer.destroy(); setTimeout(() => open(attempt + 1), 3000); }
      else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) { setConn('⚠️ Connection problem — retrying…'); setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 3000); }
      else console.warn(err);
    });
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 2000); });
  };
  open();
  return true;
}

export function startGuest(id) {
  id = normCode(id);
  G.role = 'guest';
  G.gameId = id;
  resetGame({ mode: 'online', myColor: 'b' });
  G.waitingState = true;
  setPlayersOnline();
  setupChrome();
  setConn('⏳ Connecting to your friend…');
  update();
  const peer = makePeer();
  G.peer = peer;
  const connect = () => {
    if (G.connected || peer.destroyed) return;
    attachConn(peer.connect(peerId(id), { reliable: true }));
    setTimeout(connect, 6000);
  };
  peer.on('open', connect);
  peer.on('error', (err) => {
    if (err.type === 'peer-unavailable') setConn('⏳ Your friend isn\'t online right now (or closed the game). Retrying…');
    else setConn('⚠️ Connection problem — retrying…');
  });
  peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 2000); });
}

function setPlayersOnline() {
  G.players = { w: {}, b: {} };
  G.players[G.myColor] = { name: myName(), avatar: profile.avatar };
  G.players[opp(G.myColor)] = { name: G.oppName || 'Opponent', avatar: G.oppAvatar || '👤' };
}

function attachConn(conn) {
  conn.on('open', () => {
    if (G.conn && G.conn !== conn && G.conn.open) { conn.close(); return; }
    G.conn = conn;
    G.connected = true;
    setConn('🟢 Connected');
    send({ type: 'hello', name: myName(), avatar: profile.avatar });
    if (G.role === 'host') sendState();
    $('invite-box').classList.add('hidden');
    update();
  });
  conn.on('data', onData);
  conn.on('close', () => {
    if (G.conn !== conn) return;
    G.connected = false;
    G.conn = null;
    setConn('🔴 Opponent disconnected — waiting for them to come back…');
    chatSys('Opponent disconnected.');
    update();
    if (G.role === 'guest') setTimeout(() => {
      if (!G.connected && G.peer && !G.peer.destroyed) attachConn(G.peer.connect(peerId(G.gameId), { reliable: true }));
    }, 2000);
  });
}

function stateObj() {
  return {
    hostColor: G.hostColor, time: G.base, inc: G.inc / 1000, gid: G.id,
    moves: G.moves.map(({ from, to, promotion }) => ({ from, to, promotion })),
    clocks: G.clocks, result: G.result,
  };
}
function sendState() { send({ type: 'state', ...stateObj() }); }
function saveHost() { if (G.role === 'host' && G.mode === 'online') sessionStorage.setItem('kc-host-' + G.gameId, JSON.stringify(stateObj())); }

function onData(msg) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.type) {
    case 'hello':
      G.oppName = String(msg.name || 'Opponent').slice(0, 20);
      G.oppAvatar = String(msg.avatar || '👤').slice(0, 4);
      G.players[opp(G.myColor)] = { name: G.oppName, avatar: G.oppAvatar };
      chatSys(`${G.oppName} joined the game.`);
      play('notify');
      update();
      break;
    case 'full':
      setConn('⛔ This game already has two players.');
      break;
    case 'state': {
      const first = G.waitingState;
      G.waitingState = false;
      G.hostColor = msg.hostColor;
      const myColor = opp(msg.hostColor);
      const changed = myColor !== G.myColor || first;
      G.myColor = myColor;
      if (changed) board.setOrientation(myColor);
      G.base = msg.time; G.inc = (msg.inc || 0) * 1000;
      G.chess = new Chess(); G.fens = [G.chess.fen()]; G.moves = [];
      for (const m of msg.moves) { const mv = G.chess.move(m); G.moves.push(mv); G.fens.push(G.chess.fen()); }
      G.clocks = msg.clocks || (G.base ? { w: G.base * 60000, b: G.base * 60000 } : null);
      G.lastTick = performance.now();
      G.id = msg.gid || G.id;
      const wasOver = !!G.result;
      G.result = msg.result;
      setPlayersOnline();
      setupChrome();
      if (first && !msg.moves.length) play('start');
      if (G.result && !wasOver) showOverlay(null);
      update();
      updateOpening();
      break;
    }
    case 'move': {
      if (G.result) return;
      if (!applyMove(msg.move, false, { remote: true, clocks: msg.clocks }) && G.role === 'host') sendState();
      break;
    }
    case 'resign': endGame(G.myColor, 'resignation'); break;
    case 'abort': endGame(null, 'aborted', { aborted: true }); break;
    case 'flag':
      if (!G.result) { if (G.clocks) G.clocks[msg.color] = 0; endGame(opp(msg.color), 'timeout'); }
      break;
    case 'offer':
      G.offerFrom = opp(G.myColor);
      showOffer(msg.kind);
      chatSys({ draw: 'Opponent offers a draw.', takeback: 'Opponent asks for a takeback.', rematch: 'Opponent wants a rematch.' }[msg.kind] || '');
      break;
    case 'accept':
      G.offerOut = null;
      G.offerFrom = G.myColor;
      chatSys(`${msg.kind[0].toUpperCase() + msg.kind.slice(1)} accepted.`);
      acceptOffer(msg.kind);
      break;
    case 'decline':
      G.offerOut = null;
      toast(`${msg.kind[0].toUpperCase() + msg.kind.slice(1)} declined`);
      chatSys(`Opponent declined the ${msg.kind}.`);
      renderButtons();
      break;
    case 'chat':
      chatLine(G.oppName || 'Opponent', String(msg.text).slice(0, 200), G.oppAvatar);
      play('notify');
      break;
  }
}

function doRematch() {
  G.hostColor = opp(G.hostColor);
  const myColor = opp(G.myColor);
  const chat = $('chat-log').innerHTML;
  resetGame({ mode: 'online', myColor, time: G.base, inc: G.inc / 1000 });
  $('chat-log').innerHTML = chat;
  if (G.role === 'host') { saveHost(); sendState(); }
  setPlayersOnline();
  setupChrome();
  chatSys('Rematch! Colors swapped.');
  play('start');
  update();
}

export function hasActiveGame() { return G.active && !G.result; }
export function onShow() { board?.refresh(); update(); }
export { BOTS };
