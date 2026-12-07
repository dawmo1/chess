import { Chess } from './vendor/chess.js';

/* ---------- helpers ---------- */
const $ = (id) => document.getElementById(id);
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const glyph = (t) => GLYPH[t] + '︎';
const FILES = 'abcdefgh';
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PEER_PREFIX = 'knightclub-';

function toast(msg, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}
function fmtClock(ms) {
  if (ms == null) return '--:--';
  ms = Math.max(0, ms);
  const s = Math.ceil(ms / 1000);
  if (ms < 10000) return `0:${(ms / 1000).toFixed(1).padStart(4, '0')}`;
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
function randId(n = 8) {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}
const myName = () => (localStorage.getItem('kc-name') || '').trim() || 'Player';

/* ---------- state ---------- */
const S = {
  mode: null,          // 'online' | 'ai' | 'local'
  game: new Chess(),
  myColor: null,       // 'w' | 'b' | null (local)
  orient: 'w',
  viewPly: null,       // null = live position
  selected: null,
  legalTargets: [],
  clocks: null,        // {w, b} ms, or null for unlimited
  inc: 0,
  baseTime: 0,
  lastTick: 0,
  result: null,        // {winner: 'w'|'b'|null, text}
  names: { w: 'White', b: 'Black' },
  autoFlip: false,
  aiDepth: 2,
  aiThinking: false,
  // online
  role: null,          // 'host' | 'guest'
  peer: null,
  conn: null,
  connected: false,
  started: false,
  hostColor: 'w',
  gameId: null,
  pendingOffer: null,  // 'draw' | 'rematch' (offer from opponent)
  myOffer: null,
};
let worker = null;

/* ---------- lobby ---------- */
$('opt-name').value = localStorage.getItem('kc-name') || '';
$('opt-name').addEventListener('input', (e) => localStorage.setItem('kc-name', e.target.value));
$('nav-home').onclick = () => { location.href = location.pathname; };

$('btn-create').onclick = () => {
  let color = $('opt-color').value;
  if (color === 'random') color = Math.random() < 0.5 ? 'w' : 'b';
  const [min, inc] = $('opt-time').value.split('+').map(Number);
  const id = randId();
  sessionStorage.setItem('kc-host-' + id, JSON.stringify({ hostColor: color, time: min, inc, moves: [], result: null, clocks: null }));
  history.replaceState(null, '', `?host=${id}`);
  startHost(id);
};
$('btn-ai').onclick = () => {
  let color = $('opt-ai-color').value;
  if (color === 'random') color = Math.random() < 0.5 ? 'w' : 'b';
  startAI(color, Number($('opt-ai').value));
};
$('btn-local').onclick = () => startLocal($('opt-autoflip').checked);

function showGame() {
  $('lobby').classList.add('hidden');
  $('game').classList.remove('hidden');
  $('invite-panel').classList.toggle('hidden', S.mode !== 'online');
  $('chat-panel').classList.toggle('hidden', S.mode !== 'online');
  $('btn-undo').classList.toggle('hidden', S.mode === 'online');
  $('btn-draw').classList.toggle('hidden', S.mode !== 'online');
}

function resetBoard(timeMin, inc) {
  S.game = new Chess();
  S.viewPly = null;
  S.selected = null;
  S.legalTargets = [];
  S.result = null;
  S.baseTime = timeMin;
  S.inc = (inc || 0) * 1000;
  S.clocks = timeMin ? { w: timeMin * 60000, b: timeMin * 60000 } : null;
  S.pendingOffer = null;
  S.myOffer = null;
  hideOffer();
  removeBanner();
  $('btn-rematch').classList.add('hidden');
}

/* ---------- modes ---------- */
function startLocal(autoFlip) {
  S.mode = 'local';
  S.myColor = null;
  S.autoFlip = autoFlip;
  S.names = { w: 'White', b: 'Black' };
  S.orient = 'w';
  resetBoard(0, 0);
  showGame();
  render();
}

function startAI(color, depth) {
  S.mode = 'ai';
  S.myColor = color;
  S.aiDepth = depth;
  S.orient = color;
  S.names = color === 'w' ? { w: myName(), b: `Computer (${['', 'Easy', 'Medium', 'Hard'][depth]})` }
                          : { b: myName(), w: `Computer (${['', 'Easy', 'Medium', 'Hard'][depth]})` };
  resetBoard(0, 0);
  showGame();
  render();
  maybeAIMove();
}

function maybeAIMove() {
  if (S.mode !== 'ai' || S.result || S.game.turn() === S.myColor) return;
  if (!worker) {
    worker = new Worker('./ai-worker.js', { type: 'module' });
    worker.onmessage = (e) => {
      S.aiThinking = false;
      if (e.data && S.mode === 'ai' && !S.result && S.game.turn() !== S.myColor) applyMove(e.data, { fromAI: true });
    };
  }
  S.aiThinking = true;
  updateStatus();
  const fen = S.game.fen();
  setTimeout(() => worker.postMessage({ fen, depth: S.aiDepth }), 250);
}

/* ---------- online (PeerJS, peer-to-peer) ---------- */
function makePeer(id) {
  return new Peer(id ? PEER_PREFIX + id : undefined, { debug: 1 });
}

function startHost(id) {
  const saved = JSON.parse(sessionStorage.getItem('kc-host-' + id) || 'null');
  if (!saved) { toast('That game was created in another tab or browser.'); setTimeout(() => location.href = location.pathname, 1500); return; }
  S.mode = 'online';
  S.role = 'host';
  S.gameId = id;
  S.hostColor = saved.hostColor;
  S.myColor = saved.hostColor;
  S.orient = S.myColor;
  syncNames();
  resetBoard(saved.time, saved.inc);
  for (const m of saved.moves) S.game.move(m);
  if (saved.clocks) S.clocks = saved.clocks;
  S.result = saved.result;
  S.started = saved.moves.length > 0;
  showGame();
  const link = `${location.origin}${location.pathname}?join=${id}`;
  $('invite-link').value = link;
  setConn('Starting…');
  render();

  const open = (attempt = 0) => {
    const peer = makePeer(id);
    S.peer = peer;
    peer.on('open', () => setConn('Waiting for your friend to open the link…'));
    peer.on('connection', (conn) => {
      if (S.conn && S.conn.open) { conn.on('open', () => { conn.send({ type: 'full' }); setTimeout(() => conn.close(), 500); }); return; }
      attachConn(conn);
    });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id' && attempt < 10) {
        setConn('Reconnecting…');
        peer.destroy();
        setTimeout(() => open(attempt + 1), 3000);
      } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
        setConn('Connection problem — retrying…');
        setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 3000);
      } else {
        console.warn(err);
      }
    });
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 2000); });
  };
  open();
}

function startGuest(id) {
  S.mode = 'online';
  S.role = 'guest';
  S.gameId = id;
  S.names = { w: '…', b: '…' };
  resetBoard(0, 0);
  showGame();
  $('invite-panel').querySelector('h3').textContent = 'Online game';
  $('invite-panel').querySelector('p.muted').classList.add('hidden');
  $('invite-panel').querySelector('.copy-row').classList.add('hidden');
  setConn('Connecting to your friend…');
  render();

  const peer = makePeer();
  S.peer = peer;
  const connect = () => {
    if (S.connected) return;
    const conn = peer.connect(PEER_PREFIX + id, { reliable: true });
    attachConn(conn);
    setTimeout(() => { if (!S.connected) connect(); }, 5000);
  };
  peer.on('open', connect);
  peer.on('error', (err) => {
    if (err.type === 'peer-unavailable') setConn('Your friend isn\'t online yet (or closed the game). Retrying…');
    else setConn('Connection problem — retrying…');
  });
  peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 2000); });
}

function attachConn(conn) {
  conn.on('open', () => {
    if (S.conn && S.conn !== conn && S.conn.open) { conn.close(); return; }
    S.conn = conn;
    S.connected = true;
    setConn('🟢 Connected');
    send({ type: 'hello', name: myName() });
    if (S.role === 'host') sendState();
    render();
  });
  conn.on('data', onData);
  conn.on('close', () => {
    if (S.conn !== conn) return;
    S.connected = false;
    S.conn = null;
    setConn('🔴 Opponent disconnected — waiting for them to come back…');
    chatSys('Opponent disconnected.');
    render();
    if (S.role === 'guest') setTimeout(() => { if (!S.connected && S.peer && !S.peer.destroyed) { const c = S.peer.connect(PEER_PREFIX + S.gameId, { reliable: true }); attachConn(c); } }, 2000);
  });
}

function send(msg) { if (S.conn && S.conn.open) S.conn.send(msg); }

function sendState() {
  send({
    type: 'state',
    hostColor: S.hostColor,
    time: S.baseTime,
    inc: S.inc / 1000,
    moves: S.game.history({ verbose: true }).map(({ from, to, promotion }) => ({ from, to, promotion })),
    clocks: S.clocks,
    result: S.result,
  });
}

function saveHost() {
  if (S.role !== 'host') return;
  sessionStorage.setItem('kc-host-' + S.gameId, JSON.stringify({
    hostColor: S.hostColor, time: S.baseTime, inc: S.inc / 1000,
    moves: S.game.history({ verbose: true }).map(({ from, to, promotion }) => ({ from, to, promotion })),
    clocks: S.clocks, result: S.result,
  }));
}

function onData(msg) {
  switch (msg.type) {
    case 'hello': {
      S.oppName = String(msg.name || 'Opponent').slice(0, 20);
      syncNames();
      chatSys(`${S.oppName} joined.`);
      render();
      break;
    }
    case 'full':
      setConn('This game already has two players.');
      break;
    case 'state': {
      S.hostColor = msg.hostColor;
      S.myColor = msg.hostColor === 'w' ? 'b' : 'w';
      if (!S.orientSet) { S.orient = S.myColor; S.orientSet = true; }
      resetBoard(msg.time, msg.inc);
      for (const m of msg.moves) S.game.move(m);
      if (msg.clocks) S.clocks = msg.clocks;
      S.result = msg.result;
      syncNames();
      S.started = true;
      S.lastTick = performance.now();
      if (S.result) showResult();
      render();
      break;
    }
    case 'move': {
      if (S.result) return;
      const ok = applyMove(msg.move, { remote: true });
      if (ok && msg.clocks && S.clocks) { S.clocks = msg.clocks; S.lastTick = performance.now(); }
      if (!ok && S.role === 'host') sendState(); // resync on disagreement
      render();
      break;
    }
    case 'resign':
      endGame(S.myColor, `${S.names[opp()]} resigned`);
      break;
    case 'flag':
      if (!S.result) { if (S.clocks) S.clocks[msg.color] = 0; endGame(msg.color === 'w' ? 'b' : 'w', `${S.names[msg.color]} ran out of time`, true); }
      break;
    case 'draw-offer':
      S.pendingOffer = 'draw';
      showOffer(`${S.names[opp()]} offers a draw.`);
      break;
    case 'draw-accept':
      endGame(null, 'Draw by agreement', true);
      break;
    case 'decline':
      S.myOffer = null;
      toast('Offer declined.');
      break;
    case 'rematch-offer':
      S.pendingOffer = 'rematch';
      showOffer(`${S.names[opp()]} wants a rematch.`);
      break;
    case 'rematch-accept':
      doRematch();
      break;
    case 'chat':
      chatLine(S.names[opp()], String(msg.text).slice(0, 200));
      break;
  }
}

const opp = () => (S.myColor === 'w' ? 'b' : 'w');
function syncNames() {
  if (S.mode !== 'online' || !S.myColor) return;
  S.names = { w: '…', b: '…' };
  S.names[S.myColor] = myName();
  S.names[opp()] = S.oppName || 'Opponent';
}

function setConn(text) { $('conn-status').textContent = text; }

function doRematch() {
  S.hostColor = S.hostColor === 'w' ? 'b' : 'w';
  S.myColor = S.myColor === 'w' ? 'b' : 'w';
  S.orient = S.myColor;
  syncNames();
  resetBoard(S.baseTime, S.inc / 1000);
  saveHost();
  chatSys('Rematch started — colors swapped.');
  render();
}

/* ---------- chat ---------- */
function chatLine(name, text) {
  const d = document.createElement('div');
  const b = document.createElement('b');
  b.textContent = name + ': ';
  d.append(b, document.createTextNode(text));
  $('chat-log').append(d);
  $('chat-log').scrollTop = 1e9;
}
function chatSys(text) {
  const d = document.createElement('div');
  d.className = 'sys';
  d.textContent = text;
  $('chat-log').append(d);
  $('chat-log').scrollTop = 1e9;
}
$('chat-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('chat-input').value.trim();
  if (!text) return;
  if (!S.connected) { toast('Your opponent isn\'t connected.'); return; }
  send({ type: 'chat', text });
  chatLine(S.names[S.myColor] || 'You', text);
  $('chat-input').value = '';
};
$('btn-copy').onclick = async () => {
  const v = $('invite-link').value;
  try { await navigator.clipboard.writeText(v); toast('Invite link copied!'); }
  catch { $('invite-link').select(); document.execCommand('copy'); toast('Invite link copied!'); }
};

/* ---------- moves ---------- */
function canInteract() {
  if (S.result || S.viewPly !== null) return false;
  if (S.mode === 'local') return true;
  if (S.mode === 'ai') return !S.aiThinking && S.game.turn() === S.myColor;
  if (S.mode === 'online') return S.connected && S.game.turn() === S.myColor;
  return false;
}
function canPickUp(sq) {
  const pc = S.game.get(sq);
  if (!pc || S.result || S.viewPly !== null) return false;
  if (S.mode === 'local') return pc.color === S.game.turn();
  return pc.color === S.myColor && canInteract();
}

function applyMove(m, { remote = false, fromAI = false } = {}) {
  const mover = S.game.turn();
  if (S.clocks) tickClock(); // charge the mover for time spent thinking
  let mv;
  try { mv = S.game.move(m); } catch { return false; }
  if (!mv) return false;

  // clocks
  if (S.clocks) {
    if (S.game.history().length > 1) S.clocks[mover] += S.inc;
    S.lastTick = performance.now();
  }
  S.started = true;
  S.selected = null;
  S.legalTargets = [];
  S.myOffer = null;
  if (S.pendingOffer === 'draw') { S.pendingOffer = null; hideOffer(); }

  if (S.mode === 'online' && !remote) send({ type: 'move', move: { from: mv.from, to: mv.to, promotion: mv.promotion }, clocks: S.clocks });
  if (S.mode === 'local' && S.autoFlip) S.orient = S.game.turn();

  playSound(mv);
  checkGameOver();
  saveHost();
  render();
  if (S.mode === 'ai' && !fromAI) maybeAIMove();
  return true;
}

function checkGameOver() {
  const g = S.game;
  if (!g.isGameOver()) return;
  if (g.isCheckmate()) {
    const winner = g.turn() === 'w' ? 'b' : 'w';
    endGame(winner, `Checkmate — ${S.names[winner]} wins`, true);
  } else if (g.isStalemate()) endGame(null, 'Draw by stalemate', true);
  else if (g.isThreefoldRepetition()) endGame(null, 'Draw by threefold repetition', true);
  else if (g.isInsufficientMaterial()) endGame(null, 'Draw — insufficient material', true);
  else endGame(null, 'Draw by the 50-move rule', true);
}

function endGame(winner, text, silent = false) {
  if (S.result) return;
  S.result = { winner, text };
  if (S.clocks) tickClock();
  saveHost();
  showResult();
  render();
}

function showResult() {
  removeBanner();
  const r = S.result;
  const ban = document.createElement('div');
  ban.className = 'result-banner';
  ban.id = 'banner';
  let head = r.winner === null ? '½ – ½' : r.winner === 'w' ? '1 – 0' : '0 – 1';
  if (S.myColor && r.winner) head = r.winner === S.myColor ? '🎉 You won!' : 'You lost';
  ban.innerHTML = `<div><h2></h2><p></p><button class="btn small">Close</button></div>`;
  ban.querySelector('h2').textContent = head;
  ban.querySelector('p').textContent = r.text;
  ban.querySelector('button').onclick = removeBanner;
  document.querySelector('.board-wrap').append(ban);
  if (S.mode !== 'local') $('btn-rematch').classList.remove('hidden');
}
function removeBanner() { const b = $('banner'); if (b) b.remove(); }

/* promotion picker */
function askPromotion(color) {
  return new Promise((resolve) => {
    const box = $('promo');
    box.innerHTML = '';
    for (const t of ['q', 'r', 'b', 'n']) {
      const btn = document.createElement('button');
      btn.innerHTML = `<span class="pc ${color}">${glyph(t)}</span>`;
      btn.onclick = () => { box.classList.add('hidden'); resolve(t); };
      box.append(btn);
    }
    box.onclick = (e) => { if (e.target === box) { box.classList.add('hidden'); resolve(null); } };
    box.classList.remove('hidden');
  });
}

async function tryMove(from, to) {
  const legal = S.game.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!legal.length) return false;
  let promotion;
  if (legal.some((m) => m.promotion)) {
    promotion = await askPromotion(S.game.turn());
    if (!promotion) { render(); return false; }
  }
  return applyMove({ from, to, promotion });
}

function select(sq) {
  S.selected = sq;
  S.legalTargets = sq ? S.game.moves({ square: sq, verbose: true }).map((m) => m.to) : [];
  render();
}

/* ---------- board rendering ---------- */
const boardEl = $('board');

function displayedGame() {
  if (S.viewPly === null) return S.game;
  const g = new Chess();
  const h = S.game.history({ verbose: true });
  for (let i = 0; i < S.viewPly; i++) g.move(h[i]);
  return g;
}

function render() {
  const g = displayedGame();
  const hist = S.game.history({ verbose: true });
  const ply = S.viewPly === null ? hist.length : S.viewPly;
  const last = ply > 0 ? hist[ply - 1] : null;
  let checkSq = null;
  if (g.inCheck()) {
    const b = g.board();
    for (const row of b) for (const p of row) if (p && p.type === 'k' && p.color === g.turn()) checkSq = p.square;
  }

  boardEl.innerHTML = '';
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const rank = S.orient === 'w' ? 8 - r : r + 1;
      const file = S.orient === 'w' ? f : 7 - f;
      const sq = FILES[file] + rank;
      const el = document.createElement('div');
      el.className = 'sq ' + ((file + rank) % 2 === 1 ? 'l' : 'd');
      el.dataset.sq = sq;
      if (last && (last.from === sq || last.to === sq)) el.classList.add('last');
      if (S.selected === sq) el.classList.add('sel');
      if (checkSq === sq) el.classList.add('check');
      const pc = g.get(sq);
      if (S.legalTargets.includes(sq)) el.classList.add(pc ? 'ring' : 'dot');
      if (pc) {
        const p = document.createElement('span');
        p.className = 'pc ' + pc.color;
        p.textContent = glyph(pc.type);
        el.append(p);
      }
      if (f === 0) el.insertAdjacentHTML('beforeend', `<span class="coord rank">${rank}</span>`);
      if (r === 7) el.insertAdjacentHTML('beforeend', `<span class="coord file">${FILES[file]}</span>`);
      boardEl.append(el);
    }
  }
  renderBars(g);
  renderMoves();
  updateStatus();
  renderButtons();
}

function renderBars(g) {
  const top = S.orient === 'w' ? 'b' : 'w';
  const bottom = S.orient;
  $('name-top').textContent = S.names[top];
  $('name-bottom').textContent = S.names[bottom];
  // captured material
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const count = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const row of g.board()) for (const p of row) if (p && p.type !== 'k') count[p.color][p.type]++;
  const mat = (c) => Object.entries(count[c]).reduce((s, [t, n]) => s + VAL[t] * n, 0);
  const diff = mat('w') - mat('b');
  const capStr = (byColor) => {
    const victim = byColor === 'w' ? 'b' : 'w';
    let s = '';
    for (const t of ['q', 'r', 'b', 'n', 'p']) s += glyph(t).repeat(Math.max(0, start[t] - count[victim][t]));
    const adv = byColor === 'w' ? diff : -diff;
    return { s, adv: adv > 0 ? `+${adv}` : '' };
  };
  for (const [side, c] of [['top', top], ['bottom', bottom]]) {
    const { s, adv } = capStr(c);
    const el = $('cap-' + side);
    el.textContent = s;
    if (adv) { const a = document.createElement('span'); a.className = 'adv'; a.textContent = adv; el.append(a); }
  }
  renderClocks();
}

function renderClocks() {
  const top = S.orient === 'w' ? 'b' : 'w';
  for (const [side, c] of [['top', top], ['bottom', S.orient]]) {
    const el = $('clock-' + side);
    if (!S.clocks) { el.classList.add('hidden'); continue; }
    el.classList.remove('hidden');
    el.textContent = fmtClock(S.clocks[c]);
    el.classList.toggle('active', clockRunning() && S.game.turn() === c);
    el.classList.toggle('low', S.clocks[c] < 20000);
  }
}

function renderMoves() {
  const hist = S.game.history();
  const ol = $('moves');
  ol.innerHTML = '';
  const cur = S.viewPly === null ? hist.length : S.viewPly;
  for (let i = 0; i < hist.length; i += 2) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="num">${i / 2 + 1}.</span>`;
    for (const j of [i, i + 1]) {
      const s = document.createElement('span');
      if (j < hist.length) {
        s.className = 'mv' + (j + 1 === cur ? ' cur' : '');
        s.textContent = hist[j];
        s.onclick = () => goto(j + 1);
      }
      li.append(s);
    }
    ol.append(li);
  }
  if (S.viewPly === null) ol.scrollTop = 1e9;
}

function updateStatus() {
  const g = S.game;
  let t;
  if (S.result) t = S.result.text;
  else if (S.mode === 'online' && !S.connected && !S.started) t = 'Waiting for opponent…';
  else if (S.aiThinking) t = 'Computer is thinking…';
  else {
    const turn = g.turn();
    if (S.myColor) t = turn === S.myColor ? 'Your move' : `${S.names[turn]} to move`;
    else t = `${turn === 'w' ? 'White' : 'Black'} to move`;
    if (g.inCheck()) t += ' — check!';
  }
  if (S.viewPly !== null) t += ' (viewing earlier move)';
  $('status').textContent = t;
}

function renderButtons() {
  const over = !!S.result;
  $('btn-resign').disabled = over || (S.mode === 'online' && !S.connected);
  $('btn-draw').disabled = over || !S.connected || !!S.myOffer;
  $('btn-undo').disabled = S.game.history().length === 0 || S.aiThinking;
  $('btn-rematch').disabled = S.mode === 'online' && (!S.connected || S.myOffer === 'rematch');
}

function goto(ply) {
  const n = S.game.history().length;
  ply = Math.max(0, Math.min(n, ply));
  S.viewPly = ply === n ? null : ply;
  S.selected = null;
  S.legalTargets = [];
  render();
}
$('btn-first').onclick = () => goto(0);
$('btn-prev').onclick = () => goto((S.viewPly ?? S.game.history().length) - 1);
$('btn-next').onclick = () => goto((S.viewPly ?? S.game.history().length) + 1);
$('btn-last').onclick = () => goto(S.game.history().length);
$('btn-flip').onclick = () => { S.orient = S.orient === 'w' ? 'b' : 'w'; render(); };
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || $('game').classList.contains('hidden')) return;
  if (e.key === 'ArrowLeft') $('btn-prev').click();
  if (e.key === 'ArrowRight') $('btn-next').click();
  if (e.key === 'ArrowUp') $('btn-first').click();
  if (e.key === 'ArrowDown') $('btn-last').click();
  if (e.key === 'f') $('btn-flip').click();
});

/* ---------- pointer input (click or drag) ---------- */
let drag = null;
boardEl.addEventListener('pointerdown', (e) => {
  const sqEl = e.target.closest('.sq');
  if (!sqEl || e.button > 0) return;
  const sq = sqEl.dataset.sq;
  if (S.viewPly !== null) { goto(S.game.history().length); return; }

  // second click on a target
  if (S.selected && S.selected !== sq && S.legalTargets.includes(sq)) { tryMove(S.selected, sq); return; }
  if (!canPickUp(sq)) { if (S.selected) select(null); return; }

  const wasSelected = S.selected === sq;
  select(sq);
  const pieceEl = boardEl.querySelector(`[data-sq="${sq}"] .pc`);
  if (!pieceEl) return;
  const clone = pieceEl.cloneNode(true);
  clone.classList.add('dragging');
  clone.style.fontSize = getComputedStyle(pieceEl).fontSize;
  drag = { from: sq, clone, pieceEl, startX: e.clientX, startY: e.clientY, moved: false, wasSelected };
  boardEl.setPointerCapture(e.pointerId);
  e.preventDefault();
});
boardEl.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) {
    drag.moved = true;
    document.body.append(drag.clone);
    drag.pieceEl.classList.add('ghost');
  }
  if (drag.moved) {
    drag.clone.style.left = e.clientX + 'px';
    drag.clone.style.top = e.clientY + 'px';
    boardEl.querySelectorAll('.hover').forEach((x) => x.classList.remove('hover'));
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.sq');
    if (over && S.legalTargets.includes(over.dataset.sq)) over.classList.add('hover');
  }
});
const endDrag = (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  d.clone.remove();
  d.pieceEl.classList.remove('ghost');
  if (!d.moved) { if (d.wasSelected) select(null); return; }
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.sq');
  if (over && over.dataset.sq !== d.from && S.legalTargets.includes(over.dataset.sq)) tryMove(d.from, over.dataset.sq);
  else render();
};
boardEl.addEventListener('pointerup', endDrag);
boardEl.addEventListener('pointercancel', endDrag);

/* ---------- buttons ---------- */
$('btn-resign').onclick = () => {
  if (S.result) return;
  if (!confirm('Resign this game?')) return;
  if (S.mode === 'local') {
    const loser = S.game.turn();
    endGame(loser === 'w' ? 'b' : 'w', `${S.names[loser]} resigned`);
  } else {
    send({ type: 'resign' });
    endGame(opp(), 'You resigned');
  }
};
$('btn-draw').onclick = () => { S.myOffer = 'draw'; send({ type: 'draw-offer' }); toast('Draw offered.'); renderButtons(); };
$('btn-undo').onclick = () => {
  if (S.mode === 'online') return;
  S.viewPly = null;
  if (S.result) { S.result = null; removeBanner(); $('btn-rematch').classList.add('hidden'); }
  S.game.undo();
  if (S.mode === 'ai' && S.game.turn() !== S.myColor) S.game.undo();
  if (S.mode === 'local' && S.autoFlip) S.orient = S.game.turn();
  select(null);
};
$('btn-rematch').onclick = () => {
  if (S.mode === 'ai') { const c = S.myColor === 'w' ? 'b' : 'w'; startAI(c, S.aiDepth); return; }
  if (S.pendingOffer === 'rematch') { $('offer-yes').click(); return; }
  S.myOffer = 'rematch';
  send({ type: 'rematch-offer' });
  toast('Rematch offered.');
  renderButtons();
};
$('btn-pgn').onclick = async () => {
  const g = S.game;
  g.setHeader('Event', 'Knight Club game');
  g.setHeader('Date', new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
  g.setHeader('White', S.names.w);
  g.setHeader('Black', S.names.b);
  if (S.result) g.setHeader('Result', S.result.winner === null ? '1/2-1/2' : S.result.winner === 'w' ? '1-0' : '0-1');
  try { await navigator.clipboard.writeText(g.pgn()); toast('PGN copied to clipboard.'); }
  catch { prompt('Copy the PGN:', g.pgn()); }
};
function showOffer(text) { $('offer-text').textContent = text; $('offer').classList.remove('hidden'); }
function hideOffer() { $('offer').classList.add('hidden'); }
$('offer-yes').onclick = () => {
  const o = S.pendingOffer;
  S.pendingOffer = null;
  hideOffer();
  if (o === 'draw') { send({ type: 'draw-accept' }); endGame(null, 'Draw by agreement'); }
  if (o === 'rematch') { send({ type: 'rematch-accept' }); doRematch(); }
};
$('offer-no').onclick = () => { S.pendingOffer = null; hideOffer(); send({ type: 'decline' }); };

/* ---------- clocks ---------- */
function clockRunning() {
  return S.clocks && !S.result && S.game.history().length >= 1 && (S.mode !== 'online' || S.started);
}
function tickClock() {
  const now = performance.now();
  if (clockRunning() && S.lastTick) S.clocks[S.game.turn()] -= now - S.lastTick;
  S.lastTick = now;
}
setInterval(() => {
  if (!S.clocks) return;
  tickClock();
  const t = S.game.turn();
  if (clockRunning() && S.clocks[t] <= 0) {
    S.clocks[t] = 0;
    // In online games, only the player who flagged announces it (their clock is authoritative).
    if (S.mode !== 'online' || t === S.myColor) {
      if (S.mode === 'online') send({ type: 'flag', color: t });
      endGame(t === 'w' ? 'b' : 'w', `${S.names[t]} ran out of time`);
    }
  }
  renderClocks();
}, 100);

/* ---------- sound ---------- */
let actx = null;
function playSound(mv) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator();
    const gain = actx.createGain();
    o.type = 'triangle';
    o.frequency.value = mv.captured ? 220 : 330;
    gain.gain.setValueAtTime(0.18, actx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.09);
    o.connect(gain).connect(actx.destination);
    o.start();
    o.stop(actx.currentTime + 0.1);
  } catch { /* no audio, no problem */ }
}

/* ---------- boot ---------- */
const params = new URLSearchParams(location.search);
if (params.get('join')) {
  if (!localStorage.getItem('kc-name')) {
    const n = (prompt('You\'ve been invited to a chess game! What\'s your name?') || '').trim().slice(0, 20);
    if (n) localStorage.setItem('kc-name', n);
  }
  startGuest(params.get('join'));
}
else if (params.get('host')) startHost(params.get('host'));
