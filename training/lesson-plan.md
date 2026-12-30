# DrawBoi — Saturday Lesson Plan

This lesson plan tracks each concept we will learn and implement in order. Each lesson corresponds to a directory under [lessons/](file:///d:/Development%20Project/Github%20Project/Games/Web%20Based/DrawBoi/training/lessons) and pairs with a test report in [docs/report/](file:///d:/Development%20Project/Github%20Project/Games/Web%20Based/DrawBoi/docs/report).

---

## Lesson 01 — Node.js, Express & Render Health Check
- **Target Files:** `server/index.js`, `server/config/constants.js`
- **Training Folder:** `training/lessons/01-server-setup/`
- **What You Will Learn:**
  - Creating an HTTP server with Express that serves static files from `public/`
  - Why Render requires binding to `process.env.PORT` on `0.0.0.0`
  - Adding a `GET /health` endpoint and `SIGTERM` graceful shutdown
- **Reference Docs:**
  - [Express Static Files](https://expressjs.com/en/starter/static-files.html)
  - [Node.js Process Signals](https://nodejs.org/api/process.html#signal-events)
- **Status:** `Pending (Saturday)`

---

## Lesson 02 — Socket.IO Basics, Rooms & 2–12 Player Lobby
- **Target Files:** `server/game/RoomManager.js`, `server/game/Player.js`, `server/socket/lobbyHandlers.js`
- **Training Folder:** `training/lessons/02-sockets-and-rooms/`
- **What You Will Learn:**
  - How WebSockets differ from HTTP polling and how Socket.IO rooms work
  - Generating collision-free 6-character room codes & `/?room=CODE` deep links
  - Enforcing `MIN_PLAYERS = 2` and `MAX_PLAYERS = 12` on the server
  - Auto-migrating host privileges when the original host disconnects
- **Reference Docs:**
  - [Socket.IO Rooms](https://socket.io/docs/v4/rooms/)
  - [Socket.IO Emit Cheatsheet](https://socket.io/docs/v4/emit-cheatsheet/)
- **Status:** `Pending (Saturday)`

---

## Lesson 03 — Server-Authoritative Game State Machine
- **Target Files:** `server/game/Room.js`
- **Training Folder:** `training/lessons/03-game-state-machine/`
- **What You Will Learn:**
  - Finite state machines (`LOBBY` → `WORD_SELECT` → `DRAWING` → `TURN_END` → `GAME_END`)
  - Why timers must live on the server (`turnEndsAt` timestamps prevent client clock drift)
  - Handling edge cases: drawer disconnects mid-turn, player count drops below 2
- **Reference Docs:**
  - [MDN Date.now()](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/now)
  - [Node.js Timers](https://nodejs.org/api/timers.html)
- **Status:** `Pending (Saturday)`

---

## Lesson 04 — Word Bank, Hint Masks & Close-Guess Matching
- **Target Files:** `server/data/words.js`, `server/game/WordService.js`
- **Training Folder:** `training/lessons/04-words-and-hints/`
- **What You Will Learn:**
  - Keeping the secret word strictly server-side (never leaking it in `room:state`)
  - Generating underscore masks (`_ _ _ _ _`) and progressive timed hints
  - Implementing Levenshtein edit distance for `"You're close!"` feedback
- **Reference Docs:**
  - [String Normalization (MDN)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/normalize)
- **Status:** `Pending (Saturday)`

---

## Lesson 05 — HTML5 Canvas Drawing & Normalized Coordinates
- **Target Files:** `public/js/canvas.js`, `server/socket/drawHandlers.js`
- **Training Folder:** `training/lessons/05-canvas-basics/`
- **What You Will Learn:**
  - Using Pointer Events (`pointerdown`, `pointermove`, `pointerup`) for mouse + touch
  - Normalizing pointer positions to `[0.0 .. 1.0]` for cross-device screen parity
  - Throttling/batching stroke packets so WebSockets stay smooth at 60fps
- **Reference Docs:**
  - [MDN CanvasRenderingContext2D](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D)
  - [MDN Pointer Events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events)
- **Status:** `Pending (Saturday)`

---

## Lesson 06 — Flood Fill, Undo Stack & Mid-Turn Canvas Sync
- **Target Files:** `public/js/canvas.js`, `server/socket/drawHandlers.js`
- **Training Folder:** `training/lessons/06-flood-fill-and-undo/`
- **What You Will Learn:**
  - Scanline flood fill algorithm on `ImageData` pixel buffers
  - Action-based canvas history (`canvasHistory[]`) vs sending heavy PNG snapshots
  - Replaying stroke history for `Undo` and late-joining guessers
- **Reference Docs:**
  - [MDN Pixel Manipulation with Canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Pixel_manipulation_with_canvas)
- **Status:** `Pending (Saturday)`

---

## Lesson 07 — Guessing Chat, Anti-Spoiler Rules & Scoring
- **Target Files:** `server/game/Scorer.js`, `server/socket/chatHandlers.js`, `public/js/chat.js`
- **Training Folder:** `training/lessons/07-chat-and-scoring/`
- **What You Will Learn:**
  - Time-decay scoring for guessers and participation-based scoring for the drawer
  - Preventing spoilers in chat and escaping text safely (`textContent` vs `innerHTML`)
  - Per-socket rate limiting against chat spam
- **Reference Docs:**
  - [MDN Node.textContent (XSS Prevention)](https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent)
- **Status:** `Pending (Saturday)`

---

## Lesson 08 — Testing, Polish & Render Deployment
- **Target Files:** `render.yaml`, `tests/`, `docs/report/`
- **Training Folder:** `training/lessons/08-render-deploy/`
- **What You Will Learn:**
  - Writing unit tests (`node --test`) and browser-runnable HTML test reports
  - Configuring `render.yaml` and verifying live WebSockets on Render
  - Understanding Render Free-tier spin-down & horizontal scaling constraints
- **Reference Docs:**
  - [Node.js Test Runner](https://nodejs.org/api/test.html)
  - [Render Blueprint Spec (`render.yaml`)](https://render.com/docs/blueprint-spec)
