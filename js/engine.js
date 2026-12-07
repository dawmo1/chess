// Stockfish (WASM, single-threaded) wrapper with a simple job queue.
const ENGINE_URL = 'vendor/stockfish/stockfish-19-lite-single.js';

export class Engine {
  constructor() {
    this.worker = null;
    this.ready = null;
    this.job = null;
    this.queue = [];
    this.opts = {};
  }

  init() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      try { this.worker = new Worker(ENGINE_URL); } catch (e) { reject(e); return; }
      this.worker.onerror = (e) => reject(e);
      let gotUci = false;
      this.worker.onmessage = (e) => {
        const line = typeof e.data === 'string' ? e.data : '';
        if (!gotUci) {
          if (line === 'uciok') { gotUci = true; this.send('isready'); }
          return;
        }
        if (line === 'readyok' && !this.started) { this.started = true; resolve(); return; }
        this.onLine(line);
      };
      this.send('uci');
    });
    return this.ready;
  }

  send(cmd) { this.worker.postMessage(cmd); }

  setOptions(o) {
    for (const [k, v] of Object.entries(o)) {
      if (this.opts[k] === v) continue;
      this.opts[k] = v;
      this.send(`setoption name ${k} value ${v}`);
    }
  }

  // analyze(fen, {depth, movetime, multipv, onInfo, options}) -> Promise<{bestmove, lines}>
  analyze(fen, params = {}) {
    return new Promise((resolve) => {
      this.queue.push({ fen, params, resolve });
      this.pump();
    });
  }

  // Cancel all pending work (the current search resolves with what it has).
  stop() {
    for (const j of this.queue) j.resolve(null);
    this.queue = [];
    if (this.job) this.send('stop');
  }

  async pump() {
    if (this.job || !this.queue.length) return;
    await this.init();
    if (this.job || !this.queue.length) return;
    const job = this.queue.shift();
    this.job = job;
    job.lines = [];
    const p = job.params;
    this.setOptions({ MultiPV: p.multipv || 1, 'Skill Level': 20, ...(p.options || {}) });
    const turn = job.fen.split(' ')[1];
    job.turn = turn;
    this.send(`position fen ${job.fen}`);
    let go = 'go';
    if (p.depth) go += ` depth ${p.depth}`;
    if (p.movetime) go += ` movetime ${p.movetime}`;
    if (p.nodes) go += ` nodes ${p.nodes}`;
    if (!p.depth && !p.movetime && !p.nodes) go += ' infinite';
    this.send(go);
  }

  onLine(line) {
    const job = this.job;
    if (!job) return;
    if (line.startsWith('info') && line.includes(' pv ')) {
      const t = line.split(' ');
      const get = (k) => t[t.indexOf(k) + 1];
      const multipv = t.includes('multipv') ? +get('multipv') : 1;
      const depth = +get('depth');
      let cp = null, mate = null;
      const si = t.indexOf('score');
      if (t[si + 1] === 'cp') cp = +t[si + 2];
      else if (t[si + 1] === 'mate') mate = +t[si + 2];
      if (t.includes('lowerbound') || t.includes('upperbound')) return;
      const pv = t.slice(t.indexOf('pv') + 1);
      // normalise to White's point of view
      const sign = job.turn === 'w' ? 1 : -1;
      const line_ = { multipv, depth, cp: cp == null ? null : cp * sign, mate: mate == null ? null : mate * sign, pv };
      job.lines[multipv - 1] = line_;
      job.params.onInfo?.(job.lines.filter(Boolean), line_);
    } else if (line.startsWith('bestmove')) {
      const bestmove = line.split(' ')[1];
      this.job = null;
      job.resolve({ bestmove: bestmove === '(none)' ? null : bestmove, lines: job.lines.filter(Boolean) });
      this.pump();
    }
  }
}

export const engine = new Engine();

// Helpers ---------------------------------------------------------------
export function uciToMove(u) { return u ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] } : null; }

// Win probability (0..100) for White from an engine line.
export function winPct(line) {
  if (!line) return 50;
  if (line.mate != null) return line.mate > 0 ? 100 : line.mate < 0 ? 0 : 50;
  const cp = Math.max(-1500, Math.min(1500, line.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export function fmtScore(line) {
  if (!line) return '0.0';
  if (line.mate != null) return (line.mate > 0 ? '' : '-') + 'M' + Math.abs(line.mate);
  const v = line.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 0 : 1);
}
