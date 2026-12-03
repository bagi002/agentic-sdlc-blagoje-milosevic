# Chapter 5: Building Block View

## 5.1 Level 1 — System (White-Box)

The system is a single deployable unit composed of three containers: a React SPA served to the browser, a Flask API, and a SQLite database. The domain logic (turn engine, rules, AI) runs as modules inside the Flask API process — it is not a separate container.

![C4 Container](diagrams/c4-container.svg)

| Container | Technology | Responsibility |
|---|---|---|
| **React SPA** | React 18 | Renders the match UI; manages turn interactions and game state display in the browser |
| **Flask API** | Python 3.12 / Flask | Routes HTTP requests; enforces authentication via JWT; runs all domain logic internally |
| **SQLite Database** | SQLite 3 | Persists player accounts (`players` table) and match state (`matches` table) |

The Flask API is the only container that touches the database. The React SPA is opened up in §5.4.

---

## 5.2 Level 2 — Identity Bounded Context (White-Box)

The Identity context owns player registration, login, and JWT token issuance.

![C4 Component — Identity](diagrams/c4-component-identity.svg)

| Component | Type | Responsibility |
|---|---|---|
| **Auth Blueprint** | Flask Blueprint | Exposes `POST /auth/register` and `POST /auth/login`; deserialises request JSON; serialises responses |
| **AuthService** | Python class | Orchestrates registration (uniqueness check, password hashing) and login (password verification, token issuance) |
| **PlayerRepository** | Python class | Maps between `players` table rows and `Player` entities; the only component that executes SQL for this context |
| **TokenService** | Python class | Issues and verifies HS256-signed JWTs using `PyJWT`; encodes `player_id` and `exp` claims |
| **Player** | Python dataclass | Entity — fields: `player_id`, `username`, `hashed_password` |

### Registration flow

1. `Auth Blueprint` receives `POST /auth/register {username, password}`.
2. `AuthService` asks `PlayerRepository` whether the username is already taken.
3. If free, `AuthService` hashes the password with bcrypt and calls `PlayerRepository.save(player)`.
4. Response: `201 Created`.

### Login flow

1. `Auth Blueprint` receives `POST /auth/login {username, password}`.
2. `AuthService` loads the `Player` via `PlayerRepository`, verifies the password with bcrypt.
3. On success, `TokenService` issues a signed JWT containing `player_id` and an expiry.
4. Response: `200 OK { "token": "<jwt>" }`.

---

## 5.3 Level 2 — Game Bounded Context (White-Box)

The Game context owns match creation, joining, turn execution, rule enforcement, and computer AI.

![C4 Component — Game](diagrams/c4-component-game.svg)

| Component | Type | Responsibility |
|---|---|---|
| **Match Blueprint** | Flask Blueprint | Exposes `GET /matches/{id}`, `POST /matches`, `POST /matches/{id}/join`, `POST /matches/{id}/cards`, `POST /matches/{id}/end-turn`; validates the JWT on every request |
| **MatchService** | Python class | Orchestrates match creation, joining (rejects a player who already sits in the match, see *Join flow*), start-of-turn, card play, and end-of-turn; loads and persists `Match` aggregates via `MatchRepository` |
| **MatchRepository** | Python class | Serialises `Match` aggregates to JSON for storage (the `state` column, including `winner_id`; domain events are dropped) and deserialises them on load; executes SQL against the `matches` table |
| **TurnEngine** | Python module | Three pure functions: `begin_turn(match) → Match` (mana slot gain, mana refill, card draw with Bleeding Out / Overload; win condition check after Bleeding Out damage); `play_card(match, card) → Match` (mana deduction, damage, Dud rule, win condition check); `end_turn(match) → Match` (emits `TurnEnded`, advances active player) |
| **ComputerAI** | Python module | Stateless loop: repeatedly picks the single highest-cost card the computer can still afford, calls `TurnEngine.play_card`, and repeats until no affordable card remains or the game is won |
| **Match** | Python dataclass | Aggregate root — `match_id`, `status` (`ACTIVE` / `FINISHED`), two `PlayerState` objects, `turn_number`, `phase` (`AWAITING_START` / `PLAY`), `winner_id` (player ID of the winner; `null` while `status` is `ACTIVE`, set in the same step that sets `FINISHED`), list of domain events (transient) |
| **PlayerState** | Python dataclass | Value object — `health`, `mana_slots`, `mana`, `deck`, `hand` |
| **Card** | Python dataclass | Value object — `mana_cost` |

### Join flow

1. `Match Blueprint` receives `POST /matches/{id}/join` with a valid JWT.
2. `MatchService` loads the `Match`; unknown ID → `404 MATCH_NOT_FOUND`.
3. If the authenticated player already sits in the match (e.g. the creator joining their own PvP match) → `409 Conflict`, error code `CANNOT_JOIN_OWN_MATCH`; the match is not changed. This check runs before the seat check.
4. If the second seat is already taken → `409 Conflict`, `MATCH_FULL`.
5. Otherwise the player takes the empty second seat (`seat_second_player`), the match is saved, and the response is `200 OK` with the match view.

> Note: the current `seat_second_player` in `src/game/match.py` only checks the second seat, so a creator can still join their own match. The `CANNOT_JOIN_OWN_MATCH` rule is the target and still needs a user story / fix.

### Match view (response body)

Every endpoint that returns a match (`POST /matches`, `GET /matches/{id}`, `POST /matches/{id}/join`, `POST /matches/{id}/cards`, `POST /matches/{id}/end-turn`) returns the same match view, built for the requesting player (§8.1 Hand visibility):

| Field | Content |
|---|---|
| `match_id`, `mode`, `status`, `phase`, `active_player_id` | Match state |
| `winner_id` | Player ID of the winner when `status` is `FINISHED`, otherwise `null` (ADR-008). Read from the persisted aggregate, so it is also present after a reload or a poll |
| `players` | Two entries: `player_id`, `health`, `mana_slots`, `mana`, `hand_size`, `deck_size`; only the viewer's entry has `hand` |
| `events` | Domain events of the current request only (§8.5); empty on `GET /matches/{id}` |

> Note: `winner_id` on the aggregate and in the match view is the target (ADR-008); the current code only reports the winner through the transient `GameWon` event.

### Turn execution flow

A turn has two phases. The start-of-turn phase runs automatically when the previous turn ends (or when the match begins); the player then sees their updated state before choosing which cards to play.

**Phase 1 — Start of turn (automatic)**

1. When `POST /matches/{id}/end-turn` (or match creation for the opening hand) is processed, `MatchService` calls `TurnEngine.begin_turn(match)`:
   - Gain one mana slot (max 10).
   - Refill mana to current mana slots.
   - Draw one card: if deck is empty, apply Bleeding Out (1 damage); if hand is already 5 cards, apply Overload (drawn card discarded).
   - Check win condition: if Bleeding Out reduced the active player's health to ≤ 0, set `Match.status` to `FINISHED`, set `Match.winner_id` to the opponent and raise `GameWon`.
2. If the match is not finished, `Match.phase` is set to `PLAY` and the updated state is saved. The player can now see their hand and mana before acting.

**Phase 2 — Card play (player-driven)**

3. The player calls `POST /matches/{id}/cards {card_index: N}` for each card they wish to play.
4. `MatchService` verifies it is the player's turn and the match is in `PLAY` phase, then calls `TurnEngine.play_card(match, card)`:
   - Verify the player has enough mana.
   - Deduct the card's mana cost.
   - Deal damage equal to mana cost (0-mana cards deal no damage — Dud rule).
   - Check win condition; if met, set `Match.status` to `FINISHED` and `Match.winner_id` to the active player.
5. State is saved after each card; multiple cards may be played in sequence.

**End of turn**

6. The player calls `POST /matches/{id}/end-turn`.
7. `MatchService` calls `TurnEngine.end_turn(match)`, which emits `TurnEnded` and advances the active player pointer.
8. `MatchService` immediately calls `TurnEngine.begin_turn(match)` for the opponent (Phase 1 of the opponent's turn), saves the result, and returns the full updated state.
9. If the opponent is the computer, `ComputerAI` runs its loop immediately: it picks the highest-cost card it can still afford, calls `TurnEngine.play_card`, and repeats until no card is affordable or the game is won. It then calls `TurnEngine.end_turn` and `TurnEngine.begin_turn` for the human, so the response already contains the human's new hand and mana.
10. Response: `200 OK` with the full updated game state.

### Domain events raised by TurnEngine

| Event | Trigger |
|---|---|
| `CardPlayed` | A card is successfully played |
| `PlayerDamaged` | A player's health decreases |
| `CardDiscarded` | Overload rule fires |
| `BleedingOut` | A player draws from an empty deck |
| `TurnEnded` | Active player's turn completes |
| `GameWon` | A player's health reaches ≤ 0 (checked in both `begin_turn` after Bleeding Out and `play_card` after damage) |

---

## 5.4 Level 2 — React SPA (White-Box)

The React SPA is a thin client: it renders the state returned by the Flask API and sends the player's actions back. It holds no game rules. The built bundle is served by nginx in the `spa` container, which also proxies `/api/*` to the Flask API (the `/api` prefix is stripped), so the SPA and the API share one origin.

![C4 Component — React SPA](diagrams/c4-component-spa.svg)

Components marked **(planned)** do not exist in the code yet; they are the target that later user stories implement.

| Component | File / Type | Responsibility | Status |
|---|---|---|---|
| **Entry point** | `src/main.jsx` | Mounts `<App>` inside `BrowserRouter` and `React.StrictMode` | Exists |
| **App / Router** | `src/App.jsx`, React Router 6 | Route table: `/` → redirect to `/login`, `/register`, `/login`, `/matches`, `/matches/:id` | Exists |
| **Route guard** | Wrapper route in `App.jsx` | `/matches` and `/matches/:id` redirect to `/login` when the session module holds no token | Planned |
| **App Header** | Shared component | On authenticated pages: shows the logged-in player's name and a **Logout** button (clears the session, navigates to `/login`) | Planned |
| **RegisterPage** | `src/pages/RegisterPage.jsx` | Username / password form; client-side "Username is required" check; `POST /auth/register`; `201` → `/login`; `409` → "Username already taken." Target: link to Login | Exists |
| **LoginPage** | `src/pages/LoginPage.jsx` | Username / password form; client-side "Password is required" check; `POST /auth/login`; `200` → `setToken`, navigate to `/matches`; `401` → "Invalid username or password." Target: link to Register | Exists |
| **MatchesPage** | `src/pages/MatchesPage.jsx` | Mode choice (PvP / PvC radio buttons); `POST /matches`; `201` → `/matches/{match_id}`. Target: join a PvP match by ID (`POST /matches/{id}/join`; `404` / `409 MATCH_FULL` / `409 CANNOT_JOIN_OWN_MATCH` shown as messages) | Exists (join planned) |
| **MatchPage** | `src/pages/MatchPage.jsx` | Loads `GET /matches/{id}`; finds the viewer as the player entry that carries `hand`; shows turn indicator, health, mana, mana slots, opponent health and hand size; one button per card (`POST /matches/{id}/cards`), then removes the played card from the hand on screen instead of using the returned hand (TD-07); **End Turn** (`POST /matches/{id}/end-turn`); polls every 2 s while it is not the viewer's turn; `422` → "Card costs X mana but you only have Y." | Exists |
| **MatchPage — game-over banner** | Part of MatchPage | When `status` is `FINISHED`: banner "You won" / "You lost" (from the match view's `winner_id`, so it also works after a reload or a poll), all controls disabled, polling stopped | Planned |
| **MatchPage — event log** | Part of MatchPage | Lists the `events` returned by play-card and end-turn in readable form (e.g. the computer's played cards, Bleeding Out, Overload discard, Dud) | Planned |
| **Session module** | `src/auth.js` | `getToken()` / `setToken()` on a module-level variable; the JWT lives in memory only (§8.1, §8.6). Target: also keeps the username entered at login and offers `clearSession()` | Exists (username, clear planned) |
| **API client** | Shared module | One `fetch` wrapper: relative `/api` base URL, JSON headers, `Authorization: Bearer` from the session module, error mapping to readable messages, `401` → clear session and go to `/login` (§8.6). Today each page calls `fetch` directly | Planned |
| **GameBoard** | Component used by MatchPage | Lays out the match view as a game board: opponent area at the top (OpponentHand, opponent health bar), a centre play area where played cards land, the player's area at the bottom (PlayerHand, health / mana bars, End Turn); hosts the game-over banner and event log | Planned |
| **PlayerHand** | Component | The viewer's own hand as a row of `Card` tiles held at the bottom of the board; each tile is a `<button>` that plays the card | Planned |
| **Card** (card tile) | Component | One face-up card: mana cost and damage on the face (damage = mana cost, 0 for a Dud); accessible name such as "Play card, 3 mana"; disabled when the match is finished or it is not the viewer's turn | Planned |
| **OpponentHand** | Component | The opponent's hand at the top of the board as face-down card backs; the number of backs equals the opponent's `hand_size`; card values are never available to the SPA (§8.1 Hand visibility) | Planned |
| **HealthBar / ManaBar** | Components | Bars for health (max 30) and mana / mana slots (max 10) with the numbers also shown as text; HealthBar shows a damage indicator when health drops | Planned |
| **Shared UI components + global stylesheet** | Components + one CSS file | Error message (`role="alert"`), buttons, layout; one stylesheet with CSS variables and the CSS animations of §8.6; no UI framework, no animation library | Planned |

### Dependency rules

- Pages depend on the session module and (target) the API client; the session module and API client never import pages.
- Pages do not share state with each other except through the URL (`/matches/:id`) and the session module.
- The SPA never decides a game rule. It only reads `status`, `winner_id`, `active_player_id`, `players` and `events` from the API response (`_match_view`, §8.1 Hand visibility).

### Build and delivery

| Step | Where | What happens |
|---|---|---|
| Install | `frontend/Dockerfile`, stage `build` (`node:20-alpine`) | `npm ci` from `package-lock.json` |
| Test | same stage | `npm test` (Vitest + React Testing Library, jsdom); a failing test fails the image build |
| Build | same stage | `npm run build` (Vite) → `dist/` |
| Serve | stage 2 (`nginx:alpine`) | `dist/` copied to `/usr/share/nginx/html`; `nginx.conf`: `/api/` → `http://api:5000/`, every other path → `try_files ... /index.html` so deep links such as `/matches/42` load the SPA |
