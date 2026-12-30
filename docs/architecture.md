# DrawBoi — System Architecture

## 1. High-Level Architecture
**DrawBoi** runs as a **single Render Web Service** powered by **Node.js**. Express serves the static client files (`public/`) and health endpoint over HTTP, while **Socket.IO** shares the same HTTP server to handle bidirectional, real-time room state, canvas drawing strokes, and chat/guess events.

Serving the frontend and WebSocket server from the same Node.js process eliminates CORS configuration issues, simplifies deployment to a single Render service, and keeps latency low.

```mermaid
flowchart LR
    subgraph Clients["Browser Clients (2 - 12 Players per Room)"]
        D["Drawer Client (HTML5 Canvas + Socket.IO)"]
        G["Guesser Clients (Canvas Sync + Chat + Socket.IO)"]
    end

    subgraph Render["Render Web Service (Node.js)"]
        HTTP["Express HTTP Server (Static public/ + GET /health)"]
        WS["Socket.IO Server (Rooms & Event Handlers)"]
        RM["RoomManager (In-Memory Map)"]
        R["Room State Machine (Timers, Turns, Canvas History, Scores)"]
    end

    D <-->|"WebSockets / Polling Fallback"| WS
    G <-->|"WebSockets / Polling Fallback"| WS
    D -->|"GET / & Assets"| HTTP
    G -->|"GET / & Assets"| HTTP
    WS <--> RM
    RM --> R
```

---

## 2. Technology Stack
| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Runtime** | Node.js (v20+ LTS) | Fast event-driven I/O, native test runner, single-language stack |
| **HTTP Server** | Express | Serves `public/` static files and `/health` check for Render |
| **Real-Time Transport** | Socket.IO | Built-in room management (`socket.join`), automatic reconnection, heartbeat, and polling fallback |
| **Frontend** | Vanilla HTML5, CSS3, ES Modules | Zero build step, instant startup on Render, direct 60fps `<canvas>` 2D API access without framework re-render overhead |
| **State Storage** | In-Memory (`Map`) | Ephemeral rooms need no database; ultra-fast reads/writes for single-instance Render hosting |

---

## 3. Repository & Folder Structure
```text
DrawBoi/
├── docs/
│   ├── documentation.md          # Game rules, features, scoring & Saturday plan
│   ├── architecture.md           # System design, socket protocol & Render deployment
│   └── report/                   # Per-step test reports (.md + Python-servable .html)
│       ├── index.html            # Test reports dashboard (http://localhost:8000/docs/report/)
│       ├── reports.json          # Report manifest
│       ├── report-runner.js      # Browser test runner & Markdown report generator
│       └── step-00-setup.html    # Runnable HTML test & report page per step
├── training/                     # Learn-as-we-build annotated code & lesson plan
│   ├── README.md                 # Learning guide & deprecated-code comment convention
│   ├── lesson-plan.md            # Ordered Lessons 01-08 with official docs links
│   └── lessons/                  # Annotated lesson code per build milestone
├── public/                       # Static frontend served by Express
│   ├── assets/
│   │   ├── fonts/                # Self-hosted typography (if needed)
│   │   ├── icons/                # SVG tool icons (brush, bucket, eraser, undo)
│   │   └── sounds/               # Audio clips for game events
│   ├── css/
│   │   ├── base.css              # Design tokens, resets, responsive grid
│   │   ├── lobby.css             # Landing & waiting room styles
│   │   └── game.css              # Canvas, toolbar, scoreboard & chat panel
│   └── js/
│       ├── main.js               # App bootstrap, URL ?room= parsing, view router
│       ├── socket.js             # Socket.IO client wrapper
│       ├── canvas.js             # Pointer input, stroke interpolation, flood fill, undo
│       ├── ui.js                 # Scoreboard, word mask, timer & podium rendering
│       ├── chat.js               # Guess input & message feed rendering
│       └── audio.js              # SFX playback with mute preference
├── server/
│   ├── index.js                  # Express + HTTP + Socket.IO entrypoint
│   ├── config/
│   │   └── constants.js          # MIN_PLAYERS=2, MAX_PLAYERS=12, timers, rate limits
│   ├── data/
│   │   └── words.js              # Curated word bank
│   ├── game/
│   │   ├── RoomManager.js        # Room lifecycle, code generation, idle cleanup
│   │   ├── Room.js               # Room state machine, timers, turn/round rotation
│   │   ├── Player.js             # Player state (id, socketId, name, avatar, score)
│   │   ├── Scorer.js             # Guesser & drawer score calculation
│   │   └── WordService.js        # Random word picking, masks, Levenshtein close-guess
│   ├── socket/
│   │   ├── registerHandlers.js   # Connection setup, disconnect & rate-limit guards
│   │   ├── lobbyHandlers.js      # create_room, join_room, update_settings, start_game
│   │   ├── drawHandlers.js       # draw_action, clear_canvas, undo_canvas
│   │   └── chatHandlers.js       # send_guess / chat validation & broadcast
│   └── utils/
│       ├── sanitize.js           # Safe string trimming & HTML escaping
│       └── validators.js         # Runtime payload validation helpers
└── tests/
    ├── unit/                     # Unit tests (Scorer, WordService, Room state machine)
    └── integration/              # Multi-client Socket.IO integration tests
```

---

## 4. Server-Side Domain Model & State Machine

### 4.1 Room State Machine
Every `Room` instance owns a strict finite state machine driven by server-side timers (`setTimeout` / `setInterval` ticks). Clients never dictate state transitions.

```mermaid
stateDiagram-v2
    [*] --> LOBBY: Room Created
    LOBBY --> WORD_SELECT: Host starts game (players >= 2)
    WORD_SELECT --> DRAWING: Drawer picks word OR 15s timeout (auto-pick)
    DRAWING --> TURN_END: Timer hits 0 OR all guessers solved OR drawer left
    TURN_END --> WORD_SELECT: More turns/rounds remaining (after 5s)
    TURN_END --> GAME_END: All rounds complete (after 5s)
    GAME_END --> LOBBY: Host clicks Play Again
    WORD_SELECT --> LOBBY: Players drop below 2
    DRAWING --> LOBBY: Players drop below 2
```

### 4.2 Core Classes (`server/game/`)
- **`RoomManager`**
  - Maintains `rooms: Map<string, Room>`.
  - Generates collision-free 6-character uppercase alphanumeric codes (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789` — omitting ambiguous `0/O/1/I`).
  - Schedules cleanup for empty rooms after a short TTL.
- **`Room`**
  - Stores `code`, `hostId`, `players` (ordered array/map, `2 <= active <= 12`), `settings`, `phase`, `round`, `turnOrder`, `drawerIndex`, `currentWord`, `revealedIndices`, `canvasHistory[]`, and `turnTimer`.
  - Guarantees single-source-of-truth for timers (`turnEndsAt` epoch timestamp sent to clients to prevent drift).
- **`Player`**
  - Stores `id` (stable UUID), `socketId`, `name`, `avatar`, `score`, `turnScore`, `hasGuessed`, `connected`.

---

## 5. Socket.IO Event Protocol

### 5.1 Client -> Server Events
| Event | Payload | Authorization / Validation |
| :--- | :--- | :--- |
| `room:create` | `{ name, avatar }` | Validates name (2–16 chars); creates room, sets caller as host |
| `room:join` | `{ code, name, avatar }` | Validates code exists, `players.length < 12`, unique/sanitized name |
| `room:settings` | `{ rounds, drawTime, maxHints, customWords }` | **Host only**, only valid in `LOBBY`, clamped to min/max bounds |
| `game:start` | `{}` | **Host only**, requires `LOBBY` phase and `players.length >= 2` |
| `game:play_again` | `{}` | **Host only**, requires `GAME_END` phase |
| `word:select` | `{ wordIndex }` | **Active drawer only**, `WORD_SELECT` phase, `0 <= wordIndex < 3` |
| `draw:stroke` | `{ type, points, color, size }` | **Active drawer only**, `DRAWING` phase; coordinates clamped to `[0, 1]` |
| `draw:fill` | `{ x, y, color }` | **Active drawer only**, `DRAWING` phase; coordinates clamped to `[0, 1]` |
| `draw:undo` | `{}` | **Active drawer only**, `DRAWING` phase |
| `draw:clear` | `{}` | **Active drawer only**, `DRAWING` phase |
| `chat:guess` | `{ text }` | Non-drawer in `DRAWING`; free chat in `LOBBY`/`TURN_END`/`GAME_END`; rate-limited |

### 5.2 Server -> Client Events
| Event | Target | Payload |
| :--- | :--- | :--- |
| `room:joined` | Joining socket | `{ code, playerId, roomState, canvasHistory }` |
| `room:state` | Room | `{ phase, hostId, settings, players[], round, maxRounds, drawerId, turnEndsAt }` |
| `word:choices` | Active drawer | `{ words: [w1, w2, w3], expiresAt }` |
| `word:assigned` | Active drawer | `{ word }` (only sent to drawer!) |
| `word:hint` | Guessers | `{ mask }` (e.g., `"_ A _ _ _"`, updated on turn start & hint ticks) |
| `draw:action` | Room (except drawer) | `{ type, points, color, size }` or `{ type: "fill", x, y, color }` |
| `draw:sync` | Room / Late joiner | `{ canvasHistory[] }` (used on `undo`, `clear`, or mid-turn join) |
| `chat:message` | Room (or guessed subset) | `{ playerId, name, text, kind }` (`"chat" \| "system" \| "correct" \| "close"`) |
| `turn:end` | Room | `{ word, reason, scores: [{ playerId, delta, total }] }` |
| `game:end` | Room | `{ leaderboard: [{ playerId, name, avatar, score }] }` |
| `error:notice` | Single socket | `{ code, message }` (e.g., `"ROOM_FULL"`, `"NOT_FOUND"`, `"RATE_LIMITED"`) |

---

## 6. Canvas Synchronization & Undo Design
To avoid sending large base64 PNG blobs over WebSockets and keep drawing responsive:
1. **Normalized Coordinates:** The client maps pointer coordinates `(clientX, clientY)` relative to the `<canvas>` bounding box into normalized `[0.0, 1.0]` floats, assuming a fixed `4:3` logical canvas (`800 x 600`).
2. **Action-Based History:** The server appends each completed stroke, flood fill, or clear command to `room.canvasHistory` (capped, e.g., max 500 actions per turn).
3. **Live Streaming vs. Undo:**
   - While dragging, the drawer batches `pointermove` points every ~16–32ms (`draw:stroke` with `isLive: true` or stroke ID) so guessers see lines appear smoothly in real time.
   - On `draw:undo`, the server pops the last stroke/fill group from `canvasHistory` and emits `draw:sync` with the remaining history; clients clear and replay `canvasHistory` onto their `800 x 600` offscreen/main canvas in <5ms.
   - On mid-turn join or reconnect, the server sends `canvasHistory` inside `room:joined` so the newcomer immediately sees the current drawing.

---

## 7. Security & Anti-Cheat Considerations
- **Secret Word Isolation:** `room.currentWord` is never included in `room:state`. Only `word:assigned` (emitted solely to `drawer.socketId`) carries the word.
- **Role Enforcement:** Every draw handler verifies `socket.data.playerId === room.currentDrawerId` and `room.phase === "DRAWING"`.
- **Input Sanitization & Payload Bounds:**
  - Escape/render all player names and chat text using `textContent` on the client (never `innerHTML`) to prevent XSS.
  - Validate hex colors (`/^#[0-9a-fA-F]{6}$/`), clamp brush sizes (`1`–`40`), and cap `points.length` per `draw:stroke` packet.
- **Rate Limiting:** Per-socket token bucket or sliding window for `chat:guess` and `draw:*` events to prevent spam or memory exhaustion.

---

## 8. Render Hosting & Deployment Architecture
- **Service Type:** Render **Web Service** (Node.js)
- **Build Command:** `npm install`
- **Start Command:** `npm start` (`node server/index.js`)
- **Port Binding:** Server binds strictly to `process.env.PORT || 3000` on `0.0.0.0`.
- **Health Check Path:** `GET /health` returns HTTP `200` with `{ status: "ok", rooms: <count> }`.
- **Graceful Shutdown:** Handle `SIGTERM` (sent by Render on deploys/restarts) by clearing active room timers and calling `io.close()` / `server.close()`.
- **Scaling & Tier Notes:**
  - **Single Instance (Free / Starter Tier):** In-memory `RoomManager` works out of the box with zero external dependencies. Note that Render's Free tier spins down after 15 minutes of zero HTTP/WebSocket traffic (~30–50s cold start on wake).
  - **Multi-Instance Scaling (Future):** If scaled horizontally across multiple Node instances later, sticky sessions + `@socket.io/redis-adapter` + Redis state store would replace the single-process `Map`.
