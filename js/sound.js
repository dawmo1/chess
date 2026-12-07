// Synthesized wooden board sounds (no audio files needed).
import { settings } from './store.js';

let ctx = null;
function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function knock(freq = 900, dur = 0.06, gain = 0.5, delay = 0) {
  const c = ac();
  const t = c.currentTime + delay;
  // noise burst through a band-pass = wooden click
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 3;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(bp).connect(g).connect(c.destination);
  src.start(t);
  // low body thump
  const o = c.createOscillator();
  const og = c.createGain();
  o.frequency.setValueAtTime(freq / 5, t);
  o.frequency.exponentialRampToValueAtTime(freq / 9, t + dur);
  og.gain.setValueAtTime(gain * 0.5, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + dur * 1.2);
  o.connect(og).connect(c.destination);
  o.start(t);
  o.stop(t + dur * 1.3);
}
function tone(freq, dur, gain = 0.15, delay = 0, type = 'sine') {
  const c = ac();
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const SOUNDS = {
  move: () => knock(1100, 0.07, 0.55),
  opp: () => knock(800, 0.07, 0.5),
  capture: () => { knock(1500, 0.05, 0.6); knock(700, 0.08, 0.5, 0.03); },
  castle: () => { knock(1000, 0.06, 0.5); knock(1000, 0.06, 0.5, 0.11); },
  check: () => { knock(1100, 0.06, 0.5); tone(880, 0.18, 0.12, 0.02, 'triangle'); },
  promote: () => { knock(1100, 0.06, 0.5); tone(660, 0.12, 0.1, 0.03); tone(990, 0.16, 0.1, 0.1); },
  start: () => { tone(523, 0.15, 0.12); tone(784, 0.25, 0.12, 0.12); },
  end: () => { tone(784, 0.15, 0.12); tone(523, 0.3, 0.12, 0.14); },
  win: () => { tone(523, 0.12, 0.12); tone(659, 0.12, 0.12, 0.1); tone(784, 0.3, 0.14, 0.2); },
  illegal: () => tone(180, 0.15, 0.15, 0, 'square'),
  lowtime: () => { tone(1200, 0.08, 0.1); tone(1200, 0.08, 0.1, 0.15); },
  correct: () => { tone(660, 0.1, 0.12); tone(990, 0.2, 0.12, 0.08); },
  wrong: () => { tone(300, 0.12, 0.12, 0, 'sawtooth'); tone(220, 0.2, 0.1, 0.1, 'sawtooth'); },
  notify: () => tone(880, 0.15, 0.08),
};

export function play(name) {
  if (!settings.sound) return;
  try { SOUNDS[name]?.(); } catch { /* ignore */ }
}

// Pick the right sound for a chess.js move object, from the perspective of who moved.
export function playMove(mv, chessAfter, mine = true) {
  if (chessAfter?.inCheck()) return play('check');
  if (mv.promotion) return play('promote');
  if (mv.flags.includes('k') || mv.flags.includes('q')) return play('castle');
  if (mv.captured) return play('capture');
  play(mine ? 'move' : 'opp');
}
