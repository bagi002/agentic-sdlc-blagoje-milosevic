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
| **Auth Blueprint** | Flask Blueprint | Exposes `POST /auth/register` and `POST /auth/login`; deserialises request JSON; serialises responses. Provides the `require_auth` decorator (§8.1) |
| **AuthService** | Python class | Orchestrates registration (uniqueness check, password hashing) and login (password verification, token issuance) |
| **PlayerRepository** | Python class | Maps between `players` table rows and `Player` entities; the only component that executes SQL for this context, apart from the migrations |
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

The Game context owns match creation, joining, rematches, turn execution, rule enforcement, and computer AI.

![C4 Component — Game](diagrams/c4-component-game.svg)

| Component | Type | Responsibility |
|---|---|---|
| **Match Blueprint** | Flask Blueprint | Exposes `GET /matches/{id}`, `POST /matches`, `POST /matches/{id}/join`, `POST /matches/{id}/cards`, `POST /matches/{id}/end-turn` and `POST /matches/{id}/rematch`; validates the JWT on every request |
| **MatchService** | Python class | Orchestrates match creation, joining (rejects a player who already sits in the match, see *Join flow*), start-of-turn, card play, end-of-turn, the computer's turn, the choice of the starting player (see *Starting player*) and `rematch(match_id, player_id)` (see *Rematch flow*); loads and persists `Match` aggregates via `MatchRepository` |
| **MatchRepository** | Python class | Serialises `Match` aggregates to JSON for storage (the `state` column, including `winner_id` and `rematch_id`; domain events are dropped) and deserialises them on load (a missing `rematch_id` loads as `null`); executes SQL against the `matches` table. `link_rematch` stores a new rematch and the link on the finished match in one transaction (ADR-009) |
| **TurnEngine** | Python class with static methods | Three pure functions: `begin_turn(match) → Match` (mana slot gain, 3 mana, card draw with Bleeding Out / Overload; win condition check after Bleeding Out damage); `play_card(match, card, target) → Match` (mana deduction, damage or healing, Dud rule, win condition check); `end_turn(match) → Match` (emits `TurnEnded`, advances active player) |
| **ComputerAI** | Python class with a static method | `next_card(player_state, opponent_health)`: stateless; returns the next card with its target, or `None` (see *Computer strategy*). The loop that plays the returned cards is in `MatchService` |
| **Match** | Python dataclass | Aggregate root — `match_id`, `mode` (`PvP` / `PvC`), `status` (`ACTIVE` / `FINISHED`), `phase` (`AWAITING_START` / `PLAY`), `active_player_id`, two `PlayerState` objects, `winner_id` (player ID of the winner; `null` while `status` is `ACTIVE`, set in the same step that sets `FINISHED`), `rematch_id` (`match_id` of the rematch started from this finished match; `null` until a rematch exists, ADR-009), list of domain events (transient) |
| **Match factory** | Python function `new_match` in `src/game/match.py` | Creates a new `Match` with both decks, opening hands, health and mana. Each deck is shuffled first, see *Deck shuffle* |
| **PlayerState** | Python dataclass | Value object — `player_id`, `health`, `mana_slots`, `mana`, `deck`, `hand` |
| **Card** | Python dataclass | Value object — `mana_cost` |

### Deck shuffle

The kata deals 3 random cards as the initial hand and lets the active player draw a random card each turn. The match factory does this with one shuffle per player when the match is created:

1. Each player's deck is built from the 20 kata costs and shuffled **independently** of the other player's deck. The contents never change, only the order.
2. The first 3 cards of the shuffled deck are the opening hand; the other 17 stay in the deck in that order. `TurnEngine.begin_turn` still takes the top card, because drawing the top of a shuffled deck is drawing a random card. The order is stored with the aggregate, so a reload does not change the next card.
3. The shuffle is a parameter: `new_match(creator_id, mode, shuffle=...)`, where `shuffle` is a function that reorders a list in place (same interface as `random.Random.shuffle`). The default is `random.SystemRandom().shuffle` (standard library, not reported by bandit). `MatchService(repository, shuffle=...)` takes the same parameter with the same default and passes it to the factory, so unit tests and API tests can inject a fixed order.

Every new match uses this factory, so a rematch (see *Rematch flow*) is shuffled too. Matches that already exist keep their stored order.

### Starting player

`MatchService` chooses the starting player at random as soon as both seats are taken: when a PvC match is created, when the opponent joins a PvP match, and when a rematch is created. The chosen player becomes the active player and their start of turn runs. Until then the creator is the nominal active player.

- **The computer starts:** it plays its whole first turn in the same request (as in §6.4). Then the human's start of turn runs, so the response already shows the human's turn.
- **The choice is a parameter:** `MatchService(repository, shuffle=..., choose_starter=...)`, where `choose_starter` gets the two player IDs in seat order and returns one of them (same interface as `random.Random.choice`). The default is `random.SystemRandom().choice`; tests inject a fixed choice.

### Computer strategy

`ComputerAI.next_card` looks at the affordable combination of cards that uses the most mana. If several use the same amount, the one with the most cards wins, so Duds are played too. It returns the most expensive card of this combination with its target:

1. The combination is enough to win now → `opponent`.
2. Otherwise, the computer has 6 health or less → `self`. No card can heal it above 30 health at this point, because the most expensive card costs 8.
3. Otherwise → `opponent`.

`MatchService` plays the card and asks again, so the strategy needs no memory.

### Join flow

1. `Match Blueprint` receives `POST /matches/{id}/join` with a valid JWT.
2. `MatchService` loads the `Match`; unknown ID → `404 MATCH_NOT_FOUND`.
3. If the authenticated player already sits in the match (e.g. the creator joining their own PvP match) → `409 Conflict`, error code `CANNOT_JOIN_OWN_MATCH`; the match is not changed. This check runs before the seat check.
4. If the second seat is already taken → `409 Conflict`, `MATCH_FULL`.
5. Otherwise the player takes the empty second seat (`seat_second_player`), the starting player is chosen and their start of turn runs (see *Starting player*), the match is saved, and the response is `200 OK` with the match view.

> Note: implemented in `seat_second_player` (`src/game/match.py`), which runs the own-match check before the seat check (QS-S6).

### Waiting for an opponent

A PvP match whose second seat is still empty (`player_id` of the second `PlayerState` is `null`) is **waiting for an opponent**. No new status or field is stored: the match stays `ACTIVE` in phase `AWAITING_START` until the join starts the first turn.

While a match is waiting, `POST /matches/{id}/cards` and `POST /matches/{id}/end-turn` are rejected with `409 Conflict`, error code `WAITING_FOR_OPPONENT`, and the match is not changed. The check runs after the participant and finished checks and before the turn check (§8.1 *Check order of the turn endpoints*). `GET /matches/{id}` and `POST /matches/{id}/join` work as before. PvC matches and rematches are never waiting, because both seats are filled when they are created.

### Rematch flow

A rematch is a **new match** linked from the finished one (ADR-009); the finished match itself never changes again except for the link.

1. `Match Blueprint` receives `POST /matches/{id}/rematch` (no body) with a valid JWT.
2. `MatchService.rematch(match_id, player_id)` loads the `Match`; unknown ID → `404 MATCH_NOT_FOUND`.
3. The requester must be one of the two participants → otherwise `403 NOT_PARTICIPANT`. This check runs first after loading, so a non-participant learns nothing about the match state.
4. The match must be `FINISHED` → otherwise `409 MATCH_NOT_FINISHED`; the match is not changed.
5. If the finished match already has a `rematch_id`, that match is loaded and returned unchanged: `200 OK` with its match view (idempotent; this is how the second player of a PvP match lands in the same new match).
6. Otherwise a new match is created with the **same `mode`** and the **same two players already seated** — no join step. The requester takes the first seat; the other participant (the opponent, or `computer` in PvC) takes the second seat. Decks, opening hands, health and mana are fresh, exactly as for `new_match`. The starting player is chosen at random and their start of turn runs (see *Starting player*), so the new match is in `PLAY` phase.
7. `MatchRepository.link_rematch` inserts the new match and sets `rematch_id` on the finished match in **one transaction**; the link is written only if the stored `rematch_id` is still `null`. If another request linked a rematch first, nothing is written and step 5 applies (the existing rematch is returned with `200`), so two players who click at the same moment still end up in the same match.
8. Response: `201 Created` with the match view of the new match, built for the requester.

The rematch starts a new chain: the new match has `rematch_id: null` until it is finished and a rematch of it is requested.

### Match view (response body)

Every endpoint that returns a match (`POST /matches`, `GET /matches/{id}`, `POST /matches/{id}/join`, `POST /matches/{id}/cards`, `POST /matches/{id}/end-turn`, `POST /matches/{id}/rematch`) returns the same match view, built for the requesting player (§8.1 Hand visibility):

| Field | Content |
|---|---|
| `match_id`, `mode`, `status`, `phase`, `active_player_id` | Match state |
| `winner_id` | Player ID of the winner when `status` is `FINISHED`, otherwise `null` (ADR-008). Read from the persisted aggregate, so it is also present after a reload or a poll |
| `rematch_id` | `match_id` of the rematch started from this finished match, otherwise `null` (ADR-009). Always `null` while `status` is `ACTIVE`. A finished PvP view polls for it so the opponent can follow into the rematch (§6.6) |
| `players` | Two entries: `player_id`, `health`, `mana_slots`, `mana`, `hand_size`, `deck_size`; only the viewer's entry has `hand` |
| `events` | Domain events of the current request only (§8.5); empty on `GET /matches/{id}` |

### Turn execution flow

A turn has two phases. The start-of-turn phase runs automatically when the previous turn ends (or when the match begins); the player then sees their updated state before choosing which cards to play.

**Phase 1 — Start of turn (automatic)**

1. When a turn ends (`POST /matches/{id}/end-turn`) or a match starts (PvC creation, PvP join, rematch), `MatchService` calls `TurnEngine.begin_turn(match)`:
   - Gain one mana slot (max 10).
   - Gain 3 mana, but never more than the current mana slots. Unspent mana is kept.
   - Draw one card: if deck is empty, apply Bleeding Out (1 damage); if hand is already 5 cards, apply Overload (drawn card discarded).
   - Check win condition: if Bleeding Out reduced the active player's health to ≤ 0, set `Match.status` to `FINISHED`, set `Match.winner_id` to the opponent and raise `GameWon`.
2. If the match is not finished, `Match.phase` is set to `PLAY` and the updated state is saved. The player can now see their hand and mana before acting.

**Phase 2 — Card play (player-driven)**

3. The player calls `POST /matches/{id}/cards {card_index: N, target: "opponent" | "self"}` for each card they wish to play. Without a `target` the card attacks the opponent.
4. `MatchService` verifies that the player may act (§8.1 *Check order of the turn endpoints*), then calls `TurnEngine.play_card(match, card, target)`:
   - Verify the player has enough mana.
   - Deduct the card's mana cost.
   - Target `opponent`: deal damage equal to the mana cost.
   - Target `self`: heal the active player by the mana cost, never above 30 health.
   - A 0-mana card does nothing for either target (Dud rule).
   - Check win condition; if met, set `Match.status` to `FINISHED` and `Match.winner_id` to the active player and raise `GameWon`.
5. State is saved after each card; multiple cards may be played in sequence.

**End of turn**

6. The player calls `POST /matches/{id}/end-turn`.
7. `MatchService` calls `TurnEngine.end_turn(match)`, which emits `TurnEnded` and advances the active player pointer.
8. `MatchService` immediately calls `TurnEngine.begin_turn(match)` for the opponent (Phase 1 of the opponent's turn), saves the result, and returns the full updated state.
9. If the opponent is the computer, `MatchService` plays its turn immediately: it asks `ComputerAI.next_card` for the next card and its target, calls `TurnEngine.play_card`, and repeats until no card is affordable or the game is won. If the match is still `ACTIVE`, it then calls `TurnEngine.end_turn` and `TurnEngine.begin_turn` for the human, so the response already contains the human's new hand and mana.
10. Response: `200 OK` with the full updated game state.

### Domain events raised by TurnEngine

| Event | Trigger |
|---|---|
| `CardPlayed` | A card is successfully played; `target` says whether it attacks (`opponent`) or heals (`self`) |
| `PlayerDamaged` | A played card deals damage (Bleeding Out raises `BleedingOut` instead) |
| `PlayerHealed` | A played card restores health; `amount` is the health really restored. A card that restores nothing (Dud, or already 30 health) raises only `CardPlayed` |
| `CardDiscarded` | Overload rule fires |
| `BleedingOut` | A player draws from an empty deck |
| `TurnEnded` | Active player's turn completes |
| `GameWon` | A player's health reaches ≤ 0 (checked in both `begin_turn` after Bleeding Out and `play_card` after damage) |

---

## 5.4 Level 2 — React SPA (White-Box)

The React SPA is a thin client: it renders the state returned by the Flask API and sends the player's actions back. It holds no game rules. The built bundle is served by nginx in the `spa` container, which also proxies `/api/*` to the Flask API (the `/api` prefix is stripped), so the SPA and the API share one origin.

![C4 Component — React SPA](diagrams/c4-component-spa.svg)

| Component | File / Type | Responsibility |
|---|---|---|
| **Entry point** | `src/main.jsx` | Mounts `<App>` inside `BrowserRouter` and `React.StrictMode` |
| **App / Router** | `src/App.jsx`, React Router 6 | Route table (§8.6): `/`, `/register`, `/login`, `/guide` (public), `/menu`, `/matches`, `/matches/:id` (guarded). `/` redirects to `/menu` when the session module holds a token, otherwise to `/login` |
| **Route guard** | `RequireSession` wrapper route in `App.jsx` | `/menu`, `/matches` and `/matches/:id` redirect to `/login` (keeping the requested location) when the session module holds no token; renders the App Header above the page. `/guide` is outside the guard |
| **App Header** | `src/components/AppHeader.jsx` | On guarded pages: a **Main menu** link to `/menu`, "Signed in as <name>" and a **Logout** button (clears the session, navigates to `/login`) |
| **RegisterPage** | `src/pages/RegisterPage.jsx` | Username / password form; client-side "Username is required" check; `POST /auth/register`; `201` → `/login`; `409` → "Username already taken."; link to Login |
| **LoginPage** | `src/pages/LoginPage.jsx` | Username / password form; client-side "Password is required" check; `POST /auth/login`; `200` → `setSession(token, username)`, navigate to the location the guard kept, otherwise to `/menu`; `401` → "Invalid username or password."; links to Register and to the Guide |
| **MenuPage** | `src/pages/MenuPage.jsx` (guarded, `/menu`) | Main menu, the landing page after login. Four entries: **Play vs Computer** (`POST /matches {mode: "PvC"}`; `201` → `/matches/{match_id}`; errors shown through the API client message), **Play vs Player** (navigates to `/matches`, where the create / join forms are), **Guide** (`/guide`), **Log out** (`clearSession()`, navigate to `/login`) |
| **GuidePage** | `src/pages/GuidePage.jsx` (public, `/guide`) | The game rules as an illustrated, static page; no API call. Sections, each with card tiles that reuse the `Card` / `CardBack` components and styles: goal (bring the opponent from 30 health to 0), the deck of 20 cards with all mana costs (0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8), the start (3 random cards each, random starting player), each turn (mana slot +1 up to 10, 3 mana, one random card drawn, see §5.3 *Deck shuffle*), playing cards (attack or heal by the mana cost), the special rules Bleeding Out, Overload and Dud, winning, and PvC vs PvP. A back link goes to `/menu` with a session, otherwise to `/login`. Linked from the menu and from the login page |
| **MatchesPage** | `src/pages/MatchesPage.jsx` | Mode choice (PvP / PvC radio buttons); `POST /matches`; `201` → `/matches/{match_id}`. Join a PvP match by ID (`POST /matches/{id}/join`; `404` / `409 MATCH_FULL` / `409 CANNOT_JOIN_OWN_MATCH` shown as messages). Errors of `POST /matches` are not shown (TD-07). Reached from the menu entry **Play vs Player** |
| **MatchPage** | `src/pages/MatchPage.jsx` | Loads `GET /matches/{id}`; finds the viewer as the player entry that carries `hand`; renders the state on the GameBoard; one card tile per card; a card is played by choosing it and then a side of the board (`POST /matches/{id}/cards` with `target`, §8.6 *Playing a card*); uses the hand returned by the API; **End Turn** (`POST /matches/{id}/end-turn`); polls every 2 s while the viewer cannot act (§8.6 Polling); `422` → "Card costs X mana but you only have Y." |
| **MatchPage — waiting for an opponent** | Part of MatchPage, `src/components/MatchInvite.jsx` | While the opponent's `player_id` is `null`: banner "Waiting for an opponent" instead of "Your turn", the match ID as selectable text with a **Copy match ID** button, cards and End Turn disabled, and polling until the seat is taken (§6.5 step 5) |
| **MatchPage — game-over banner** | Part of MatchPage | When `status` is `FINISHED`: banner "You won" / "You lost" (from the match view's `winner_id`, so it also works after a reload or a poll), all match controls disabled, turn polling stopped |
| **MatchPage — game-over actions** | `src/components/GameOverActions.jsx`, under the banner | Two buttons: **Rematch** sends `POST /matches/{id}/rematch` and navigates to `/matches/{new match_id}` (`201` or `200`; the same button and label in PvC and PvP; in PvC the new match is against the computer at once). **Main menu** navigates to `/menu`. Finished PvP view only: while `rematch_id` is `null` it polls `GET /matches/{id}` every 5 s; once `rematch_id` is set (the requester has already left for the new match, so in practice only the opponent sees this), the banner adds "Your opponent wants a rematch" and the button reads **Join rematch** (same request, returns the existing match with `200`). Polling stops when `rematch_id` is set or the page unmounts (§6.6) |
| **Session module** | `src/auth.js` | `getToken()` / `setToken()`, `setSession(token, username)`, `getUsername()`, `clearSession()` on module-level variables; the JWT lives in memory only (§8.1, §8.6). The hook `src/useLogout.js` (`clearSession()` + navigate to `/login`) is shared by the App Header and the MenuPage |
| **API client** | `src/api.js` | `request(method, path, body)`: relative `/api` base URL, JSON headers, `Authorization: Bearer` from the session module, error mapping to readable messages, `401` → clear session and go to `/login` (§8.6) |
| **GameBoard** | `src/components/GameBoard.jsx` | Lays out the match view as a game board: opponent area at the top, a centre play area with the two card piles and the game-over banner with its actions, the player's area at the bottom |
| **CardPile** | `src/components/CardPile.jsx` | The **Attack** or the **Heal** pile in the play area with the heap of cards thrown there during the match; a card dropped on it is played; while a card is selected it shows the button that plays the card on this pile |
| **PlayerHand** | `src/components/PlayerHand.jsx` | The viewer's own hand as a row of `Card` tiles held at the bottom of the board; each tile is a `<button>` that selects the card and can be dragged (`src/useCardDrag.js`) |
| **Card** (card tile) / **CardBack** | `src/components/Card.jsx` | One face-up card: mana cost gem and power on the face (power = mana cost, the damage dealt or the health restored; 0 for a Dud); a button with an accessible name such as "Play card, 3 mana" when it can be played, otherwise a static image (`role="img"`), which the GuidePage reuses for its illustrations. `CardBack` is a face-down card without value |
| **OpponentHand** | `src/components/OpponentHand.jsx` | The opponent's hand at the top of the board as face-down card backs; the number of backs equals the opponent's `hand_size`; card values are never available to the SPA (§8.1 Hand visibility) |
| **HealthBar / ManaBar** | `src/components/StatBar.jsx` | Bars for health (max 30) and mana / mana slots (max 10) with the numbers also shown as text; HealthBar shows a damage indicator when health drops and a healing indicator when it rises |
| **Shared UI components + global stylesheet** | `src/components/ErrorMessage.jsx`, `src/styles.css` | Error message (`role="alert"`); one stylesheet for all pages (buttons, layouts, menu, guide, board) with CSS variables and the CSS animations of §8.6; no UI framework, no animation library |

### Dependency rules

- Pages depend on the session module and the API client; the session module and API client never import pages.
- Pages do not share state with each other except through the URL (`/matches/:id`) and the session module. MenuPage and the game-over actions hand over to MatchPage only through the URL of the new match.
- GuidePage depends on the shared `Card` component and the stylesheet only; it never imports the API client or the session module (except to choose its back link), so it works without a session.
- The SPA never decides a game rule. It only reads `mode`, `status`, `winner_id`, `rematch_id`, `active_player_id`, `players` and `events` from the API response (`_match_view`, §8.1 Hand visibility).

### Build and delivery

| Step | Where | What happens |
|---|---|---|
| Install | `frontend/Dockerfile`, stage `build` (`node:20-alpine`) | `npm ci` from `package-lock.json` |
| Test | same stage | `npm test` (Vitest + React Testing Library, jsdom); a failing test fails the image build |
| Build | same stage | `npm run build` (Vite) → `dist/` |
| Serve | stage 2 (`nginx:alpine`) | `dist/` copied to `/usr/share/nginx/html`; `nginx.conf`: `/api/` → `http://api:5000/`, every other path → `try_files ... /index.html` so deep links such as `/matches/42` load the SPA |
