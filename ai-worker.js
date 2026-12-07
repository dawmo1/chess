import { Chess } from './vendor/chess.js';
import { bestMove } from './ai.js';

self.onmessage = (e) => {
  const { fen, depth } = e.data;
  const game = new Chess(fen);
  const m = bestMove(game, depth);
  self.postMessage(m ? { from: m.from, to: m.to, promotion: m.promotion } : null);
};
