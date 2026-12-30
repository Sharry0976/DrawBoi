# DrawBoi Training & Learning Guide

Welcome to the **`training/`** folder! This directory is our **learn-on-the-go companion** to the main `DrawBoi` codebase. Every major module we build for the game gets a clean, heavily annotated lesson here so you can understand *what* every line does, *why* we designed it that way, and *how* the code evolved over time.

---

## Folder Structure

```text
training/
├── README.md                          # How to use this folder + change/deprecation rules
├── lesson-plan.md                     # Step-by-step Saturday curriculum + official docs links
└── lessons/
    ├── 01-server-setup/               # Node.js, Express static serving, /health, Render PORT
    ├── 02-sockets-and-rooms/          # Socket.IO handshake, rooms (2-12 players), invite codes
    ├── 03-game-state-machine/         # Room states, server-authoritative timers, turn rotation
    ├── 04-words-and-hints/            # Word bank, underscore masks, progressive hints, Levenshtein
    ├── 05-canvas-basics/              # HTML5 <canvas>, Pointer Events, [0..1] normalization
    ├── 06-flood-fill-and-undo/        # Scanline flood fill, stroke history replay, undo sync
    ├── 07-chat-and-scoring/           # Guess verification, anti-spoiler chat, time-based scoring
    └── 08-render-deploy/              # render.yaml, SIGTERM shutdown, live WebSocket testing
```

---

## Code Evolution & Deprecation Convention (Important!)

Whenever we refactor, fix a bug, or upgrade a feature in a lesson file, we **never silently erase** the older approach. Instead, we keep the previous version commented out right inside the lesson (or in its `NOTES.md`) using this exact format:

```js
/* ============================================================================
 * PREVIOUS VERSION (DEPRECATED)
 * ----------------------------------------------------------------------------
 * Original Purpose:
 *   Used raw mouse events (`mousedown`, `mousemove`, `mouseup`) to draw strokes
 *   using pixel coordinates (`e.offsetX`, `e.offsetY`).
 *
 * Why It Was Deprecated:
 *   1. Mouse events do not unify touch/mobile or stylus input cleanly.
 *   2. Raw pixel coordinates broke when a desktop drawer (1000x750) drew for
 *      a mobile guesser (360x270) because coordinates didn't scale.
 *
 * Replaced By:
 *   Pointer Events (`pointerdown`, `pointermove`, `pointerup`) combined with
 *   normalized `[0.0 .. 1.0]` coordinates relative to the canvas bounding box.
 * ============================================================================
 *
 * canvas.addEventListener("mousemove", (e) => {
 *   drawLine(lastX, lastY, e.offsetX, e.offsetY);
 * });
 */

// === CURRENT VERSION ===
canvas.addEventListener("pointermove", (e) => {
  const point = getNormalizedPoint(e, canvas); // returns { x: 0..1, y: 0..1 }
  drawSegment(lastPoint, point);
});
```

This way, you always have a living record of **what worked, what broke, and why real-world engineering decisions changed**.

---

## Core Official Documentation Links
- **Node.js Docs:** https://nodejs.org/en/docs
- **Express Guide:** https://expressjs.com/en/starter/hello-world.html
- **Socket.IO Docs (Rooms & Events):** https://socket.io/docs/v4/
- **MDN HTML5 Canvas API:** https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API
- **MDN Pointer Events:** https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events
- **Render Node.js Deployment:** https://render.com/docs/deploy-node-express-app
