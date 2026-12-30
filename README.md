# DrawBoi

Real-time multiplayer drawing and guessing party game (2–12 players) built with **Node.js**, **Express**, **Socket.IO**, and **WebRTC** voice chat.

## Features
- Shareable 6-character rooms (`/?room=CODE`), host settings, and automatic host migration
- Authoritative game state machine (`LOBBY → WORD_SELECT → DRAWING → TURN_END → GAME_END`)
- Responsive `800×600` HTML5 Canvas (Pointer Events, brush sizes, 20 colors, eraser, scanline flood fill, stroke-grouped undo, clear, live sync & late-join replay)
- Anti-spoiler guessing chat, private close-guess detection (Levenshtein), progressive letter hints, and time-based scoring
- Procedural Web Audio SFX + mute toggle
- Opt-in **WebRTC mesh voice chat** (Open Mic, Push-to-Talk via `V`, deafen, per-peer volume/mute, speaking rings, listen-only fallback)

## Run Locally
```bash
npm install
npm start
# http://localhost:3000
```
*(On Windows PowerShell with script execution restricted, use `npm.cmd install` and `npm.cmd start`.)*

## Run Tests
```bash
npm test
```

## Deploy to Render
This repo includes [render.yaml](./render.yaml) for one-click Render Web Service deployment:
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Health Check:** `/health`

For full details, see [docs/documentation.md](./docs/documentation.md) and [docs/architecture.md](./docs/architecture.md).
