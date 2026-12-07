// Interactive chess board: SVG pieces, animation, click/drag, premoves,
// right-click arrows & circles, promotion picker and review badges.
import { settings } from './store.js';

const FILES = 'abcdefgh';
export const PIECE_URL = (code) => `assets/pieces/${code}.svg`; // code like 'wK'

function parseFen(fen) {
  const out = [];
  const rows = fen.split(' ')[0].split('/');
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      out.push({ sq: FILES[f] + (8 - r), code: color + ch.toUpperCase() });
      f++;
    }
  });
  return out;
}
const sqXY = (sq) => [FILES.indexOf(sq[0]), +sq[1] - 1];

export class Board {
  constructor(el, opts = {}) {
    this.el = el;
    this.opts = opts;
    this.orientation = opts.orientation || 'w';
    this.state = { fen: '8/8/8/8/8/8/8/8 w - - 0 1', lastMove: null, check: null, turnColor: 'w', movableColor: null, dests: new Map(), premovable: false };
    this.pieces = new Map(); // sq -> {el, code}
    this.selected = null;
    this.premove = null;
    this.userShapes = { arrows: [], circles: [] };
    this.autoArrows = [];
    this.badge = null;
    this.build();
  }

  build() {
    this.el.classList.add('cb');
    this.el.innerHTML = `
      <div class="cb-bg"></div>
      <div class="cb-hl"></div>
      <div class="cb-coords"></div>
      <div class="cb-pieces"></div>
      <svg class="cb-arrows" viewBox="0 0 8 8"></svg>
      <div class="cb-badges"></div>
      <div class="cb-promo hidden"></div>`;
    this.hlEl = this.el.querySelector('.cb-hl');
    this.piecesEl = this.el.querySelector('.cb-pieces');
    this.arrowsEl = this.el.querySelector('.cb-arrows');
    this.coordsEl = this.el.querySelector('.cb-coords');
    this.badgesEl = this.el.querySelector('.cb-badges');
    this.promoEl = this.el.querySelector('.cb-promo');
    this.el.addEventListener('pointerdown', (e) => this.onDown(e));
    this.el.addEventListener('pointermove', (e) => this.onMoveEvt(e));
    this.el.addEventListener('pointerup', (e) => this.onUp(e));
    this.el.addEventListener('pointercancel', () => this.cancelDrag());
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.renderCoords();
  }

  /* ---------- geometry ---------- */
  pos(sq) { // returns [col,row] in screen space 0..7
    const [x, y] = sqXY(sq);
    return this.orientation === 'w' ? [x, 7 - y] : [7 - x, y];
  }
  sqAt(clientX, clientY) {
    const r = this.el.getBoundingClientRect();
    const col = Math.floor(((clientX - r.left) / r.width) * 8);
    const row = Math.floor(((clientY - r.top) / r.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return this.orientation === 'w' ? FILES[col] + (8 - row) : FILES[7 - col] + (row + 1);
  }
  place(el, sq) {
    const [c, r] = this.pos(sq);
    el.style.transform = `translate(${c * 100}%, ${r * 100}%)`;
  }

  /* ---------- public API ---------- */
  set(s) {
    Object.assign(this.state, s);
    if (s.fen) this.renderPieces();
    if (s.fen || 'dests' in s || 'movableColor' in s) {
      if (this.selected && !this.canSelect(this.selected)) this.selected = null;
    }
    this.renderHighlights();
  }
  setOrientation(c) {
    if (c === this.orientation) return;
    this.orientation = c;
    this.renderCoords();
    for (const [sq, p] of this.pieces) { p.el.style.transition = 'none'; this.place(p.el, sq); }
    requestAnimationFrame(() => { for (const p of this.pieces.values()) p.el.style.transition = ''; });
    this.renderHighlights();
    this.renderArrows();
    this.renderBadge();
  }
  flip() { this.setOrientation(this.orientation === 'w' ? 'b' : 'w'); }
  setAutoArrows(arrows) { this.autoArrows = arrows || []; this.renderArrows(); }
  clearShapes() { this.userShapes = { arrows: [], circles: [] }; this.renderArrows(); }
  setBadge(b) { this.badge = b; this.renderBadge(); } // {sq, cls, icon}
  cancelPremove() { if (this.premove) { this.premove = null; this.renderHighlights(); } }
  refresh() { this.renderCoords(); this.renderHighlights(); }

  /* ---------- rendering ---------- */
  renderCoords() {
    const files = this.orientation === 'w' ? FILES : [...FILES].reverse().join('');
    let h = '';
    for (let i = 0; i < 8; i++) {
      const rank = this.orientation === 'w' ? 8 - i : i + 1;
      h += `<span class="rank ${i % 2 ? 'on-dark' : 'on-light'}" style="top:${i * 12.5}%">${rank}</span>`;
      h += `<span class="file ${i % 2 ? 'on-light' : 'on-dark'}" style="left:${i * 12.5}%">${files[i]}</span>`;
    }
    this.coordsEl.innerHTML = h;
    this.coordsEl.classList.toggle('hidden', !settings.coords);
  }

  renderPieces() {
    const next = parseFen(this.state.fen);
    const old = new Map(this.pieces);
    const result = new Map();
    const unmatched = [];
    for (const p of next) {
      const o = old.get(p.sq);
      if (o && o.code === p.code) { result.set(p.sq, o); old.delete(p.sq); this.place(o.el, p.sq); }
      else unmatched.push(p);
    }
    const anim = settings.animation;
    for (const p of unmatched) {
      let best = null, bestD = 99;
      const [x, y] = sqXY(p.sq);
      for (const [sq, o] of old) {
        if (o.code !== p.code) continue;
        const [ox, oy] = sqXY(sq);
        const d = Math.hypot(ox - x, oy - y);
        if (d < bestD) { bestD = d; best = sq; }
      }
      if (best) {
        const o = old.get(best);
        old.delete(best);
        if (o.el === this.droppedEl || !anim) {
          o.el.style.transition = 'none';
          this.place(o.el, p.sq);
          void o.el.offsetWidth;
          o.el.style.transition = '';
        } else this.place(o.el, p.sq);
        o.el.classList.add('moving');
        setTimeout(() => o.el.classList.remove('moving'), 250);
        result.set(p.sq, o);
      } else {
        const el = document.createElement('div');
        el.className = 'cb-piece';
        el.style.backgroundImage = `url(${PIECE_URL(p.code)})`;
        this.place(el, p.sq);
        this.piecesEl.append(el);
        result.set(p.sq, { el, code: p.code });
      }
    }
    for (const o of old.values()) {
      if (anim) { o.el.classList.add('fade'); setTimeout(() => o.el.remove(), 180); }
      else o.el.remove();
    }
    this.droppedEl = null;
    this.pieces = result;
  }

  renderHighlights() {
    const s = this.state;
    const add = [];
    const sq = (square, cls) => {
      const [c, r] = this.pos(square);
      add.push(`<div class="h ${cls}" style="transform:translate(${c * 100}%,${r * 100}%)"></div>`);
    };
    if (s.lastMove && settings.highlightLast) { sq(s.lastMove[0], 'last'); sq(s.lastMove[1], 'last'); }
    if (this.premove) { sq(this.premove.from, 'pre'); sq(this.premove.to, 'pre'); }
    if (s.check) sq(s.check, 'check');
    for (const c of this.userShapes.circles) sq(c.sq, 'mark ' + c.color);
    if (this.selected) {
      sq(this.selected, 'sel');
      if (settings.showLegal) for (const d of this.destsFor(this.selected)) sq(d, this.pieces.has(d) ? 'cap' : 'dot');
    }
    this.hlEl.innerHTML = add.join('');
  }

  renderArrows() {
    const all = [...this.autoArrows, ...this.userShapes.arrows];
    let h = '';
    for (const a of all) {
      const [x1, y1] = this.pos(a.from).map((v) => v + 0.5);
      const [x2, y2] = this.pos(a.to).map((v) => v + 0.5);
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const sw = 0.09, hw = 0.24, hl = 0.42, start = 0.22, endGap = 0.05;
      const sx = x1 + ux * start, sy = y1 + uy * start;
      const tx = x2 - ux * endGap, ty = y2 - uy * endGap;
      const bx = tx - ux * hl, by = ty - uy * hl;
      const pts = [
        [sx + nx * sw, sy + ny * sw], [bx + nx * sw, by + ny * sw], [bx + nx * hw, by + ny * hw], [tx, ty],
        [bx - nx * hw, by - ny * hw], [bx - nx * sw, by - ny * sw], [sx - nx * sw, sy - ny * sw],
      ].map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ');
      h += `<polygon points="${pts}" class="arrow ${a.color || 'green'}"/>`;
    }
    this.arrowsEl.innerHTML = h;
  }

  renderBadge() {
    this.badgesEl.innerHTML = '';
    if (!this.badge) return;
    const [c, r] = this.pos(this.badge.sq);
    const d = document.createElement('div');
    d.className = `cb-badge ${this.badge.cls}`;
    d.style.left = `${(c + 1) * 12.5}%`;
    d.style.top = `${r * 12.5}%`;
    d.innerHTML = this.badge.icon;
    this.badgesEl.append(d);
  }

  /* ---------- interaction ---------- */
  pieceColor(sq) { const p = this.pieces.get(sq); return p ? p.code[0] : null; }
  isMyTurn() { const m = this.state.movableColor; return m === 'both' || m === this.state.turnColor; }
  canSelect(sq) {
    const m = this.state.movableColor;
    const c = this.pieceColor(sq);
    if (!m || !c) return false;
    if (m === 'both') return c === this.state.turnColor;
    if (c !== m) return false;
    return this.isMyTurn() || (this.state.premovable && settings.premoves);
  }
  destsFor(sq) {
    if (this.isMyTurn()) return this.state.dests.get(sq) || [];
    // premove: allow any square not occupied by own piece (validated later)
    const own = this.pieceColor(sq);
    const out = [];
    for (const f of FILES) for (let r = 1; r <= 8; r++) {
      const t = f + r;
      if (t !== sq && this.pieceColor(t) !== own) out.push(t);
    }
    return out;
  }

  select(sq) { this.selected = sq; this.renderHighlights(); }

  tryUserMove(from, to) {
    this.selected = null;
    if (this.isMyTurn()) {
      if ((this.state.dests.get(from) || []).includes(to)) { this.opts.onMove?.(from, to); this.renderHighlights(); return true; }
    } else if (this.state.premovable && settings.premoves) {
      this.premove = { from, to };
      this.renderHighlights();
      return true;
    }
    this.renderHighlights();
    return false;
  }

  onDown(e) {
    if (!this.promoEl.classList.contains('hidden')) return;
    const sq = this.sqAt(e.clientX, e.clientY);
    if (!sq) return;
    if (e.button === 2) { this.rightStart = sq; return; }
    if (e.button !== 0) return;
    if (this.userShapes.arrows.length || this.userShapes.circles.length) this.clearShapes(), this.renderHighlights();
    if (this.premove) { this.premove = null; this.renderHighlights(); this.opts.onPremoveCancel?.(); }
    this.opts.onUserClick?.();

    if (this.selected && this.selected !== sq && this.destsFor(this.selected).includes(sq) && !(this.canSelect(sq) && this.pieceColor(sq) === this.pieceColor(this.selected))) {
      this.tryUserMove(this.selected, sq);
      return;
    }
    if (!this.canSelect(sq)) { if (this.selected) this.select(null); return; }
    const wasSelected = this.selected === sq;
    this.select(sq);
    const p = this.pieces.get(sq);
    this.drag = { from: sq, el: p.el, x: e.clientX, y: e.clientY, moved: false, wasSelected };
    this.el.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  onMoveEvt(e) {
    const d = this.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
    if (!d.moved) { d.moved = true; d.el.classList.add('dragging'); }
    const r = this.el.getBoundingClientRect();
    const size = r.width / 8;
    d.el.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2}px)`;
    const over = this.sqAt(e.clientX, e.clientY);
    if (over !== d.over) {
      d.over = over;
      this.hlEl.querySelector('.hover')?.remove();
      if (over) {
        const [c, rr] = this.pos(over);
        this.hlEl.insertAdjacentHTML('beforeend', `<div class="h hover" style="transform:translate(${c * 100}%,${rr * 100}%)"></div>`);
      }
    }
  }

  onUp(e) {
    if (e.button === 2 && this.rightStart) {
      const end = this.sqAt(e.clientX, e.clientY);
      const color = e.shiftKey ? 'red' : e.altKey ? 'blue' : e.ctrlKey ? 'orange' : 'green';
      if (end) {
        if (end === this.rightStart) {
          const i = this.userShapes.circles.findIndex((c) => c.sq === end);
          if (i >= 0) this.userShapes.circles.splice(i, 1); else this.userShapes.circles.push({ sq: end, color });
          this.renderHighlights();
        } else {
          const i = this.userShapes.arrows.findIndex((a) => a.from === this.rightStart && a.to === end);
          if (i >= 0) this.userShapes.arrows.splice(i, 1); else this.userShapes.arrows.push({ from: this.rightStart, to: end, color });
          this.renderArrows();
        }
      }
      this.rightStart = null;
      return;
    }
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.el.classList.remove('dragging');
    this.hlEl.querySelector('.hover')?.remove();
    if (!d.moved) {
      if (d.wasSelected) this.select(null);
      return;
    }
    const to = this.sqAt(e.clientX, e.clientY);
    if (to && to !== d.from && this.destsFor(d.from).includes(to)) {
      this.droppedEl = d.el;
      // keep the piece visually where dropped until the new position arrives
      d.el.style.transition = 'none';
      this.place(d.el, to);
      void d.el.offsetWidth;
      d.el.style.transition = '';
      const mine = this.isMyTurn();
      if (!this.tryUserMove(d.from, to) || !mine) { this.droppedEl = null; this.place(d.el, d.from); }
    } else {
      d.el.style.transition = 'none';
      this.place(d.el, d.from);
      void d.el.offsetWidth;
      d.el.style.transition = '';
      if (to === d.from) return; // keep selection
      this.select(null);
    }
  }
  cancelDrag() {
    if (!this.drag) return;
    this.place(this.drag.el, this.drag.from);
    this.drag.el.classList.remove('dragging');
    this.drag = null;
  }

  askPromotion(color, toSq) {
    return new Promise((resolve) => {
      if (settings.autoQueen) return resolve('q');
      const [c, r] = this.pos(toSq);
      const fromTop = r === 0;
      const box = this.promoEl;
      box.innerHTML = '';
      const col = document.createElement('div');
      col.className = 'cb-promo-col' + (fromTop ? '' : ' bottom');
      col.style.left = `${c * 12.5}%`;
      for (const t of ['Q', 'N', 'R', 'B']) {
        const b = document.createElement('button');
        b.style.backgroundImage = `url(${PIECE_URL(color + t)})`;
        b.onclick = (ev) => { ev.stopPropagation(); box.classList.add('hidden'); resolve(t.toLowerCase()); };
        col.append(b);
      }
      const x = document.createElement('button');
      x.className = 'x';
      x.textContent = '✕';
      x.onclick = (ev) => { ev.stopPropagation(); box.classList.add('hidden'); resolve(null); };
      col.append(x);
      box.append(col);
      box.onclick = () => { box.classList.add('hidden'); resolve(null); };
      box.classList.remove('hidden');
    });
  }
}

// Helper to compute dests Map from a chess.js instance.
export function destsOf(chess) {
  const m = new Map();
  for (const mv of chess.moves({ verbose: true })) {
    if (!m.has(mv.from)) m.set(mv.from, []);
    m.get(mv.from).push(mv.to);
  }
  return m;
}
export function checkSquare(chess) {
  if (!chess.inCheck()) return null;
  for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === chess.turn()) return p.square;
  return null;
}
