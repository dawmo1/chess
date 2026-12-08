# ♞ Knight Club

Free, open-source chess site that runs in your browser: play friends with a link, take on bots, solve puzzles, and get a full Game Review. No accounts and no server.

**Play:** https://dawmo1.github.io/chess/

## Features
- **Play a friend online.** Create a room and give your friend the 4-letter code (or send the link). Peer-to-peer, with bullet/blitz/rapid/classical time controls, premoves, chat with quick messages, draw offers, takeback requests, abort, resign, rematch, and reconnect after a refresh.
- **Bots.** Nine personalities from 250 to 3200, powered by Stockfish 19 (WASM), with hints, takebacks and a bot rating.
- **Puzzles.** About 3,900 rated puzzles with your own puzzle rating, hints, solutions and streaks, plus **Puzzle Rush** (3 minutes, 3 strikes).
- **Game Review.** Every move is classified (Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder), with accuracy scores, an evaluation graph and best-move arrows.
- **Analysis board.** Live Stockfish with the top 3 lines, an eval bar, PGN/FEN import and export, and side variations.
- **Opening names.** About 3,800 named openings.
- **Board.** Smooth animations, drag or click to move, right-click arrows and highlights, 8 board themes, sounds, and a mobile layout.
- **My Games.** Every finished game is saved in your browser so you can review or analyze it later.

## Run locally
```bash
python3 -m http.server 8000
```
Open http://localhost:8000.

## Credits & licenses
This project is GPL-3.0 (see `LICENSE`), because it bundles:
- [Stockfish](https://stockfishchess.org) 19 via [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0)
- "cburnett" chess pieces by Colin M.L. Burnett (GPL), via [chessground](https://github.com/lichess-org/chessground)
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2), [PeerJS](https://peerjs.com) (MIT)
- Puzzles: [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0)
- Opening names: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0)
