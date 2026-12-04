# Chapter 8: Cross-Cutting Concepts

## 8.1 Authentication and Authorisation

### Registration and password storage

Passwords are hashed with **bcrypt** (via the `bcrypt` Python library) before being stored in SQLite. bcrypt is an adaptive hash: its work factor can be increased as hardware improves, without invalidating existing hashes. Plain-text passwords are never logged or stored.

### Session tokens

On successful login, `TokenService` issues a **signed JWT** (algorithm: HS256) using `PyJWT`. The token payload carries:

| Claim | Value |
|---|---|
| `sub` | `player_id` (UUID) |
| `exp` | Issue time + 24 hours |
| `iat` | Issue time |

The signing key (`JWT_SECRET`) is injected at runtime via an environment variable and never committed to the repository.

In the browser, the SPA keeps the token **in memory only** (a module variable in `frontend/src/auth.js`); it is never written to `localStorage`, `sessionStorage` or a cookie. See §8.6 for the consequences.

### Request authentication

Every endpoint in the Match Blueprint requires a valid JWT. The Auth Blueprint provides a `require_auth` decorator that:

1. Reads the `Authorization: Bearer <token>` header.
2. Calls `TokenService.verify_token(token)` → returns `player_id` or raises.
3. Attaches `player_id` to Flask's `g` object for the duration of the request.
4. Returns `401 Unauthorized` if the token is missing, malformed, or expired.

### Authorisation within a match

After authentication, `MatchService` enforces the following checks on the endpoints of an existing match:

- **Participant check (all endpoints except `POST /matches/{id}/join`, including `GET /matches/{id}`):** the authenticated `player_id` must be one of the two participants of the requested match. Non-participants receive `403 Forbidden`.
- **Waiting check (`POST /matches/{id}/cards` and `POST /matches/{id}/end-turn`):** while the second seat of a PvP match is empty, both requests return `409 Conflict` with `WAITING_FOR_OPPONENT` and the match is not changed (§5.3 Waiting for an opponent).
- **Turn check (write endpoints only):** for `POST /matches/{id}/cards` and `POST /matches/{id}/end-turn`, `MatchService` additionally verifies it is the authenticated player's turn. Acting out of turn returns `403 Forbidden`.
- **Finished check (`POST /matches/{id}/rematch`):** the reverse of the turn endpoints: a rematch is only allowed once the match is `FINISHED`; otherwise `409 Conflict` with `MATCH_NOT_FINISHED`. The participant check runs first, so a non-participant gets `403` whatever the match status (§5.3 Rematch flow).
- **Hand visibility (every match view):** the response omits the opponent's hand. Each player may only see their own cards; the opponent's hand size is included but not the card values.

**Check order of the turn endpoints.** `POST /matches/{id}/cards` and `POST /matches/{id}/end-turn` run the same checks in this order; the first one that fails decides the response:

| # | Check | Response |
|---|---|---|
| 1 | The match exists | `404 MATCH_NOT_FOUND` |
| 2 | The requester is a participant | `403 NOT_PARTICIPANT` |
| 3 | The match is not finished | `409 MATCH_FINISHED` |
| 4 | Both seats are taken | `409 WAITING_FOR_OPPONENT` |
| 5 | It is the requester's turn | `403 NOT_YOUR_TURN` |

---

## 8.2 Error Handling

All expected errors use a consistent JSON envelope:

```json
{
  "error": {
    "code": "INSUFFICIENT_MANA",
    "message": "Not enough mana to play this card."
  }
}
```

`INVALID_FIELD` and `MISSING_FIELD` also name the offending `field`; `MISSING_FIELD` has no `message`.

### HTTP status code mapping

| Situation | Status code |
|---|---|
| Missing or invalid request fields (e.g. an unknown card `target`) | `400 Bad Request` |
| Missing, malformed, or expired JWT | `401 Unauthorized` |
| Valid JWT but wrong player or wrong turn | `403 Forbidden` |
| Match not found (`MATCH_NOT_FOUND`) | `404 Not Found` |
| Duplicate username on registration (`USERNAME_TAKEN`) | `409 Conflict` |
| Joining a match that already has two players (`MATCH_FULL`) | `409 Conflict` |
| Match already finished (`MATCH_FINISHED`) | `409 Conflict` |
| Playing a card or ending the turn before an opponent has joined (`WAITING_FOR_OPPONENT`) | `409 Conflict` |
| Rematch requested for a match that is not finished yet (`MATCH_NOT_FINISHED`) | `409 Conflict` |
| Joining a match you already sit in (`CANNOT_JOIN_OWN_MATCH`) | `409 Conflict` |
| Business rule violation (e.g. insufficient mana) | `422 Unprocessable Entity` |
| Unexpected server error | `500 Internal Server Error` |

### Domain exceptions

The domain layer raises typed Python exceptions (e.g. `InsufficientManaError`, `NotYourTurnError`). The Match Blueprint maps them to HTTP status codes and JSON envelopes with one error handler per exception (`match_bp.errorhandler`); the Auth Blueprint catches its two exceptions in the view functions. The domain layer itself never constructs HTTP responses.

### Unhandled exceptions

There is no catch-all handler. Flask logs the stack trace and answers `500 Internal Server Error` with its default HTML page, not with the JSON envelope (TD-08). Stack traces are not included in the response. The SPA shows its generic message (§8.6).

---

## 8.3 Logging

`AuthService` and `MatchService` use Python's standard `logging` module. Each message is one JSON object with `level`, `event` and the IDs that belong to it, in every environment.

| Level | Used for |
|---|---|
| `INFO` | `player_registered`, `player_logged_in`, `match_created`, `match_joined`, `turn_started`, `card_played`, `rematch_created`, `game_won` (only when the match ends during an end-turn request) |
| `WARNING` | Rejected requests: `insufficient_mana`, `not_your_turn` (end-turn only), `waiting_for_opponent`, `match_not_finished` |
| `ERROR` | Unhandled exceptions with stack traces (logged by Flask) |

The application does not configure `logging`, so Python's defaults apply: `WARNING` and above go to stderr, `INFO` messages are not written (TD-09). `FLASK_ENV` is set by Docker Compose but not read by the code.

Sensitive values (passwords, JWT tokens) are never written to logs.

---

## 8.4 Input Validation

Request validation happens in the blueprints, before any domain code runs, with manual checks:

| Request | Check | Response |
|---|---|---|
| `POST /auth/register` | `username` is present and not blank | `400 MISSING_FIELD` |
| `POST /auth/register`, `POST /auth/login` | `password` is present and not empty | `400 MISSING_FIELD` |
| `POST /matches` | `mode` is `PvP` or `PvC` | `400 INVALID_FIELD` |
| `POST /matches/{id}/cards` | `card_index` is a non-negative integer | `400 INVALID_FIELD` |
| `POST /matches/{id}/cards` | `target` is `opponent` or `self`; a missing `target` means `opponent` | `400 INVALID_FIELD` |

A `card_index` past the end of the hand is rejected by the domain (`CardNotInHandError`) and answered with `400 INVALID_FIELD`. The domain layer raises typed domain exceptions only for business-rule violations.

---

## 8.5 Domain Events

Domain events are raised by `TurnEngine` and accumulated on the `Match` aggregate during a single request. They are **in-process and synchronous**: no message broker is involved.

| Event | Raised by | Consumed by |
|---|---|---|
| `CardPlayed` (`player_id`, `mana_cost`, `target`) | `TurnEngine.play_card` | `MatchService` (included in API response) |
| `PlayerDamaged` | `TurnEngine.play_card` | `MatchService` (included in API response) |
| `PlayerHealed` (`player_id`, `amount`, `health`) | `TurnEngine.play_card` | `MatchService` (included in API response) |
| `CardDiscarded` | `TurnEngine.begin_turn` | `MatchService` (included in API response) |
| `BleedingOut` | `TurnEngine.begin_turn` | `MatchService` (included in API response) |
| `TurnEnded` | `TurnEngine.end_turn` | `MatchService` (included in API response) |
| `GameWon` | `TurnEngine.play_card` (opponent health ≤ 0 after damage) or `TurnEngine.begin_turn` (active player health ≤ 0 after Bleeding Out) | `MatchService` (included in API response); `TurnEngine` sets `Match.status = FINISHED` and `Match.winner_id` in the same step |

After `MatchService` has saved the updated `Match`, the Match Blueprint serialises the accumulated event list into the API response. The SPA uses the event list to animate what happened during the request (cards played, damage dealt, health restored, cards discarded) without having to diff two state snapshots.

Events are not persisted to the database, so every request starts with an empty list. Facts that must survive the request are stored as aggregate fields instead: the outcome of `GameWon` is kept as `Match.winner_id` (ADR-008), so `GET /matches/{id}` can report the winner although it carries no events.

---

## 8.6 Frontend Concepts (React SPA)

The concepts below apply to every page of the SPA (§5.4).

### Routing and route guard

- Routing is client-side with React Router 6 (`BrowserRouter` in `main.jsx`, route table in `App.jsx`). nginx answers every non-`/api` path with `index.html`, so deep links and reloads of `/matches/42` load the SPA.
- A single guard route (`RequireSession`) wraps the authenticated pages. If `getToken()` returns `null` it renders `<Navigate to="/login" replace />` and keeps the requested location for the login; otherwise it renders the page below the App Header. The guard is a convenience for the player, not a security control: the API still rejects every unauthenticated match request with `401` (§8.1).

| Route | Page | Access | Notes |
|---|---|---|---|
| `/` | — (redirect) | Public | → `/menu` when the session module holds a token, otherwise → `/login` |
| `/login` | LoginPage | Public | After login → the location kept by the guard, otherwise `/menu`; links to `/register` and `/guide` |
| `/register` | RegisterPage | Public | `201` → `/login` |
| `/guide` | GuidePage | Public (outside the guard, no API call) | Static rules page; back link → `/menu` with a session, otherwise `/login` |
| `/menu` | MenuPage | Guarded | Main menu: Play vs Computer, Play vs Player, Guide, Log out; App Header "Main menu" link points here |
| `/matches` | MatchesPage | Guarded | Create a PvP / PvC match, join a PvP match by ID ("Play vs Player" from the menu) |
| `/matches/:id` | MatchPage | Guarded | Match view; game-over actions Rematch / Main menu |

### Session token in memory

| Aspect | Decision |
|---|---|
| Storage | Module variables in `auth.js`: the token and the username entered at login (`setSession`, `getToken`, `getUsername`, `clearSession`) |
| Why | A token in `localStorage` can be read by any injected script (XSS); memory storage limits the exposure to the lifetime of the tab |
| Logout | `clearSession()` + navigate to `/login`. The JWT itself stays valid until `exp` (no revocation, R-02) |
| Reload / new tab | The module is re-initialised, the token is gone, the player must log in again (R-06, TD-06) |
| Player name in header | The JWT carries only `sub` (`player_id`), not the username, so the header shows the username typed at login, kept in the session module |

### API client and error mapping

One API client module (`api.js`) is the only place that calls `fetch`. It does this for all pages:

- Base URL `/api` (same origin; nginx proxies to the Flask API).
- `Content-Type: application/json` and `Authorization: Bearer <token>` when a token exists.
- Parses the error envelope of §8.2 and maps its `error.code` to a user-readable message. The player never sees a raw status code.

| Status | Typical `error.code` | Message shown / action |
|---|---|---|
| `400` | `INVALID_FIELD`, `MISSING_FIELD` | "Please check <field>." (field from the envelope) |
| `401` | `UNAUTHORIZED`, `INVALID_CREDENTIALS` | Clear the session and navigate to `/login` (login page itself: "Invalid username or password.") |
| `403` | `NOT_YOUR_TURN`, `NOT_PARTICIPANT` | "It is not your turn." / "You are not a player in this match." |
| `404` | `MATCH_NOT_FOUND` | "Match not found. Check the match ID." |
| `409` | `MATCH_FULL`, `MATCH_FINISHED`, `CANNOT_JOIN_OWN_MATCH`, `USERNAME_TAKEN`, `MATCH_NOT_FINISHED`, `WAITING_FOR_OPPONENT` | "This match already has two players." / "This match is already finished." / "You cannot join your own match — share the match ID with your opponent." / "Username already taken." / "This match is not finished yet." / "Your opponent has not joined yet." |
| `422` | `INSUFFICIENT_MANA` | "Card costs X mana but you only have Y." (built by `MatchPage` from the hand and mana on screen) |
| other / network | — | "Something went wrong. Please try again." |

Messages are rendered in one error component with `role="alert"`. Two errors are not shown: a failed `POST /matches` on MatchesPage (TD-07) and a failed poll, which is repeated at the next interval.

### Polling

- `MatchPage` polls `GET /matches/{id}` every **2 seconds** (`POLL_INTERVAL_MS`) while the match is loaded and it is not the viewer's turn. The `useEffect` cleanup clears the interval when the turn changes or the page unmounts, so there is never more than one timer.
- **Waiting polling.** The same 2-second polling also runs while the opponent's seat is empty, although it is the creator's turn. It stops when a poll returns an opponent and it is the viewer's turn; if the opponent starts, the normal turn polling continues.
- Turn polling stops when `status` is `FINISHED`, and a `401` during polling ends the session (see API client).
- **Rematch polling.** A finished **PvP** match view polls `GET /matches/{id}` every **5 seconds** while its `rematch_id` is `null`, so the opponent learns about a rematch ("Your opponent wants a rematch — Join rematch", §6.6). It stops as soon as `rematch_id` is set or the page unmounts. A finished PvC view does not poll (the computer never requests a rematch).
- Polling is a known trade-off (TD-01); replacing it with WebSocket or SSE would only change this concept, not the pages.

### Domain events in the UI

The API returns the `events` of the current request (§8.5) as `{type, ...fields}` objects. The match view uses them only for the board: the two piles (played cards, the computer's cards revealed after End Turn), the board animations and the damage and healing indicators on the health bars (see Game board and animations). There is no event log: a panel listing every event as a readable line was planned, but it was dropped on the user's decision. The game-over banner ("You won" / "You lost") and the disabling of all controls are driven by the match view's `status` and `winner_id`, not by the `GameWon` event, because events are missing after a reload or on a poll (ADR-008). Events are not persisted by the API, so these effects only cover the response that carried the events.

### Accessibility and testability

- Every form field has a `<label htmlFor>` matching the input `id`; radio buttons for the game mode have their own labels. Component tests find elements by label and role (`getByLabelText`, `getByRole`) rather than by CSS selectors, so the accessible names are part of the tested contract. CSS classes are checked only for decoration without an accessible name (animation classes, bar fill, damage and healing indicators).
- Error messages use `role="alert"`; the hand is a list with `aria-label="Your hand"`.
- All other controls (Join, Logout, card tiles, menu entries, **Rematch** / **Join rematch** / **Main menu** buttons, the guide's card illustrations as `role="img"` with an accessible name such as "Card, 3 mana") follow the same rule: a visible label or accessible name, real `<button>` or link elements, controls disabled with the `disabled` attribute.

### Visual design

- One global stylesheet with CSS custom properties (colours, spacing, radius) declared on `:root`; no UI framework or CSS-in-JS dependency (ADR-007).
- Cards are rendered as card tiles that show the mana cost; health and mana are shown as bars (value / maximum: 30 health, 10 mana slots) next to the numbers, which stay visible as text for tests and screen readers.

### Game board and animations

**Board layout.** The match view is a game board rendered by `GameBoard` (§5.4):

| Area | Content |
|---|---|
| Top — opponent | `OpponentHand`: face-down card backs, one per card of the opponent's `hand_size` (values stay hidden; the API never sends them); opponent health bar |
| Centre — play area | The **Attack** pile and the **Heal** pile (`CardPile`), always visible; turn, waiting and game-over banner with its actions; error message |
| Bottom — player | `PlayerHand`: the viewer's cards as face-up tiles (mana cost and damage on the face); health bar, mana bar (mana / mana slots), End Turn |

**Playing a card.** A card is played in two steps: choose the card, then choose its target. Both ways below use the same state in `MatchPage`, the selected card; nothing is sent before the target is chosen.

| Way | Choose the card | Choose the target |
|---|---|---|
| Mouse or finger | Drag a card tile | Release it on the Attack pile or on the Heal pile; a card released anywhere else was not played and stays in the hand |
| Click, tap or keyboard | Click or tap the tile (`aria-pressed`) | The button **Attack for N** on the Attack pile or **Heal for N** on the Heal pile; choosing the card again or Escape cancels |

Both piles are highlighted and show their button while a card is dragged or selected. Dragging uses Pointer Events (`src/useCardDrag.js`, no npm dependency), because the browser's own drag and drop does not start on buttons in every browser and not on touch screens. The thrown cards of both players stay on their pile (`target` of `CardPlayed`) for the whole match as an untidy heap; only the top card is readable and exposed to assistive technology. `MatchPage` collects them from the responses, so a reload or a new match starts with empty piles, and in PvP the opponent's cards are missing, because a polling `GET` returns no events. N is the mana cost; the API decides how much is really healed.

**Animations.** Plain CSS only (`transition`, `@keyframes`, toggled by class names); no animation library.

| Trigger (from API state / events) | Animation |
|---|---|
| Player plays a card (`CardPlayed` in the play-card response) | The tile leaves the hand and flies onto its pile |
| A player loses health (`PlayerDamaged`, `BleedingOut`) | Damage indicator ("−N") floats over the hit player's health bar; the bar shrinks with a transition |
| A player gains health (`PlayerHealed`, also by the computer) | Healing indicator ("+N") floats over that player's health bar; the bar grows with a transition |
| A card is drawn (the hand is larger than in the previous state) | The new tile slides into the hand from the side |
| The viewer's card is discarded by Overload (`CardDiscarded`; PvC only, because in PvP the event is in the opponent's response) | A face-down card appears in the play area and fades |
| Computer turn in PvC (`CardPlayed` events of the computer in the end-turn response) | The played cards are revealed on their piles one after another; the last one stays on top |

Rules for animations:

- **State first, animation second.** The new state from the API is applied immediately; animations are decoration on top of it. Health, mana, hand size, turn and outcome are always present as accessible text and labels, so component tests check the same things whether or not an animation runs, and they never wait for an animation.
- **`prefers-reduced-motion`.** Under `@media (prefers-reduced-motion: reduce)` all transitions and keyframes are switched off; the state changes and the texts, labels and banner stay the same.
- Animations never block input longer than they run and never delay polling or API calls; a game-over state disables controls at once, independent of a running animation.
- jsdom (Vitest) does not run CSS animations, so tests stay deterministic.
