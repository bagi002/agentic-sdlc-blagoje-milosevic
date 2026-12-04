# Chapter 6: Runtime View

This chapter shows the system's behaviour at runtime for the key scenarios: player registration, player login, a full two-phase player turn (both human and computer sides), the same journey as seen from inside the React SPA (§6.5), and the navigation through the main menu, the guide and a rematch (§6.6).

---

## 6.1 Player Registration

![Registration sequence](diagrams/seq-registration.svg)

The player submits a username and password. The Auth Blueprint delegates to `AuthService`, which checks uniqueness via `PlayerRepository`, hashes the password with bcrypt, and persists the new `Player`. No token is issued at registration; the player must log in separately.

**Error paths (not shown):**
- Username already taken → `409 Conflict`.
- Missing or blank username, or missing or empty password → `400 Bad Request` (checked before `AuthService` is called).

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

A turn is split into two phases so the player always sees the drawn card and the new mana before deciding which cards to play.

**Phase 2 — Card play (one `POST /matches/{id}/cards` per card):**
Each call runs `TurnEngine.play_card` for the active player: verifies mana, deducts cost, deals damage to the opponent or heals the player, depending on the `target` (a 0-cost card does neither), and checks the win condition. State is persisted after every card, so a disconnection mid-turn does not lose progress.

**End of turn / start of opponent's turn:**
When the active player calls `POST /matches/{id}/end-turn`, `MatchService` calls `TurnEngine.end_turn` for that player (emitting `TurnEnded` and advancing the active player pointer to the opponent), then immediately calls `TurnEngine.begin_turn` for the opponent. `begin_turn` gains the opponent's mana slot and up to 3 mana, and draws their card, applying Bleeding Out or Overload as needed. If Bleeding Out reduces the opponent's health to ≤ 0, `begin_turn` raises `GameWon` and sets `Match.status` to `FINISHED` — the opponent loses at the start of their own turn without getting to play. Otherwise, the match is saved with the opponent as active player in `PLAY` phase and the response contains the full updated state so the opponent's SPA can display their new hand and mana straight away.

**Error paths (not shown):**
- Not the player's turn → `403 Forbidden`.
- Insufficient mana for the chosen card → `422 Unprocessable Entity`.
- Match already finished, or no opponent has joined yet → `409 Conflict`.

The checks run in the order given in §8.1.

---

## 6.4 Computer Opponent Turn (PvC)

![Computer turn sequence](diagrams/seq-computer-turn.svg)

The computer's entire turn runs synchronously inside the same HTTP request as the human's `POST /matches/{id}/end-turn`. No second request is needed.

After ending the human's turn, `MatchService` calls `TurnEngine.begin_turn` for the computer (mana slot gain, 3 mana, card draw). If Bleeding Out fires and reduces the computer's health to ≤ 0, `begin_turn` raises `GameWon`, the match is saved as `FINISHED`, and the response is returned immediately — the computer loses at the start of its turn without playing any cards. Otherwise, `MatchService` enters a loop driven by `ComputerAI.next_card`: on each iteration, `ComputerAI` inspects the computer's current `PlayerState` and the human's health and returns the next card with its target, or `None` if no card is affordable (§5.3 *Computer strategy*). `MatchService` calls `TurnEngine.play_card` for each returned card, which deducts mana and deals damage or heals, so mana is correctly reduced before the next card is selected. The loop exits when `ComputerAI` returns `None` or the win condition is met.

If the match is still `ACTIVE` after the loop, `MatchService` calls `TurnEngine.end_turn` for the computer, then `TurnEngine.begin_turn` for the human player, so the single response already contains the human's new hand and mana for their next turn.

The same computer turn runs inside `POST /matches` and `POST /matches/{id}/rematch` when the computer is chosen as the starting player (§5.3 *Starting player*).

---

## 6.5 Frontend: From Login to Game Over (React SPA)

This scenario follows one player through the SPA building blocks of §5.4.

**1. Open the app.** The browser requests `/`. nginx returns `index.html` (`try_files` fallback) and the bundle; React Router redirects `/` to `/login`. With a token in the session module, `/` redirects to `/menu` instead (§6.6).

**2. Log in.** `LoginPage` checks that the password is not empty ("Password is required"), then sends `POST /api/auth/login`. nginx strips `/api` and forwards to `POST /auth/login` (§6.2).
- `200` → `setSession(token, username)` stores the JWT and the username typed in the form in the session module (memory only). Navigate to the location the route guard kept, otherwise to `/menu` (§6.6).
- `401` → "Invalid username or password." stays on the page.
- A link leads to `/register`; `RegisterPage` links back to `/login`. Another link leads to the public `/guide`.

**3. Guarded route.** The route guard around `/menu`, `/matches` and `/matches/:id` reads the session module. No token (first visit, page reload, or after logout) → `<Navigate to="/login" replace />`. With a token, the page renders inside the App Header (**Main menu** link, player name, **Logout**).

**4. Create or join a match.** `MatchesPage` sends `POST /api/matches {mode}` with the `Bearer` header; `201` → navigate to `/matches/{match_id}`. A "Join match" field sends `POST /api/matches/{id}/join` and navigates to the same view on success; `404` / `409` are shown as readable messages — including `409 CANNOT_JOIN_OWN_MATCH` when the player tries to join a match they created (§5.3 Join flow).

**5. Match view and polling.** `MatchPage` loads `GET /api/matches/{id}`. The viewer is the player entry that carries `hand`; it is the viewer's turn when `active_player_id` equals the viewer's `player_id`. While it is **not** the viewer's turn, a 2-second `setInterval` re-loads the match; the interval is cleared as soon as the turn passes to the viewer or the page unmounts.

**Waiting for an opponent.** The creator of a PvP match is the active player from the start, so the rule above alone would not poll for them. While the opponent's entry has `player_id: null`, the page shows "Waiting for an opponent" with the match ID and a **Copy match ID** button, disables the cards and **End Turn**, and polls every 2 seconds. The join chooses the starting player and runs their start of turn (§5.3). If it is the creator, the first poll after it brings the drawn card and 1 mana; the page then shows "Your turn", enables the controls and stops polling. Otherwise it shows "Opponent's turn" and keeps polling.

**6. Play cards.** The player drags a card onto the opponent's side to attack or onto their own side to heal, or selects the card and then one of the two sides (§8.6 *Playing a card*). The page sends `POST /api/matches/{id}/cards {card_index, target}`.
- `200` → the returned state replaces the view, including the viewer's hand as returned by the API.
- `422` → "Card costs X mana but you only have Y." (`role="alert"`).
- The `events` of the response (`CardPlayed`, `PlayerDamaged`, `PlayerHealed`; a Dud is `CardPlayed` alone) drive the board animations and the damage and healing indicators (§8.6); they are not listed as text (the event log was dropped on the user's decision).

**7. End the turn.** **End Turn** (shown only on the viewer's turn) sends `POST /api/matches/{id}/end-turn`. The response is the next state; in PvC it already contains the computer's whole turn (§6.4) and the viewer's new hand and mana. In PvP the view starts polling until the opponent ends their turn. The returned `events` (the computer's `CardPlayed`, `BleedingOut`, `CardDiscarded` for Overload, `TurnEnded`) show the player what happened during the computer's turn through the board: the computer's cards are revealed in the play area and damage and healing appear on the health bars (§8.6).

**Board and animations.** Steps 5–7 are rendered on the game board (§8.6): the played card flies from the bottom hand to the centre, a damage indicator appears on the hit player's health bar, a drawn card slides into the hand, and after End Turn in PvC the computer's played cards (from the `CardPlayed` events) are revealed briefly in the play area. The state is applied first; animations are skipped under `prefers-reduced-motion`.

**8. Game over.** When the state has `status: FINISHED` (after a card play, after end-turn, or discovered by polling), `MatchPage` shows a banner — "You won" if the match view's `winner_id` is the viewer, otherwise "You lost" (the banner ignores the `GameWon` event; `winner_id` is persisted, so a reload or a poll shows the same banner, ADR-008) — disables all card tiles and End Turn, and stops the turn polling. Under the banner it shows **Rematch** and **Main menu** (§6.6).

**9. Errors and logout.** Any `401` (expired or missing token) clears the session and navigates to `/login`. **Logout** in the header does the same on purpose. Reloading the browser tab also empties the in-memory session, so the guard sends the player to `/login` (R-06, TD-06).

---

## 6.6 Main Menu, Guide and Rematch

This scenario shows the navigation around a match (§5.4 MenuPage, GuidePage, game-over actions; §5.3 Rematch flow; ADR-009).

**1. Landing on the menu.** After a successful login, `LoginPage` navigates to `/menu` (or to the guarded page the player originally requested). Opening `/` with a session also redirects to `/menu`; without a session `/` still goes to `/login`. `/menu` is guarded like `/matches`, so a reload (session lost) sends the player to `/login`. The App Header on every guarded page has a **Main menu** link back to `/menu`.

**2. Menu entries.**

| Entry | What happens |
|---|---|
| **Play vs Computer** | `POST /api/matches {mode: "PvC"}` (it is already the human's turn, also when the computer started); `201` → navigate to `/matches/{match_id}`. An error is shown with the API client's message and the player stays on the menu |
| **Play vs Player** | Navigate to `/matches`; the forms there create a match or join one by ID (§6.5 step 4) |
| **Guide** | Navigate to `/guide` |
| **Log out** | `clearSession()`, navigate to `/login` (same as the header's Logout) |

**3. Guide.** `/guide` is public: it is outside the route guard and makes no API request, so it works with or without a session (also linked from the login page). It renders static sections with card tiles built from the `Card` / `CardBack` components; the back link goes to `/menu` with a session, otherwise to `/login`.

**4. Rematch in PvC.** On the game-over banner the player clicks **Rematch**. The SPA sends `POST /api/matches/{id}/rematch`. `MatchService` checks participant (`403 NOT_PARTICIPANT`) and status (`409 MATCH_NOT_FINISHED`), finds no `rematch_id`, creates a new PvC match with the same player in the first seat and the computer in the second, starts the first turn of a randomly chosen player (§5.3 *Starting player*), and stores the new match together with `rematch_id` on the finished match in one transaction. Response `201` with the new match view; the SPA navigates to `/matches/{new match_id}`, and the new game starts at once.

**5. Rematch in PvP.**

1. Both players see the game-over banner. Because the finished PvP view has `rematch_id: null`, `MatchPage` keeps polling `GET /api/matches/{id}` every **5 seconds** (slower than the 2-second turn polling).
2. Player A clicks **Rematch** → `POST /api/matches/{id}/rematch` → `201`: a new PvP match with A in the first seat and B in the second seat, no join step; the first turn of a randomly chosen player has started. A navigates to the new match and sees whose turn it is.
3. B's next poll returns `rematch_id` set. Polling stops; the banner adds "Your opponent wants a rematch" and the button becomes **Join rematch**.
4. B clicks **Join rematch** (the same `POST /api/matches/{id}/rematch`) → `200` with the existing new match (idempotent, no second match is created). B navigates there and sees whose turn it is; the normal turn polling of §6.5 step 5 takes over.
5. If both click **Rematch** before either poll sees the other's click, the repository's conditional link (§5.3 Rematch flow, step 7) lets exactly one request create the match (`201`); the other is answered with the same match (`200`).

**6. Main menu.** **Main menu** on the banner (or in the header) navigates to `/menu`; the finished match stays unchanged and its polling stops when the page unmounts.

**Error paths (not shown):**
- Rematch of a match that is still `ACTIVE` → `409 MATCH_NOT_FINISHED` (e.g. a stale tab); shown with the API client's message.
- Rematch requested by a non-participant → `403 NOT_PARTICIPANT`; unknown match → `404 MATCH_NOT_FOUND`.
- Missing or expired token → `401`; the API client clears the session and the player logs in again (§8.6).
