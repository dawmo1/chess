// Bot personalities. Strength comes from Stockfish's Skill Level, search depth
// and a dash of deliberate randomness for the weakest bots.
import { engine, uciToMove } from './engine.js';
import { bestMove as simpleBest } from './simple-ai.js';

export const BOTS = [
  { id: 'pip', name: 'Pip', avatar: '🐣', rating: 250, blurb: 'Just learned how the horsey moves. Be gentle!', random: 0.55, simple: 1,
    lines: { hi: 'Hi! Which one is the horsey again?', win: 'I won?! Wow!!', lose: 'Good game! You\'re really good!', move: ['Ooh, shiny piece!', 'Is this a good move?', 'Wheee!'] } },
  { id: 'marmalade', name: 'Marmalade', avatar: '🐱', rating: 500, blurb: 'A cat who mostly naps on the board. Occasionally pounces.', random: 0.3, simple: 1,
    lines: { hi: 'Mrrrow. Let\'s play.', win: 'Purrrfect.', lose: '*knocks your king off the table anyway*', move: ['*yawns*', 'Mrrp?', '*stares at your queen*'] } },
  { id: 'rusty', name: 'Rusty', avatar: '🤠', rating: 800, blurb: 'Cowboy who loves an early queen raid. Yeehaw!', skill: 0, depth: 3, random: 0.12,
    lines: { hi: 'Howdy, partner! Draw!', win: 'This board ain\'t big enough for the both of us.', lose: 'Well I\'ll be. Nice shootin\'.', move: ['Giddy up!', 'Yeehaw!', 'Hold your horses...'] } },
  { id: 'luna', name: 'Luna', avatar: '🌙', rating: 1100, blurb: 'Plays dreamy, positional chess. Sometimes drifts off.', skill: 3, depth: 5, random: 0.05,
    lines: { hi: 'The stars say this will be a lovely game.', win: 'The moon always wins in the end.', lose: 'You shine brightly tonight.', move: ['Mmm, interesting.', 'How poetic.', 'The night is young.'] } },
  { id: 'galahad', name: 'Sir Galahad', avatar: '🛡️', rating: 1400, blurb: 'A noble knight. Honorable, solid, and hard to break.', skill: 7, depth: 7,
    lines: { hi: 'En garde! May the worthier player prevail.', win: 'Victory, with honor.', lose: 'I yield. Well fought!', move: ['For the realm!', 'A worthy move.', 'Hold the line!'] } },
  { id: 'vex', name: 'Vex', avatar: '🦊', rating: 1700, blurb: 'Tricky fox who sets traps and loves a gambit.', skill: 11, depth: 9,
    lines: { hi: 'Let\'s see if you can spot my traps...', win: 'Outfoxed!', lose: 'Clever. Very clever.', move: ['Hehe.', 'Are you sure about that?', 'Watch your step...'] } },
  { id: 'gizmo', name: 'Gizmo', avatar: '🤖', rating: 2000, blurb: 'Calculating machine. Expert level.', skill: 15, depth: 11,
    lines: { hi: 'BEEP. INITIALIZING CHESS PROTOCOL.', win: 'CHECKMATE ACHIEVED. GG.', lose: 'ERROR: UNEXPECTED DEFEAT. GG.', move: ['COMPUTING...', 'PROBABILITY ADJUSTED.', 'INTERESTING.'] } },
  { id: 'oracle', name: 'Oracle', avatar: '🔮', rating: 2500, blurb: 'Sees twenty moves ahead. Grandmaster strength.', skill: 19, movetime: 900,
    lines: { hi: 'I already know how this ends.', win: 'As foretold.', lose: 'This... was not foreseen.', move: ['As I predicted.', 'Hmm.', 'I see it.'] } },
  { id: 'leviathan', name: 'Leviathan', avatar: '🐉', rating: 3200, blurb: 'Full-strength Stockfish 19. Good luck.', skill: 20, movetime: 2000,
    lines: { hi: 'You dare challenge me?', win: 'Inevitable.', lose: 'IMPOSSIBLE!', move: ['...', 'Futile.', 'Your position crumbles.'] } },
];

export const botById = (id) => BOTS.find((b) => b.id === id) || BOTS[3];

export async function botMove(bot, chess) {
  const legal = chess.moves({ verbose: true });
  if (!legal.length) return null;
  if (bot.random && Math.random() < bot.random) {
    // weak bots: prefer captures a little when playing "randomly"
    const caps = legal.filter((m) => m.captured);
    const pool = caps.length && Math.random() < 0.5 ? caps : legal;
    const m = pool[Math.floor(Math.random() * pool.length)];
    return { from: m.from, to: m.to, promotion: m.promotion };
  }
  if (bot.simple) {
    const m = simpleBest(chess, bot.simple);
    return { from: m.from, to: m.to, promotion: m.promotion };
  }
  const res = await engine.analyze(chess.fen(), {
    depth: bot.depth, movetime: bot.movetime,
    options: { 'Skill Level': bot.skill ?? 20 },
  });
  if (!res || !res.bestmove) {
    const m = legal[0];
    return { from: m.from, to: m.to, promotion: m.promotion };
  }
  return uciToMove(res.bestmove);
}
