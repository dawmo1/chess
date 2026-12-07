# ♞ Knight Club

Free, open-source chess you can play with friends in the browser. No accounts, no server to run.

**Play:** https://dawmo1.github.io/chess-with-friends/

## Features
- **Play a friend online** — create a game, send the invite link, play in real time (peer-to-peer via WebRTC/PeerJS)
- Time controls (bullet, blitz, rapid, classical, unlimited) with increments
- Chat, draw offers, resign, rematch (colors swap)
- **Play the computer** — Easy / Medium / Hard
- **Pass & play** on one device, with optional auto-flip
- Click or drag to move, legal-move hints, promotion picker, captured pieces, move list with replay (← → keys), PGN export

## How online play works
The host's browser opens a PeerJS connection using a random game ID; the invite link (`?join=<id>`) connects your friend directly to you. Keep your tab open while you play — if either side refreshes, it reconnects and resyncs the game.

## Run locally
Any static server works:
```bash
python3 -m http.server 8000
```
then open http://localhost:8000.

## Credits
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2) for move rules
- [PeerJS](https://peerjs.com) (MIT) for peer-to-peer connections
