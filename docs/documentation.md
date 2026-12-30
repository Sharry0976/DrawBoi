# DrawBoi — Game Documentation

## 1. Overview
**DrawBoi** is a real-time, browser-based multiplayer drawing and guessing game built with **Node.js** and hosted on **Render**. One player draws a secret word on a shared canvas while other players race to guess the word in chat to earn points.

- **Genre:** Real-time multiplayer party / Pictionary-style guessing game
- **Platform:** Web browser (desktop & mobile responsive)
- **Player Capacity:** **2 to 12 players** per room (`MIN_PLAYERS = 2`, `MAX_PLAYERS = 12`)
- **Hosting Target:** Render Web Service (Node.js)

---

## 2. Core Features & Requirements

### 2.1 Rooms & Lobby
- **Create Room:** Generates a unique 6-character room code (e.g., `DB7K2P`) and a shareable invite link (`/?room=DB7K2P`).
- **Join Room:** Players enter a nickname (2–16 characters), pick an avatar/color, and join via room code or invite link.
- **Player Limits:**
  - Cannot start a game with fewer than **2** players.
  - Rejects new joins once a room reaches **12** players (returns clear `"Room is full"` message).
- **Host Controls:** The room creator is the initial host. If the host disconnects, host privileges automatically transfer to the next longest-connected player.
  - Configurable settings (editable in Lobby):
    - **Rounds:** `2` – `6` (default: `3`)
    - **Draw Time:** `45s`, `60s`, `80s`, `100s`, `120s` (default: `80s`)
    - **Word Choices:** `3` words offered per turn
    - **Max Hints:** `0` – `3` revealed letters per turn (default: `2`)
    - **Custom Words:** Optional comma-separated custom word list (with option to mix with default word bank or use exclusively)

### 2.2 Gameplay Loop
Each **Round** consists of every connected player taking **one turn** as the drawer.

1. **Lobby (`LOBBY`)**
   - Players wait, customize avatars, and chat.
   - Host clicks **Start Game** once `players.length >= 2`.
2. **Word Selection (`WORD_SELECT`)**
   - Server selects the current drawer and sends **3 candidate words** privately to that drawer only.
   - Countdown: **15 seconds**. If the drawer does not choose in time, the server auto-selects one of the 3 words.
3. **Drawing & Guessing (`DRAWING`)**
   - Drawer sees the secret word and gets access to the drawing toolbar.
   - Guessers see a masked hint (e.g., `_ _ _ _ _`, preserving spaces/hyphens for multi-word prompts).
   - **Progressive Hints:** At configured intervals (e.g., 50% and 25% of remaining time), the server reveals 1 random unrevealed letter in the mask.
   - **Real-Time Canvas Sync:** Every stroke, fill, undo, and clear action is broadcast to all players in the room.
   - **Early Turn End:** If all non-drawing players guess the word before the timer expires, the turn ends immediately.
4. **Turn Summary (`TURN_END`)**
   - Server reveals the secret word to everyone, displays points earned during the turn, and pauses for **5 seconds** before rotating to the next drawer.
5. **Game End (`GAME_END`)**
   - After all rounds complete, display the final podium (1st, 2nd, 3rd) and full scoreboard.
   - Host can click **Play Again** to return everyone to the `LOBBY` with reset scores.

---

## 3. Canvas & Drawing Tools
To ensure a smooth experience on both mouse and touch screens:
- **Pointer Events API** (`pointerdown`, `pointermove`, `pointerup`) for unified mouse, touch, and stylus support.
- **Logical Coordinate Normalization:** Canvas draws on a fixed aspect ratio (e.g., `800 x 600` logical space) and transmits normalized `[0..1]` coordinates so strokes look identical across different screen resolutions.
- **MVP Drawing Tools:**
  - **Brush** (4–5 preset stroke sizes: XS, S, M, L, XL)
  - **Color Palette** (16–20 curated colors + black/white)
  - **Eraser** (paints background color `#FFFFFF`)
  - **Flood Fill (Bucket)** (scanline flood-fill in logical canvas buffer)
  - **Undo** (step-based stroke history undo)
  - **Clear Canvas** (wipes canvas for everyone)

---

## 4. Guessing, Chat & Anti-Cheat Rules
- **Authoritative Server:** The secret word is stored **only on the server** and sent **only to the active drawer**. Guessers only receive the character mask (`_`).
- **Guess Normalization:** Input is trimmed, lowercased, and whitespace-normalized before comparison.
- **Close Guess Detection:** If a guess has a Levenshtein edit distance of `1` (or `2` for words ≥ 7 characters), the server sends a private system notice (`"Close!"`) only to that player without revealing the guess to the room.
- **Spoiler Prevention:**
  - Correct guesses are **not** echoed to public chat; instead, the server broadcasts `"<Player> guessed the word!"`.
  - Players who have already guessed can still chat, visible only to the drawer and other players who have already guessed (or muted until turn end).
  - The active drawer cannot send guess chat messages during their drawing turn.

---

## 5. Scoring System
Points reward **fast accurate guesses** and **clear drawings**:

- **Guesser Points:**
  $$\text{Points} = 100 + \left\lfloor 400 \times \frac{\text{timeRemaining}}{\text{drawTime}} \right\rfloor$$
  - Fastest guesses earn up to `500` points; last-second guesses still earn at least `100` points.
- **Drawer Points:**
  $$\text{DrawerPoints} = \left\lfloor 300 \times \frac{\text{correctGuessers}}{\text{eligibleGuessers}} \right\rfloor$$
  - `0` points if nobody guesses the word; up to `300` points if everyone guesses it.

---

## 6. Edge Cases & Resilience
- **Drawer Disconnects Mid-Turn:** Server immediately ends the current turn (reveals the word, awards any points already earned) and advances to the next drawer.
- **Guesser Joins Mid-Turn:** Player enters in spectator/guesser mode for the active turn and receives the full current canvas stroke history plus the current word mask/timer.
- **Player Count Drops Below 2:** If an active game drops to `1` player, the server aborts the match cleanly and returns the room to `LOBBY` with a `"Waiting for at least 2 players"` notice.
- **Inactivity / Empty Rooms:** Empty rooms are garbage-collected after a short grace period (e.g., 60 seconds) to keep memory usage bounded on Render.
- **Rate Limiting:** Throttle chat submissions (e.g., max 5 messages / 3 seconds) and clamp malformed/oversized stroke payloads.

---

## 7. Scope Breakdown: MVP vs. Post-MVP

### MVP (Saturday Target)
- [x] Folder structure & documentation
- [ ] Express + Socket.IO server with `/health` endpoint for Render
- [ ] Room creation, 6-char room code, invite link (`?room=CODE`), 2–12 player enforcement
- [ ] Lobby with host settings (rounds, draw time) & host auto-migration
- [ ] Core game loop (`LOBBY` -> `WORD_SELECT` -> `DRAWING` -> `TURN_END` -> `GAME_END`)
- [ ] Responsive HTML5 Canvas with Brush, Color Palette, Eraser, Fill, Undo, Clear
- [ ] Real-time guess checking, close-guess feedback, progressive letter hints, scoring
- [ ] Sound effects (turn start, correct guess, timer tick) with mute toggle
- [ ] Deployed & tested live on Render

### Post-MVP (Future Enhancements)
- [ ] Public matchmaking / "Quick Play" room browser
- [ ] Vote-kick or mute abusive players
- [ ] Word categories (Animals, Movies, Tech, Food, Custom Packs)
- [ ] Save/download canvas drawing as PNG at turn end
- [ ] Reactions (thumbs up / thumbs down) on drawings

---

## 8. Saturday Build Plan (Suggested Order)
1. **Project Init (~30 min):** Initialize `package.json`, install `express` and `socket.io`, configure `.gitignore`, `.env.example`, and `render.yaml`.
2. **Server Core (~90 min):** Implement `constants.js`, `words.js`, `Player.js`, `WordService.js`, `Scorer.js`, `Room.js`, and `RoomManager.js`.
3. **Socket Layer (~60 min):** Wire `lobbyHandlers.js`, `drawHandlers.js`, and `chatHandlers.js` with input validation.
4. **Frontend UI & Canvas (~120 min):** Build `index.html`, CSS layout (responsive mobile + desktop), `canvas.js` (pointer events, flood fill, undo), `chat.js`, and `ui.js`.
5. **Multiplayer Testing (~45 min):** Test locally with multiple browser tabs (2+ players, disconnects, full turns, late join).
6. **Deploy to Render (~30 min):** Connect GitHub repo to Render Web Service, verify WebSockets and health check on live URL.
