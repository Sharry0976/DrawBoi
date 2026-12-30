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

### Optional: TURN Server for Voice Chat
WebRTC voice chat works out of the box on most Wi-Fi networks using Google STUN. For reliable voice across mobile data and strict firewalls, configure **one** of these providers in Render **Environment** (see [.env.example](./.env.example)):
1. **Cloudflare Realtime TURN (recommended, ephemeral keys):** `CLOUDFLARE_TURN_KEY_ID` + `CLOUDFLARE_TURN_API_TOKEN`
2. **Metered.ca TURN API:** `METERED_DOMAIN` + `METERED_API_KEY`
3. **Static TURN (coturn, Xirsys, Metered static, etc.):** `TURN_URLS` (comma-separated) + `TURN_USERNAME` + `TURN_CREDENTIAL`

TURN credentials are never exposed on a public HTTP endpoint (`/api/ice-servers` returns `404`). The server delivers ICE config only over Socket.IO (`voice:get_ice`) to sockets currently inside an active game room. Set `FORCE_TURN_RELAY=true` temporarily if you want to verify TURN relay traffic end-to-end.

For full details, see [docs/documentation.md](./docs/documentation.md) and [docs/architecture.md](./docs/architecture.md).
