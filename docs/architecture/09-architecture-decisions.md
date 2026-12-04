# Chapter 9: Architecture Decisions

## ADR-001: Technology Stack (Flask, React 18, SQLite, pytest/pytest-bdd, Docker)

**Status:** Accepted

**Context:**
The project is a kata-scale web application with a small, well-defined domain. The course mandates Python 3.12 (TC-01), React 18 (TC-03), pytest + pytest-bdd (TC-05), and Docker (TC-06). The backend REST framework, database, and testing approach beyond the mandated tools are left to the team's discretion. The stack must support rapid local setup, isolated domain testing, and a reproducible CI environment.

**Decision:**
Use Python 3.12 + Flask for the backend, React 18 for the frontend SPA, SQLite for persistence, pytest + pytest-bdd for testing, and Docker + Docker Compose for containerisation.

**Rationale:**
- Flask is minimal and low-ceremony; it is the right fit for a small REST surface with two blueprints and no need for a full framework's conventions.
- SQLite requires no separate server process, eliminating setup friction. A single `.db` file on a Docker volume is sufficient for the low number of concurrent matches expected at kata scale.
- pytest-bdd lets Gherkin scenarios serve as both specification and executable tests, satisfying OC-04.
- Docker Compose gives a single-command startup and reproducible environments across machines, satisfying TC-06.

**Consequences:**
- SQLite's single-writer constraint is acceptable at kata scale but would require replacement (e.g. PostgreSQL) if concurrent write throughput became a requirement.
- Flask's lack of built-in async support is not a concern here; all operations are synchronous and fast.

---

## ADR-002: No AWS

**Status:** Accepted

**Context:**
AWS services (Lambda, DynamoDB, Cognito, API Gateway) are unavailable for this project (TC-07). The architecture must run entirely on a local machine or a generic host.

**Decision:**
Do not use any AWS services. All infrastructure is provided by Docker containers running on a standard host.

**Rationale:**
- The constraint is hard: AWS is not available.
- Docker Compose provides equivalent local reproducibility without cloud dependency.

**Consequences:**
- The system cannot leverage managed scaling, CDN, or cloud-native auth. These are not requirements at kata scale.
- When a hosting target is decided, the Docker Compose artefact is portable to any container-capable host without AWS-specific changes.

---

## ADR-003: Internal Authentication with bcrypt and JWT

**Status:** Accepted

**Context:**
Players must be identified to enforce turn order and prevent one player from acting for another. The original design delegated this to an external Identity Provider (OAuth2/JWT). That decision was reversed: the system now owns the full player lifecycle.

**Decision:**
Implement registration and login inside the Trading Card Game itself. Store hashed passwords in SQLite using bcrypt. Issue signed JWTs (HS256, 24-hour expiry) on login via `TokenService`. Verify JWTs on every protected endpoint using the `require_auth` decorator.

**Rationale:**
- Removing the external IdP eliminates a runtime dependency and simplifies local setup.
- bcrypt is an industry-standard adaptive hash; it is the correct choice for password storage.
- Stateless JWTs avoid a server-side session store, keeping the Flask API stateless between requests.
- HS256 is sufficient for a single-service system where the signing key never leaves the server.

**Consequences:**
- The system is now responsible for credential security (hashing, token expiry, secret rotation). This is manageable at kata scale with a well-chosen `JWT_SECRET` and bcrypt work factor.
- Token revocation is not supported (no blocklist). A 24-hour expiry is the only revocation mechanism. This is acceptable for the kata; a production system would need a revocation strategy.

---

## ADR-004: Modular Monolith with DDD Bounded Contexts and In-Process Domain Events

**Status:** Accepted

**Context:**
The domain has two distinct concerns: identity (registration, login) and game (match lifecycle, rules). These could be separate services, but the kata scale does not justify the operational overhead of microservices.

**Decision:**
Deploy a single Flask application (modular monolith) with two DDD bounded contexts: **Identity** and **Game**. Each context has its own Flask blueprint, its own Python modules, and its own database tables. Domain events are raised in-process and accumulated on the `Match` aggregate; they are not published to a message broker.

**Rationale:**
- A modular monolith enforces the same bounded-context boundaries as microservices but without network hops, distributed tracing, or separate deployment pipelines.
- In-process events are sufficient here: only `MatchService` consumes them (to build the API response). No cross-context reactions are needed.
- The module boundaries mean the system can be split into separate services later if scale demands it, without redesigning the domain model.

**Consequences:**
- Both contexts share one SQLite file and one process. A failure in one context takes down the other. Acceptable at kata scale.
- In-process events cannot fan out to external consumers. If future requirements add notifications or analytics, a message broker would need to be introduced.

---

## ADR-005: Two-Phase Turn Flow

**Status:** Accepted

**Context:**
The kata's turn sequence is: gain mana slot → refill mana → draw card → play cards → end turn. A single-request design (send all cards at once) forces the player to choose cards before seeing the drawn card and the refreshed mana, which is not faithful to the kata and creates a poor user experience.

**Decision:**
Split the turn into two phases. Phase 1 (start of turn: mana slot gain, mana gain, card draw) runs automatically when the previous turn ends, via `TurnEngine.begin_turn`. Phase 2 (card play) is driven by the player: one `POST /matches/{id}/cards` per card, followed by `POST /matches/{id}/end-turn`.

**Rationale:**
- The player sees the drawn card and refreshed mana before making decisions, which matches the kata's intent.
- Persisting state after every card means a disconnection mid-turn does not lose progress.
- The computer opponent follows the same two-phase contract, keeping the domain logic uniform.

**Consequences:**
- A PvP turn now requires at least two round-trips (one for the start-of-turn state, one or more for card plays, one for end-turn) instead of one. This is correct behaviour, not a drawback.
- The `Match` aggregate needs a `phase` field (`AWAITING_START` / `PLAY`) and a `status` field (`ACTIVE` / `FINISHED`) to guard against out-of-sequence requests. `phase` governs whether card play is permitted; `status` signals that the match is over.

---

## ADR-006: Greedy Computer Opponent

**Status:** Accepted; the choice of the card was changed by ADR-010

**Context:**
Player vs Computer mode requires an automated opponent. The opponent must be deterministic (testable), correct (follows all game rules including mana deduction per card), and simple to implement and maintain.

**Decision:**
Implement the computer opponent as a stateless loop in `ComputerAI`. On each iteration it calls `next_card(player_state)`, which returns the single highest-cost card the computer can still afford given its current mana, or `None` if none is affordable. `MatchService` calls `TurnEngine.play_card` for the returned card (which deducts mana), then repeats until `next_card` returns `None` or the win condition is met.

**Rationale:**
- Picking one card at a time and re-checking mana after each `play_card` call is correct: mana decreases with each card played, so choosing all cards up front from the starting mana would allow plays that are not actually affordable.
- The loop is deterministic: given the same `PlayerState`, it always produces the same sequence, making it fully testable with pytest-bdd.
- `ComputerAI` calls `TurnEngine.play_card` through the same code path as a human player, so rule enforcement is not duplicated.
- Implementing a more sophisticated AI (minimax, MCTS) would add complexity without contributing to the kata's architectural goals.

**Consequences:**
- The greedy opponent is beatable with simple strategies (e.g. holding low-cost cards). This is acceptable; gameplay balance is not a requirement of the kata.
- If a more capable AI is needed later, `next_card` is the single function to replace; the rest of the turn machinery is unchanged.

---

## ADR-007: Thin React SPA — React Router, No Global State Library, Token in Memory, No UI Framework

**Status:** Accepted

**Context:**
TC-03 mandates a React 18 SPA, but ADR-001 does not say how the SPA is structured. The SPA has five screens (register, login, match list, match view, root redirect), all game rules live in the Flask API (§4.6), and the only state shared between screens is the session token. The SPA needs routing with deep links, a place to keep the JWT, and a consistent look, without adding weight that the kata does not need.

**Decision:**
- Use **React Router 6** (`BrowserRouter`) for client-side routing; nginx falls back to `index.html` for every non-`/api` path. Authenticated routes are wrapped by one route guard.
- Use **no global state library** (no Redux, Zustand or React Context store). Each page owns its state with `useState` / `useEffect`; the session lives in a small module (`auth.js`).
- Keep the **JWT in memory only** — never in `localStorage`, `sessionStorage` or a cookie.
- Use **no UI framework and no animation library** (no Material UI, Bootstrap, Tailwind, Framer Motion). One global stylesheet with CSS variables, plain CSS transitions / keyframes that respect `prefers-reduced-motion`, and a few shared components.
- Call the API through relative `/api` URLs on the same origin; a shared API client with error mapping replaces the per-page `fetch` calls.

**Rationale:**
- React Router is the standard routing library for React; `BrowserRouter` gives readable URLs such as `/matches/42` that can be shared for PvP joins.
- The server is the source of truth for match state, so there is no client-side state to synchronise across pages; a store would add boilerplate without benefit.
- A token in memory cannot be read from storage by an injected script (XSS) and disappears when the tab closes.
- The UI surface is small; a framework would add bundle size and a styling vocabulary that the tests and the team do not need. Plain CSS variables give a consistent look.
- Same-origin calls through nginx avoid CORS configuration and keep the API URL out of the bundle.

**Consequences:**
- Reloading the page or opening a second tab ends the session; the player must log in again (R-06, TD-06). If this becomes a problem, the remediation is an HttpOnly refresh cookie issued by the API, not moving the JWT to `localStorage`.
- The route guard only improves navigation; authorisation stays on the API (§8.1).
- Without a store, data needed by two pages (e.g. the player name in the header) must live in the session module or be passed through the URL.
- Styling and components (card tile, bars, banner) must be written by hand; they are kept in one stylesheet and a few shared components to stay consistent.

---

## ADR-008: Persist the Winner on the Match Aggregate

**Status:** Accepted

**Context:**
Domain events are transient (ADR-004, §8.5): they exist only in the response of the request that raised them. The winner of a match is announced only by the `GameWon` event. A player who learns about the end of the match by polling, by reloading the page, or by opening the match later receives `status: FINISHED` from `GET /matches/{id}` but no `GameWon` event, so neither the API nor the SPA can say who won.

**Decision:**
Add `winner_id` to the `Match` aggregate. It is `null` while the match is `ACTIVE` and is set to the winner's `player_id` in the same `TurnEngine` step that sets `status` to `FINISHED` (`play_card` after damage, `begin_turn` after Bleeding Out). `MatchRepository` stores it with the rest of the aggregate, and the match view of every match endpoint includes `winner_id`. `GameWon` stays as a domain event; the SPA does not read it (the planned event log that would have shown it was dropped on the user's decision).

**Rationale:**
- The outcome is state, not just an event; state must survive the request.
- One field is enough; no event store is needed, which keeps ADR-004 (in-process, non-persisted events) unchanged.
- The SPA banner works the same after a card play, after end-turn, on a poll, and after a reload.

**Consequences:**
- Persistence: the aggregate is stored as JSON in the `matches.state` column, so no new SQL column is required. Rows written before this change have no `winner_id`; `MatchRepository.load` treats a missing value as `null`, and an explicit data migration in `src/game/migrations.py` (CV-05) sets `winner_id` for existing `FINISHED` rows to the player whose opponent's health is ≤ 0.
- The match view contract grows by one field; clients that ignore unknown fields are not affected.
- `status` and `winner_id` must be set together; a test checks that `FINISHED` always has a `winner_id` and `ACTIVE` never has one.

---

## ADR-009: Rematch as a New Match Linked from the Finished One

**Status:** Accepted; the starting player was changed by ADR-010

**Context:**
After a game the players want to play again without going back through the menu. In PvC this is one click. In PvP both players must end up in the **same** new match although each of them clicks on their own, possibly at the same moment, and without the PvP join step (sharing a match ID). A finished match is final (QS-C5: no further moves), its outcome is persisted (ADR-008), and matches are stored as one JSON document per row (`matches.state`).

**Options considered:**
1. **Reset the finished match in place** (fresh decks, health and mana on the same `match_id`). Simple URL handling, but it destroys the result of the finished game, breaks ADR-008 (`winner_id` would have to be cleared) and the "FINISHED is final" invariant, and a stale tab of the old game would suddenly show a different game.
2. **The client simply creates a new match** (`POST /matches`) and, in PvP, the opponent joins it by ID. No backend change, but the opponent has to learn the new ID somehow (copying it, or a separate "invitation" mechanism), and two players who click at the same time create two matches.
3. **A new match linked from the finished one** (`POST /matches/{id}/rematch`): the server creates a new match with the same mode and the same two players already seated and stores its ID as `rematch_id` on the finished match; a second request returns the linked match.
4. **A separate rematch-request entity** (request / accept / decline with its own table and state machine). Most flexible (e.g. a declined rematch), but a new aggregate, a new table and more endpoints for a feature that needs none of that.

**Decision:**
Option 3. `MatchService.rematch(match_id, player_id)` is allowed only for a participant (`403 NOT_PARTICIPANT`) of a `FINISHED` match (`409 MATCH_NOT_FINISHED`; unknown ID → `404 MATCH_NOT_FOUND`). If the finished match has no `rematch_id`, a new match is created with the same `mode` and the same two players seated, the requester in the first seat as the active player, the start of turn run as for a newly started match, and its ID stored as `rematch_id` on the finished match → `201` with the new match view. If `rematch_id` already exists, that match is returned unchanged → `200` (idempotent). The match view carries `rematch_id` (`null` until a rematch exists). The same endpoint serves PvC and PvP. The new match and the link are written in one transaction, and the link is only set while the stored `rematch_id` is still `null`; a request that loses this race returns the existing rematch.

**Rationale:**
- The finished match stays a historical record: status, players and `winner_id` are not touched; only the link is added.
- "Same players already seated" removes the PvP join step; the link on the finished match is the meeting point both players already know (they are both looking at it).
- Idempotency (`200` with the existing match) makes the second player's click and a double click harmless, with no separate accept step.
- The domain rule is a small extension of existing building blocks: `new_match`, seating and `begin_turn` are reused; no new aggregate, table or endpoint family.
- One endpoint for both modes keeps the SPA's game-over actions identical in PvC and PvP.

**Consequences:**
- Persistence: `rematch_id` is stored inside the JSON in `matches.state`, like `winner_id`; **no new SQL column**. Rows written before this change have no `rematch_id`; `MatchRepository.load` treats a missing value as `null`, which is exactly the right value for every existing match (no rematch was possible before), so **no data migration** is needed in `src/game/migrations.py` (CV-05).
- `MatchRepository` needs a write that inserts the new match and updates the finished one atomically, with the condition "`rematch_id` is still `null`" (e.g. one SQLite transaction with a check on the stored JSON, `json_extract(state, '$.rematch_id') IS NULL`).
- New error code `MATCH_NOT_FINISHED` (`409`) in the Match Blueprint, §8.2 and the SPA's message table (§8.6).
- The finished PvP view must poll slowly (5 s) while `rematch_id` is `null` so the opponent can follow (TD-01 polling trade-off; the polling ends when the link appears or the page closes).
- The opponent cannot decline: a rematch exists as soon as one player asks for it; the other simply does not join (the new match then stays `ACTIVE` with nobody acting, like an abandoned match today). The requester always starts the rematch (first seat), so the starting player alternates only if the players take turns asking.
- Rematches form a chain (each new match can get its own `rematch_id`); there is no history view over the chain.

---

## ADR-010: Attack or Heal and 3 Mana per Turn

**Status:** Accepted (implemented by GAME-STORY-019)

**Context:**
In the original kata, mana is refilled completely each turn and a card can only attack. Simulated matches with these rules showed two problems: the starting player won about 88% of them, and the player had no decision to make, because playing as many cards as possible was always right.

**Decision:**
The game deviates from the kata in three rules. They replace the kata rules; there is no second game mode.

| Rule | Kata | This game |
|---|---|---|
| Mana | Refilled to the number of slots each turn | +3 each turn, never more than the number of slots; unspent mana is kept |
| Card effect | Damages the opponent | Damages the opponent **or** heals its player by its mana cost, up to 30 health |
| Starting player | Not specified; until now the creator or the player who asked for the rematch | Chosen at random for every match, including rematches |

The computer follows the same rules (§5.3 *Computer strategy*). The win condition, the deck, the hand limit, the 10 mana slots, Bleeding Out and Overload stay as in the kata.

**Alternatives considered:**
1. **Minions** (cards that stay on the board and fight). The most decisions, but a new kind of card, combat rules and a new board: too large for the kata.
2. **Healing with a full refill.** Adds the choice between attacking and healing, but unspent mana is still lost, so playing as many cards as possible stays right and there is no reason to save mana.
3. **2 mana per turn.** Also limits the mana, but the cards pile up in the hand: in simulated matches Overload discarded about 7 cards per match.

**Rationale:**
- The kata itself suggests healing cards as an extra rule.
- With 3 mana per turn the player has to choose: play cheap cards now or save for an expensive one, attack or heal.
- Simulated matches between two players with the computer's strategy took about 41 turns (both players together), and the starting player won about 67% of them. The random choice makes the remaining advantage fair.
- The change is small: one line in `begin_turn`, a target in `play_card` and one more event.

**Consequences:**
- `POST /matches/{id}/cards` accepts a `target`. A request without it still attacks, so older clients keep working.
- No data migration: a stored match continues with the new rules from its next turn.
- Two players who both heal early can make a match long; it then ends by Bleeding Out, which limits its length.
- Playing a card takes two steps in the UI (§8.6 *Playing a card*).
- If the computer starts, the player first sees the board after its first turn. The match page loads the match with `GET /matches/{id}`, which carries no events (§8.5), so this first turn is not animated.
- Tests inject the choice of the starting player, as they already inject the shuffle.
