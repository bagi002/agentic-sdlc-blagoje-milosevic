# Chapter 6: Runtime View

This chapter shows the system's behaviour at runtime for the key scenarios: player registration, player login, a full two-phase player turn (both human and computer sides), and the same journey as seen from inside the React SPA (§6.5).

---

## 6.1 Player Registration

![Registration sequence](diagrams/seq-registration.svg)

The player submits a username and password. The Auth Blueprint delegates to `AuthService`, which checks uniqueness via `PlayerRepository`, hashes the password with bcrypt, and persists the new `Player`. No token is issued at registration; the player must log in separately.

**Error paths (not shown):**
- Username already taken → `409 Conflict`.
- Missing or blank fields → `400 Bad Request` (request validation before `AuthService` is called).

---

## 6.2 Player Login

![Login sequence](diagrams/seq-login.svg)

The player submits credentials. `AuthService` loads the `Player` from the database, verifies the password with bcrypt, and asks `TokenService` to issue a signed JWT. The SPA stores the token in memory and includes it as a `Bearer` header on all subsequent requests.

**Error paths (not shown):**
- Username not found or password wrong → `401 Unauthorized` (same response for both; no enumeration of valid usernames).
- Token already expired on a later request → `401 Unauthorized`.

---

## 6.3 Human Player Turn (Two-Phase Flow)

![Human turn sequence](diagrams/seq-human-turn.svg)

A turn is split into two phases so the player always sees the drawn card and refreshed mana before deciding which cards to play.

**Phase 2 — Card play (one `POST /matches/{id}/cards` per card):**
Each call runs `TurnEngine.play_card` for the active player: verifies mana, deducts cost, deals damage (Dud rule for 0-cost cards), and checks the win condition. State is persisted after every card, so a disconnection mid-turn does not lose progress.

**End of turn / start of opponent's turn:**
When the active player calls `POST /matches/{id}/end-turn`, `MatchService` calls `TurnEngine.end_turn` for that player (emitting `TurnEnded` and advancing the active player pointer to the opponent), then immediately calls `TurnEngine.begin_turn` for the opponent. `begin_turn` gains the opponent's mana slot, refills their mana, and draws their card, applying Bleeding Out or Overload as needed. If Bleeding Out reduces the opponent's health to ≤ 0, `begin_turn` raises `GameWon` and sets `Match.status` to `FINISHED` — the opponent loses at the start of their own turn without getting to play. Otherwise, the match is saved with the opponent as active player in `PLAY` phase and the response contains the full updated state so the opponent's SPA can display their new hand and mana straight away.

**Error paths (not shown):**
- Not the player's turn → `403 Forbidden`.
- Insufficient mana for the chosen card → `422 Unprocessable Entity`.
- Match already finished → `409 Conflict`.

---

## 6.4 Computer Opponent Turn (PvC)

![Computer turn sequence](diagrams/seq-computer-turn.svg)

The computer's entire turn runs synchronously inside the same HTTP request as the human's `POST /matches/{id}/end-turn`. No second request is needed.

After ending the human's turn, `MatchService` calls `TurnEngine.begin_turn` for the computer (mana slot gain, mana refill, card draw). If Bleeding Out fires and reduces the computer's health to ≤ 0, `begin_turn` raises `GameWon`, the match is saved as `FINISHED`, and the response is returned immediately — the computer loses at the start of its turn without playing any cards. Otherwise, `MatchService` enters a loop driven by `ComputerAI.next_card`: on each iteration, `ComputerAI` inspects the computer's current `PlayerState` and returns the single highest-cost card it can still afford, or `None` if no card is affordable. `MatchService` calls `TurnEngine.play_card` for each returned card, which deducts mana and deals damage, so mana is correctly reduced before the next card is selected. The loop exits when `ComputerAI` returns `None` or the win condition is met.

After the loop, `MatchService` calls `TurnEngine.end_turn` for the computer, then `TurnEngine.begin_turn` for the human player, so the single response already contains the human's new hand and mana for their next turn.

---

## 6.5 Frontend: From Login to Game Over (React SPA)

This scenario follows one player through the SPA building blocks of §5.4. Steps marked **(planned)** are the target behaviour; the rest is what the code does today.

**1. Open the app.** The browser requests `/`. nginx returns `index.html` (`try_files` fallback) and the bundle; React Router redirects `/` to `/login`.

**2. Log in.** `LoginPage` checks that the password is not empty ("Password is required"), then sends `POST /api/auth/login`. nginx strips `/api` and forwards to `POST /auth/login` (§6.2).
- `200` → `setToken(token)` stores the JWT in the session module (memory only); **(planned)** the username typed in the form is kept next to it for the header. Navigate to `/matches`.
- `401` → "Invalid username or password." stays on the page.
- **(planned)** A link leads to `/register`; `RegisterPage` links back to `/login`.

**3. Guarded route (planned).** The route guard around `/matches` and `/matches/:id` reads the session module. No token (first visit, page reload, or after logout) → `<Navigate to="/login" replace />`. With a token, the page renders inside the App Header (player name + **Logout**).

**4. Create or join a match.** `MatchesPage` sends `POST /api/matches {mode}` with the `Bearer` header; `201` → navigate to `/matches/{match_id}`. **(planned)** A "Join match" field sends `POST /api/matches/{id}/join` and navigates to the same view on success; `404` / `409` are shown as readable messages — including `409 CANNOT_JOIN_OWN_MATCH` when the player tries to join a match they created (§5.3 Join flow).

**5. Match view and polling.** `MatchPage` loads `GET /api/matches/{id}`. The viewer is the player entry that carries `hand`; it is the viewer's turn when `active_player_id` equals the viewer's `player_id`. While it is **not** the viewer's turn, a 2-second `setInterval` re-loads the match; the interval is cleared as soon as the turn passes to the viewer or the page unmounts.

**6. Play cards.** Each card button sends `POST /api/matches/{id}/cards {card_index}`.
- `200` → the returned state replaces the view, except the viewer's hand: `MatchPage` takes the hand already on screen and removes the played card by index (`withPlayedCardRemoved`). The API already returns the viewer's updated hand, so this local step is redundant (TD-07).
- `422` → "Card costs X mana but you only have Y." (`role="alert"`).
- **(planned)** The `events` of the response (`CardPlayed`, `PlayerDamaged`; a Dud is `CardPlayed` without `PlayerDamaged`) drive the board animations and the damage indicator (§8.6); they are not listed as text (the event log was dropped on the user's decision).

**7. End the turn.** **End Turn** (shown only on the viewer's turn) sends `POST /api/matches/{id}/end-turn`. The response is the next state; in PvC it already contains the computer's whole turn (§6.4) and the viewer's new hand and mana. In PvP the view starts polling until the opponent ends their turn. **(planned)** The returned `events` (the computer's `CardPlayed`, `BleedingOut`, `CardDiscarded` for Overload, `TurnEnded`) show the player what happened during the computer's turn through the board: the computer's cards are revealed in the play area and damage appears on the health bars (§8.6).

**Board and animations (planned).** Steps 5–7 are rendered on the game board (§8.6): the played card flies from the bottom hand to the centre, a damage indicator appears on the hit player's health bar, a drawn card slides into the hand, and after End Turn in PvC the computer's played cards (from the `CardPlayed` events) are revealed briefly in the play area. The state is applied first; animations are skipped under `prefers-reduced-motion`.

**8. Game over (planned).** When the state has `status: FINISHED` (after a card play, after end-turn, or discovered by polling), `MatchPage` shows a banner — "You won" if the match view's `winner_id` is the viewer, otherwise "You lost" (the banner ignores the `GameWon` event; `winner_id` is persisted, so a reload or a poll shows the same banner, ADR-008) — disables all card buttons and End Turn, and stops polling.

**9. Errors and logout (planned).** Any `401` (expired or missing token) clears the session and navigates to `/login`. **Logout** in the header does the same on purpose. Reloading the browser tab also empties the in-memory session, so the guard sends the player to `/login` (R-06, TD-06).
