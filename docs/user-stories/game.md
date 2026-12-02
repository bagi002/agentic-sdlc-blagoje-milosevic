# GAME-STORY-001: Create a Match

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Match Blueprint, MatchService, Match, PlayerState); `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Core Game Rules, Game Modes); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authentication and Authorisation (Request authentication); `docs/architecture/09-architecture-decisions.md` — ADR-003
**Pareto**: Supporting

```
AS A logged-in player
I WANT to create a new match and choose Player vs Player or Player vs Computer
SO THAT I have a match to play in
```

> **Scope note:** the former IDENTITY-STORY-003 (authenticated request rejection) is folded into this story as GAME-BE-001.1 (`require_auth`). Every match endpoint requires a valid JWT (08 §8.1).

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Create a Player vs Computer match

**Scenario ID**: GAME-STORY-001-S1

**GIVEN**
* alice is logged in and holds a valid JWT

**WHEN**
* alice submits `POST /matches { "mode": "PvC" }` with `Authorization: Bearer <token>`

**THEN**
* the response status is `201 Created`
* the response body contains a `match_id`, `mode` = `PvC` and `status` = `ACTIVE`
* alice is a participant of the match and the computer is the second participant
* both players have `health` = `30`
* the computer has `hand_size` = `3` (opening hand)

---

### SCENARIO 2: Create a Player vs Player match

**Scenario ID**: GAME-STORY-001-S2

**GIVEN**
* alice is logged in and holds a valid JWT

**WHEN**
* alice submits `POST /matches { "mode": "PvP" }` with `Authorization: Bearer <token>`

**THEN**
* the response status is `201 Created`
* the response body contains a `match_id`, `mode` = `PvP` and `status` = `ACTIVE`
* the second participant is `null` (the match waits for an opponent to join, GAME-STORY-002)

---

### SCENARIO 3: Request without a JWT is rejected

**Scenario ID**: GAME-STORY-001-S3

**GIVEN**
* the client holds no token

**WHEN**
* `POST /matches { "mode": "PvC" }` is submitted without an `Authorization` header

**THEN**
* the response status is `401 Unauthorized`
* the `matches` table contains no new row

---

## INFRA Stories

### GAME-INFRA-001.1: Deployment — shared with IDENTITY-STORY-001

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers; §7.3 Docker Compose Structure

The match endpoints run in the same `api` container deployed in IDENTITY-INFRA-001.1, behind the same Nginx proxy in the `spa` container. No additional container is needed.

#### SCENARIO 1: Create-match endpoint is reachable through the proxy

**Scenario ID**: GAME-INFRA-001.1-S1

**GIVEN**
* both `spa` and `api` containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `POST http://localhost:80/api/matches` is submitted with a JSON body

**THEN**
* a response is returned from the application (any HTTP status, confirming the proxy path is live)

---

### GAME-INFRA-001.2: Data store — `matches` table (defined in GAME-INFRA-004.2)

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository component); `docs/architecture/02-constraints.md` — CV-05

The `matches` table is specified in GAME-INFRA-004.2 (`match_id` primary key, `state` JSON text). GAME-STORY-001 is the first Game story in implementation order, so the migration from GAME-INFRA-004.2 and `MatchRepository` from GAME-BE-004.2 are built together with this story. Mode and participant ids are part of the serialised `state`; no extra column is needed.

#### SCENARIO 1: A created match is stored as exactly one row

**Scenario ID**: GAME-INFRA-001.2-S1

**GIVEN**
* the `matches` table exists and is empty

**WHEN**
* `POST /matches { "mode": "PvC" }` is processed successfully

**THEN**
* the `matches` table contains exactly one row whose `match_id` equals the `match_id` in the response

---

### GAME-INFRA-001.3: Domain events — not applicable for match creation

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

§8.5 defines no domain event for match creation; events are raised only by `TurnEngine`. Match creation is recorded in the log instead (GAME-INFRA-001.4).

---

### GAME-INFRA-001.4: Structured logging for match creation

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 lists "match created" as an `INFO` lifecycle event. JWT tokens are never written to the log.

#### SCENARIO 1: Match creation emits an INFO log without the token

**Scenario ID**: GAME-INFRA-001.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a successful `POST /matches` request is processed

**THEN**
* stdout contains a JSON log line at level `INFO` with the event name `match_created` and the `match_id`
* no log line contains the JWT

---

### GAME-INFRA-001.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview; §7.4 Local Development

The Dockerfile, `requirements.txt` (incl. `PyJWT` from IDENTITY-STORY-002) and pytest layout from GAME-INFRA-004.5 are reused unchanged.

#### SCENARIO 1: Match creation and require_auth tests pass inside the container

**Scenario ID**: GAME-INFRA-001.5-S1

**GIVEN**
* the `kata-tests` image has been built with `docker build -t kata-tests .`

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the GAME-STORY-001 tests as passed

---

## BE Stories

### GAME-BE-001.1: `require_auth` decorator — reject missing, expired or invalid JWT

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authentication and Authorisation (Request authentication); §8.2 Error Handling; `docs/architecture/09-architecture-decisions.md` — ADR-003; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-S1

Implement the `require_auth` decorator provided by the Auth Blueprint (08 §8.1) together with `TokenService.verify_token(token) -> player_id`. The decorator reads `Authorization: Bearer <token>`, calls `verify_token`, and on success stores `player_id` (the `sub` claim) in Flask's `g` before the route runs. On any failure it returns `401 Unauthorized` with the §8.2 envelope `{ "error": { "code": "UNAUTHORIZED", ... } }` and the route function is not called. It is applied to every Match Blueprint endpoint. A successful pass-through is verified by GAME-BE-001.4-S1.

#### SCENARIO 1: Missing Authorization header returns 401

**Scenario ID**: GAME-BE-001.1-S1

**GIVEN**
* a route protected by `require_auth`

**WHEN**
* the route is called without an `Authorization` header

**THEN**
* the response status is `401 Unauthorized` with error code `UNAUTHORIZED`
* the route function is not called

#### SCENARIO 2: Expired token returns 401

**Scenario ID**: GAME-BE-001.1-S2

**GIVEN**
* a JWT signed with `JWT_SECRET` whose `exp` claim is in the past

**WHEN**
* the protected route is called with `Authorization: Bearer <expired-token>`

**THEN**
* the response status is `401 Unauthorized` with error code `UNAUTHORIZED`
* the route function is not called

#### SCENARIO 3: Token with an invalid signature returns 401

**Scenario ID**: GAME-BE-001.1-S3

**GIVEN**
* a JWT signed with a secret other than `JWT_SECRET`

**WHEN**
* the protected route is called with `Authorization: Bearer <token>`

**THEN**
* the response status is `401 Unauthorized` with error code `UNAUTHORIZED`
* the route function is not called

---

### GAME-BE-001.2: Match factory — new `Match` aggregate with opening hands

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (Match, PlayerState, Card); `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Core Game Rules); `docs/architecture/12-glossary.md` — Opening Hand, Phase

Implement a pure domain function `new_match(creator_id, mode) -> Match` (no I/O). Each `PlayerState` starts with `health=30`, `mana_slots=0`, `mana=0`, a 20-card deck with mana costs `0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8`, and 3 cards drawn from that deck into the hand. The match has a new `match_id`, `status=ACTIVE`, `phase=AWAITING_START`, the creator as active player, and the given `mode`. For `PvC` the second participant is the computer; for `PvP` it is empty until GAME-STORY-002.

#### SCENARIO 1: PvC match has two full player states with opening hands

**Scenario ID**: GAME-BE-001.2-S1

**GIVEN**
* `creator_id` = alice's id and `mode` = `PvC`

**WHEN**
* `new_match(creator_id, mode)` is called

**THEN**
* both player states have `health=30`, `mana_slots=0`, `mana=0`, 3 cards in hand and 17 cards in deck
* for each player, the mana costs of hand plus deck equal the 20-card kata deck exactly
* `status` is `ACTIVE`, `phase` is `AWAITING_START`, the active player is alice and the second participant is the computer

#### SCENARIO 2: PvP match has no second participant

**Scenario ID**: GAME-BE-001.2-S2

**GIVEN**
* `creator_id` = alice's id and `mode` = `PvP`

**WHEN**
* `new_match(creator_id, mode)` is called

**THEN**
* the second participant id is `None`
* `status` is `ACTIVE` and `phase` is `AWAITING_START`

---

### GAME-BE-001.3: `MatchService.create_match` — build and persist

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchService, MatchRepository)

Implement `MatchService.create_match(player_id, mode) -> Match`: call `new_match`, save the result via `MatchRepository.save` (GAME-BE-004.2), and return it. GAME-BE-003.2 later adds the start-of-turn call for PvC.

#### SCENARIO 1: Created match is saved and returned

**Scenario ID**: GAME-BE-001.3-S1

**GIVEN**
* a `MatchService` with a `MatchRepository` on an in-memory SQLite database

**WHEN**
* `MatchService.create_match(alice_id, "PvC")` is called

**THEN**
* `MatchRepository.load(match.match_id)` returns a match equal to the returned match

---

### GAME-BE-001.4: `Match Blueprint` — `POST /matches` endpoint

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (Match Blueprint); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Request authentication; §8.4 Input Validation

Implement `POST /matches`, protected by `require_auth`. Validate that `mode` is present and is `PvP` or `PvC` (else `400`), call `MatchService.create_match(g.player_id, mode)` and return `201 Created` with the serialised match state as seen by the creator.

#### SCENARIO 1: Valid request returns 201 for the authenticated player

**Scenario ID**: GAME-BE-001.4-S1

**GIVEN**
* the Flask test client holds a valid JWT for alice

**WHEN**
* `POST /matches` is called with `{ "mode": "PvC" }`

**THEN**
* the response status is `201 Created`
* `MatchService.create_match` was called with alice's `player_id` (taken from the JWT `sub` claim) and `"PvC"`
* the response body contains the `match_id`

#### SCENARIO 2: Unknown mode returns 400

**Scenario ID**: GAME-BE-001.4-S2

**GIVEN**
* the Flask test client holds a valid JWT for alice

**WHEN**
* `POST /matches` is called with `{ "mode": "solo" }`

**THEN**
* the response status is `400 Bad Request` and the body names `mode` as the offending field
* `MatchService.create_match` is not called

---

## FE Stories

### GAME-FE-001.1: Create match form with PvP / PvC choice

**Parent**: GAME-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.1 Level 1 — System (White-Box) (React SPA container); `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Game Modes); `docs/architecture/06-runtime-view.md` — §6.2 Player Login (Bearer header)

On the create/join page reached after login (IDENTITY-FE-002.1), the player selects `Player vs Player` or `Player vs Computer` and clicks Create. The SPA sends `POST /api/matches` with the in-memory JWT as `Bearer` header and, on `201`, navigates to the match view (GAME-FE-011.1) for the returned `match_id`.

#### SCENARIO 1: Choosing PvC sends the selected mode with the token

**Scenario ID**: GAME-FE-001.1-S1

**GIVEN**
* the logged-in player is on the create/join page

**WHEN**
* the player selects `Player vs Computer` and clicks Create

**THEN**
* the SPA sends `POST /api/matches` with body `{ "mode": "PvC" }` and header `Authorization: Bearer <token>`

#### SCENARIO 2: Successful creation opens the match view

**Scenario ID**: GAME-FE-001.1-S2

**GIVEN**
* the API returns `201 Created` with `{ "match_id": "m-1", ... }`

**WHEN**
* the response is received

**THEN**
* the browser navigates to `/matches/m-1`

---

# GAME-STORY-002: Join a Match

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Match Blueprint `POST /matches/{id}/join`, MatchService); `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Game Modes); `docs/architecture/08-crosscutting-concepts.md` — §8.2 Error Handling
**Pareto**: Supporting

```
AS A logged-in player
I WANT to join an open Player vs Player match by its ID
SO THAT I can play against the player who created it
```

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Second player joins an open PvP match

**Scenario ID**: GAME-STORY-002-S1

**GIVEN**
* alice created a PvP match `m-1` that has no second participant
* bob is logged in and holds a valid JWT

**WHEN**
* bob submits `POST /matches/m-1/join`

**THEN**
* the response status is `200 OK`
* the response body shows alice and bob as the two participants
* the match `status` is `ACTIVE`

---

### SCENARIO 2: Joining a match that already has two participants is rejected

**Scenario ID**: GAME-STORY-002-S2

**GIVEN**
* match `m-1` already has alice and bob as participants
* charlie is logged in

**WHEN**
* charlie submits `POST /matches/m-1/join`

**THEN**
* the response status is `409 Conflict` with error code `MATCH_FULL`
* the participants of `m-1` are still alice and bob

---

### SCENARIO 3: Joining an unknown match returns 404

**Scenario ID**: GAME-STORY-002-S3

**GIVEN**
* no match exists with id `unknown-id`

**WHEN**
* bob submits `POST /matches/unknown-id/join`

**THEN**
* the response status is `404 Not Found`

---

## INFRA Stories

### GAME-INFRA-002.1: Deployment — shared with GAME-STORY-001

**Parent**: GAME-STORY-002
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

Served by the same `api` container and Nginx proxy as GAME-INFRA-001.1.

#### SCENARIO 1: Join endpoint is reachable through the proxy

**Scenario ID**: GAME-INFRA-002.1-S1

**GIVEN**
* both containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `POST http://localhost:80/api/matches/{id}/join` is submitted

**THEN**
* a response is returned from the application (any HTTP status, confirming the proxy path is live)

---

### GAME-INFRA-002.2: Data store — shared with GAME-INFRA-001.2

**Parent**: GAME-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository)

Joining updates the existing `matches` row; no schema change. The upsert behaviour is already verified by GAME-BE-004.2-S2.

---

### GAME-INFRA-002.3: Domain events — not applicable for joining

**Parent**: GAME-STORY-002
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

§8.5 defines no domain event for joining a match. The start-of-turn that follows a join is covered by GAME-STORY-003.

---

### GAME-INFRA-002.4: Structured logging for joining

**Parent**: GAME-STORY-002
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

Joining is a match lifecycle event and is logged at `INFO`.

#### SCENARIO 1: Join emits an INFO log

**Scenario ID**: GAME-INFRA-002.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a successful `POST /matches/{id}/join` request is processed

**THEN**
* stdout contains a JSON log line at level `INFO` with the event name `match_joined` and the `match_id`

---

### GAME-INFRA-002.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-002
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview

No new dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: Join tests pass inside the container

**Scenario ID**: GAME-INFRA-002.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the GAME-STORY-002 tests as passed

---

## BE Stories

### GAME-BE-002.1: `MatchService.join_match` — seat the second player

**Parent**: GAME-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchService)

Implement `MatchService.join_match(match_id, player_id) -> Match`: load the match (`MatchNotFoundError` if absent), raise `MatchFullError` if the second participant is already set (this includes every PvC match), otherwise set `player_id` as the second participant, save and return the match. GAME-BE-003.2 later adds the start-of-turn call.

#### SCENARIO 1: Player is seated as second participant

**Scenario ID**: GAME-BE-002.1-S1

**GIVEN**
* a saved PvP match created by alice with no second participant

**WHEN**
* `MatchService.join_match(match_id, bob_id)` is called

**THEN**
* the returned and saved match has bob as second participant

#### SCENARIO 2: Full match raises MatchFullError

**Scenario ID**: GAME-BE-002.1-S2

**GIVEN**
* a saved match with alice and bob as participants

**WHEN**
* `MatchService.join_match(match_id, charlie_id)` is called

**THEN**
* `MatchFullError` is raised
* `MatchRepository.save` is not called

---

### GAME-BE-002.2: `Match Blueprint` — `POST /matches/{id}/join` endpoint

**Parent**: GAME-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (Match Blueprint); `docs/architecture/08-crosscutting-concepts.md` — §8.2 Error Handling

Implement `POST /matches/{id}/join`, protected by `require_auth` (GAME-BE-001.1). Calls `MatchService.join_match(id, g.player_id)`. Maps `MatchNotFoundError` → `404`, `MatchFullError` → `409` (`MATCH_FULL`). Success returns `200 OK` with the match state as seen by the joining player.

#### SCENARIO 1: Successful join returns 200

**Scenario ID**: GAME-BE-002.2-S1

**GIVEN**
* the Flask test client holds a valid JWT for bob
* `MatchService.join_match` returns the joined match

**WHEN**
* `POST /matches/m-1/join` is called

**THEN**
* the response status is `200 OK`
* `MatchService.join_match` was called with `m-1` and bob's `player_id`

#### SCENARIO 2: Full match returns 409

**Scenario ID**: GAME-BE-002.2-S2

**GIVEN**
* `MatchService.join_match` raises `MatchFullError`

**WHEN**
* `POST /matches/m-1/join` is called

**THEN**
* the response status is `409 Conflict` and the body matches `{ "error": { "code": "MATCH_FULL", ... } }`

---

## FE Stories

Not applicable in the kata scope. The scope decision limits FE work to GAME-STORY-001 and GAME-STORY-011; the join action is exercised through the API with a match ID shared out of band (there is no match listing, `docs/architecture/11-risks-and-technical-debts.md` — TD-05).

---

# GAME-STORY-003: Start-of-Turn Phase

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box), Turn execution flow, Phase 1 — Start of turn; `docs/architecture/06-runtime-view.md` — §6.3 Human Player Turn (Two-Phase Flow); `docs/architecture/09-architecture-decisions.md` — ADR-005; `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Core Game Rules)
**Pareto**: Supporting

```
AS A player whose turn begins
I WANT to gain a mana slot, have my mana refilled and draw a card automatically
SO THAT I see my updated hand and mana before I choose which cards to play
```

Bleeding Out (empty deck) and Overload (full hand) are the special cases of the draw and are specified in GAME-STORY-006 and GAME-STORY-007. The start of later turns (after `end-turn`) is triggered by GAME-STORY-005.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: First turn starts when a PvC match is created

**Scenario ID**: GAME-STORY-003-S1

**GIVEN**
* alice is logged in

**WHEN**
* alice submits `POST /matches { "mode": "PvC" }`

**THEN**
* the response shows `phase` = `PLAY` with alice as active player
* alice has `mana_slots` = `1`, `mana` = `1`, `hand_size` = `4` and `deck_size` = `16`

---

### SCENARIO 2: First turn starts when the second player joins a PvP match

**Scenario ID**: GAME-STORY-003-S2

**GIVEN**
* alice created a PvP match `m-1` (phase `AWAITING_START`)

**WHEN**
* bob submits `POST /matches/m-1/join`

**THEN**
* the response shows `phase` = `PLAY` with alice as active player
* alice has `mana_slots` = `1`, `mana` = `1` and `hand_size` = `4`
* bob has `mana_slots` = `0`, `mana` = `0` and `hand_size` = `3`

---

## INFRA Stories

### GAME-INFRA-003.1: Deployment — not applicable

**Parent**: GAME-STORY-003
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow

No new endpoint. `begin_turn` runs inside `POST /matches`, `POST /matches/{id}/join` and `POST /matches/{id}/end-turn`, which are already deployed.

---

### GAME-INFRA-003.2: Data store — shared with GAME-INFRA-001.2

**Parent**: GAME-STORY-003
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository)

`mana_slots`, `mana`, `deck`, `hand` and `phase` are part of the serialised `Match` state; no schema change. Round-tripping is verified by GAME-BE-004.2-S1.

---

### GAME-INFRA-003.3: Domain events — not applicable for a normal draw

**Parent**: GAME-STORY-003
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

§8.5 defines no event for mana gain, refill or a normal draw. The events `begin_turn` can raise (`BleedingOut`, `CardDiscarded`, `GameWon`) are covered by GAME-STORY-006, GAME-STORY-007 and GAME-STORY-009.

---

### GAME-INFRA-003.4: Structured logging for turn start

**Parent**: GAME-STORY-003
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 lists "turn started" as an `INFO` lifecycle event. Hand contents are not logged at `INFO`.

#### SCENARIO 1: Turn start emits an INFO log

**Scenario ID**: GAME-INFRA-003.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a request that runs `begin_turn` is processed (e.g. `POST /matches { "mode": "PvC" }`)

**THEN**
* stdout contains a JSON log line at level `INFO` with the event name `turn_started` and the `match_id`

---

### GAME-INFRA-003.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-003
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T1

No new dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: begin_turn tests pass inside the container

**Scenario ID**: GAME-INFRA-003.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the `begin_turn` tests as passed

---

## BE Stories

### GAME-BE-003.1: `TurnEngine.begin_turn` — mana slot gain, refill, draw

**Parent**: GAME-STORY-003
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (TurnEngine component), Phase 1 — Start of turn; `docs/architecture/12-glossary.md` — Mana Slot, Phase

Implement `TurnEngine.begin_turn(match) -> Match` as a pure function for the active player: `mana_slots` +1 (maximum 10), `mana` = `mana_slots`, move the top card of the deck into the hand, and set `phase=PLAY` while `status` is `ACTIVE`. The empty-deck and full-hand branches are added by GAME-BE-006.1 and GAME-BE-007.1.

#### SCENARIO 1: Gain a slot, refill mana and draw one card

**Scenario ID**: GAME-BE-003.1-S1

**GIVEN**
* the active player has `mana_slots=3`, `mana=0`, 3 cards in hand, 12 cards in deck, and `phase=AWAITING_START`

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `mana_slots=4`, `mana=4`, 4 cards in hand and 11 cards in deck
* the card added to the hand is the former top card of the deck
* `phase` is `PLAY`

#### SCENARIO 2: Mana slots never exceed 10

**Scenario ID**: GAME-BE-003.1-S2

**GIVEN**
* the active player has `mana_slots=10` and `mana=2`

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `mana_slots=10` and `mana=10`

#### SCENARIO 3: The opponent's state is untouched

**Scenario ID**: GAME-BE-003.1-S3

**GIVEN**
* the opponent has `mana_slots=2`, `mana=1` and 3 cards in hand

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the opponent still has `mana_slots=2`, `mana=1` and 3 cards in hand

---

### GAME-BE-003.2: `MatchService` — run the first start-of-turn when the match begins

**Parent**: GAME-STORY-003
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow, Phase 1 step 1 ("or match creation for the opening hand"); `docs/architecture/12-glossary.md` — Phase

Extend `MatchService.create_match` (PvC) and `MatchService.join_match` (PvP) so that, once both participants are seated, `TurnEngine.begin_turn` runs for the creator before the match is saved. A PvP match without a second participant stays in `AWAITING_START`.

#### SCENARIO 1: PvC creation saves the match in PLAY phase

**Scenario ID**: GAME-BE-003.2-S1

**GIVEN**
* a `MatchService` with an in-memory repository

**WHEN**
* `MatchService.create_match(alice_id, "PvC")` is called

**THEN**
* the saved match has `phase=PLAY` and alice has `mana_slots=1` and 4 cards in hand

#### SCENARIO 2: PvP creation waits; join starts the first turn

**Scenario ID**: GAME-BE-003.2-S2

**GIVEN**
* `MatchService.create_match(alice_id, "PvP")` returned a match with `phase=AWAITING_START`

**WHEN**
* `MatchService.join_match(match_id, bob_id)` is called

**THEN**
* the saved match has `phase=PLAY`, alice as active player with `mana_slots=1` and 4 cards in hand

---

## FE Stories

None. This is a rule story with no UI of its own; the resulting hand and mana are displayed by GAME-FE-011.1.

---

# GAME-STORY-004: Play a Card

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box), Phase 2 — Card play; `docs/architecture/06-runtime-view.md` — §6.3 Human Player Turn (Two-Phase Flow); `docs/architecture/09-architecture-decisions.md` — ADR-005
**Pareto**: Core

```
AS A player whose turn it is
I WANT to play a card from my hand by spending its mana cost
SO THAT I deal damage to my opponent and advance toward winning the match
```

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Playing an affordable card deducts mana and deals damage

**Scenario ID**: GAME-STORY-004-S1

**GIVEN**
* a match is `ACTIVE`, in `PLAY` phase
* it is alice's turn
* alice has `mana=3`, and her hand contains a card with `mana_cost=2` at index 0

**WHEN**
* alice submits `POST /matches/{id}/cards { "card_index": 0 }`

**THEN**
* the response status is `200 OK`
* alice's `mana` is now `1` (3 − 2)
* the opponent's `health` is reduced by `2`
* the card is removed from alice's hand
* the response body includes a `CardPlayed` event and a `PlayerDamaged` event

---

### SCENARIO 2: Playing a card the player cannot afford is rejected

**Scenario ID**: GAME-STORY-004-S2

**GIVEN**
* it is alice's turn, match is in `PLAY` phase
* alice has `mana=1`, and her hand contains a card with `mana_cost=4` at index 0

**WHEN**
* alice submits `POST /matches/{id}/cards { "card_index": 0 }`

**THEN**
* the response status is `422 Unprocessable Entity`
* the response body matches `{ "error": { "code": "INSUFFICIENT_MANA", ... } }`
* alice's mana and the opponent's health are unchanged
* the card remains in alice's hand

---

### SCENARIO 3: Playing a card out of turn is forbidden

**Scenario ID**: GAME-STORY-004-S3

**GIVEN**
* a match is `ACTIVE`, in `PLAY` phase
* it is alice's turn, not bob's

**WHEN**
* bob submits `POST /matches/{id}/cards { "card_index": 0 }` with his valid JWT

**THEN**
* the response status is `403 Forbidden`
* the match state is unchanged

---

### SCENARIO 4: Multiple cards may be played in sequence within one turn

**Scenario ID**: GAME-STORY-004-S4

**GIVEN**
* it is alice's turn, match in `PLAY` phase
* alice has `mana=5`, hand contains a card with `mana_cost=3` at index 0 and a card with `mana_cost=2` at index 1

**WHEN**
* alice submits `POST /matches/{id}/cards { "card_index": 0 }`, then `POST /matches/{id}/cards { "card_index": 0 }` (the second card is now at index 0 after the first was removed)

**THEN**
* after both requests alice's `mana` is `0` (5 − 3 − 2)
* the opponent's health has decreased by `5` total
* both `CardPlayed` events appear in the respective responses

---

## INFRA Stories

### GAME-INFRA-004.1: Deploy the Game service container

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers; §7.3 Docker Compose Structure

The `api` container that serves match endpoints is the same container deployed in IDENTITY-INFRA-001.1. No additional container is needed. This story verifies that `POST /api/matches/{id}/cards` is reachable through the Nginx proxy on port 80 when a valid JWT is present.

#### SCENARIO 1: Card-play endpoint is reachable through the proxy

**Scenario ID**: GAME-INFRA-004.1-S1

**GIVEN**
* both `spa` and `api` containers are running (per IDENTITY-INFRA-001.1)
* the Nginx configuration in the `spa` container proxies `/api/*` to the `api` container on port 5000

**WHEN**
* `POST http://localhost:80/api/matches/{id}/cards` is submitted with an `Authorization: Bearer <token>` header and a valid JSON body

**THEN**
* a response is returned from the application (any HTTP status, confirming the full proxy path is live)

---

### GAME-INFRA-004.2: Create the `matches` table with an explicit migration

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository component); `docs/architecture/02-constraints.md` — CV-05

Create the `matches` SQLite table via an explicit migration that runs at container startup. The schema must store the full serialised `Match` aggregate as a JSON blob, with `match_id` (UUID, primary key) and `state` (text, not null) as the minimum columns needed for `MatchRepository` to serialise and deserialise aggregates.

#### SCENARIO 1: Migration creates the table on a fresh database

**Scenario ID**: GAME-INFRA-004.2-S1

**GIVEN**
* the `tcg_data` volume contains a `tcg.db` file with only the `players` table (from IDENTITY-INFRA-001.2)

**WHEN**
* the migration script runs at `api` container startup

**THEN**
* `PRAGMA table_info(matches)` returns at minimum columns `match_id` and `state`
* the `players` table and its existing data are unaffected

#### SCENARIO 2: Migration is idempotent on restart

**Scenario ID**: GAME-INFRA-004.2-S2

**GIVEN**
* `tcg.db` already contains the `matches` table with one row

**WHEN**
* the `api` container restarts and the migration runs again

**THEN**
* the existing row is still present
* no error is raised

---

### GAME-INFRA-004.3: In-process domain events wired to MatchService

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; `docs/architecture/09-architecture-decisions.md` — ADR-004

`TurnEngine.play_card` accumulates `CardPlayed` and `PlayerDamaged` events on the `Match` aggregate. `MatchService` reads and serialises these events into the API response after each `POST /matches/{id}/cards` call. No message broker is used; events are cleared from the aggregate at the start of each request and are not persisted to the database.

#### SCENARIO 1: CardPlayed and PlayerDamaged events appear in the response

**Scenario ID**: GAME-INFRA-004.3-S1

**GIVEN**
* a match is `ACTIVE` in `PLAY` phase with the active player having sufficient mana

**WHEN**
* `POST /matches/{id}/cards` is processed successfully

**THEN**
* the response body contains an `events` list that includes a `CardPlayed` entry and a `PlayerDamaged` entry
* the `matches` table row for this match does **not** store the event list (events are transient)

#### SCENARIO 2: Events are cleared between requests

**Scenario ID**: GAME-INFRA-004.3-S2

**GIVEN**
* a first `POST /matches/{id}/cards` was processed, producing `CardPlayed` and `PlayerDamaged` events

**WHEN**
* a second `POST /matches/{id}/cards` is processed for the same match

**THEN**
* the second response contains only the events raised during the second request
* events from the first request do not appear in the second response

---

### GAME-INFRA-004.4: Structured logging for card-play requests

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

Each `POST /matches/{id}/cards` request must emit an `INFO` log entry. Business-rule violations (`InsufficientManaError`) must emit a `WARNING`. Unexpected failures must emit `ERROR` with a stack trace. No game state values that constitute sensitive player data (hand contents) are written at `INFO` level in production.

#### SCENARIO 1: Successful card play emits an INFO log

**Scenario ID**: GAME-INFRA-004.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a successful `POST /matches/{id}/cards` request is processed

**THEN**
* stdout contains a JSON log line at level `INFO` that includes the `match_id` and an event name (e.g. `card_played`)

#### SCENARIO 2: Insufficient mana emits a WARNING log

**Scenario ID**: GAME-INFRA-004.4-S2

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a `POST /matches/{id}/cards` request is rejected with `InsufficientManaError`

**THEN**
* stdout contains a JSON log line at level `WARNING` that includes the `match_id`
* no stack trace is written (this is a business-rule violation, not an unexpected error)

---

### GAME-INFRA-004.5: Docker build and test-suite execution pipeline

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview; §7.4 Local Development

Verify the Module 4 build-and-test process for the Game domain: `docker build -t kata-tests .` produces a valid image and `docker run --rm kata-tests` runs the pytest suite, including the `TurnEngine`, `MatchRepository` and `MatchService` tests, inside the container. `MatchRepository` serialises the aggregate with the standard library `json` module (05 §5.3), so no extra serialisation package is needed.

#### SCENARIO 1: Dockerfile builds successfully

**Scenario ID**: GAME-INFRA-004.5-S1

**GIVEN**
* the workspace contains a `Dockerfile`, `requirements.txt`, `src/`, and `tests/` at the project root

**WHEN**
* `docker build -t kata-tests .` is executed

**THEN**
* the image `kata-tests` is created with exit code 0
* all layers complete without error, including `pip install --no-cache-dir -r requirements.txt`

#### SCENARIO 2: Dependencies install correctly from requirements.txt

**Scenario ID**: GAME-INFRA-004.5-S2

**GIVEN**
* `requirements.txt` exists at the project root and lists `pytest` and `flask`

**WHEN**
* the Docker image build executes the `pip install` layer

**THEN**
* all packages listed in `requirements.txt` install without version conflicts or missing-dependency errors

#### SCENARIO 3: Project structure supports pytest discovery

**Scenario ID**: GAME-INFRA-004.5-S3

**GIVEN**
* the image contains `src/` and `tests/`
* `tests/` contains at least one Game domain test file

**WHEN**
* pytest runs with `pytest tests/ -v --tb=short` inside the container

**THEN**
* pytest discovers the Game domain tests under `tests/` without `ModuleNotFoundError` for modules under `src/`

#### SCENARIO 4: Test suite runs and exits zero inside the container

**Scenario ID**: GAME-INFRA-004.5-S4

**GIVEN**
* the `kata-tests` image has been built successfully

**WHEN**
* `docker run --rm kata-tests` is executed (default `CMD ["pytest", "tests/", "-v", "--tb=short"]`)

**THEN**
* the container exits with code 0
* pytest output shows the Game domain tests passed

---

## BE Stories

### GAME-BE-004.1: `TurnEngine.play_card` — pure function: mana deduction, damage, win check

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (TurnEngine component); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C1, QS-C4, QS-C5

Implement `TurnEngine.play_card(match: Match, card: Card) -> Match` as a pure function (no I/O). It must: (1) raise `InsufficientManaError` if the active player's mana is less than the card's cost; (2) deduct the mana cost from the active player; (3) deal damage equal to the mana cost to the opponent — 0-mana cards deal no damage so `PlayerDamaged` is only appended when health actually decreases (the Dud rule is covered fully by GAME-STORY-008); (4) always append a `CardPlayed` event; (5) append a `PlayerDamaged` event only when mana_cost > 0; (6) if the opponent's health reaches ≤ 0, set `match.status = FINISHED` and append a `GameWon` event; (7) return the updated `Match`.

#### SCENARIO 1: Card cost equals remaining mana — card played, mana reaches 0, no error

**Scenario ID**: GAME-BE-004.1-S1

**GIVEN**
* a `Match` in `PLAY` phase with active player mana=3, opponent health=30
* a `Card` with `mana_cost=3`

**WHEN**
* `TurnEngine.play_card(match, card)` is called

**THEN**
* the returned match has active player mana=0
* the returned match has opponent health=27
* `match.events` contains a `CardPlayed` event followed by a `PlayerDamaged` event
* `match.status` remains `ACTIVE`
* no exception is raised

#### SCENARIO 2: Affordable card deducts mana and deals damage

**Scenario ID**: GAME-BE-004.1-S2

**GIVEN**
* a `Match` in `PLAY` phase with active player mana=3, opponent health=30
* a `Card` with `mana_cost=2`

**WHEN**
* `TurnEngine.play_card(match, card)` is called

**THEN**
* the returned match has active player mana=1
* the returned match has opponent health=28
* `match.events` contains a `CardPlayed` event followed by a `PlayerDamaged` event
* `match.status` remains `ACTIVE`

#### SCENARIO 3: Unaffordable card raises InsufficientManaError without modifying the match

**Scenario ID**: GAME-BE-004.1-S3

**GIVEN**
* a `Match` in `PLAY` phase with active player mana=1, opponent health=30
* a `Card` with `mana_cost=4`

**WHEN**
* `TurnEngine.play_card(match, card)` is called

**THEN**
* `InsufficientManaError` is raised
* the input match is not modified: active player mana remains 1, opponent health remains 30, `match.events` is unchanged

#### SCENARIO 4: Card that reduces opponent health to exactly 0 sets match FINISHED

**Scenario ID**: GAME-BE-004.1-S4

**GIVEN**
* active player mana=5, opponent health=3
* a `Card` with `mana_cost=3`

**WHEN**
* `TurnEngine.play_card(match, card)` is called

**THEN**
* the returned match has opponent health=0
* `match.status` is `FINISHED`
* `match.events` contains `CardPlayed`, `PlayerDamaged`, and `GameWon` events (in that order)

#### SCENARIO 5: Card that reduces opponent health below 0 also sets match FINISHED

**Scenario ID**: GAME-BE-004.1-S5

**GIVEN**
* active player mana=5, opponent health=2
* a `Card` with `mana_cost=5`

**WHEN**
* `TurnEngine.play_card(match, card)` is called

**THEN**
* the returned match has opponent health=-3
* `match.status` is `FINISHED`
* `match.events` contains `CardPlayed`, `PlayerDamaged`, and `GameWon` events

---

### GAME-BE-004.2: `MatchRepository` — load and save a Match aggregate

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository component)

Implement `MatchRepository.save(match: Match) -> None` and `MatchRepository.load(match_id: UUID) -> Match`. `save` serialises the `Match` aggregate to JSON and upserts it into the `matches` table. `load` reads the row and deserialises it back to a `Match` dataclass. All SQL is confined to this class (CV-04).

#### SCENARIO 1: Save then load round-trips the full aggregate

**Scenario ID**: GAME-BE-004.2-S1

**GIVEN**
* an in-memory SQLite database with the `matches` table created
* a `Match` aggregate with two `PlayerState` objects, `status=ACTIVE`, `phase=PLAY`

**WHEN**
* `MatchRepository.save(match)` is called, then `MatchRepository.load(match.match_id)` is called

**THEN**
* the loaded `Match` has the same `match_id`, `status`, `phase`, and both `PlayerState` values as the original

#### SCENARIO 2: Save is idempotent — repeated saves update the row

**Scenario ID**: GAME-BE-004.2-S2

**GIVEN**
* a match has been saved once with `opponent health=30`

**WHEN**
* the match is mutated (opponent health set to 28) and saved again

**THEN**
* `MatchRepository.load(match_id)` returns the match with opponent health=28
* the `matches` table still contains exactly one row for this `match_id`

#### SCENARIO 3: Loading an unknown match_id raises MatchNotFoundError

**Scenario ID**: GAME-BE-004.2-S3

**GIVEN**
* the `matches` table contains no row for a given `match_id`

**WHEN**
* `MatchRepository.load(match_id)` is called

**THEN**
* `MatchNotFoundError` is raised

---

### GAME-BE-004.3: `MatchService.play_card` — orchestration: auth, phase guard, engine call, persist

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchService component); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authorisation within a match; `docs/architecture/06-runtime-view.md` — §6.3 Human Player Turn (Two-Phase Flow)

Implement `MatchService.play_card(match_id: UUID, player_id: UUID, card_index: int) -> Match`. It must: (1) load the match via `MatchRepository`; (2) raise `MatchNotFoundError` if absent; (3) raise `NotParticipantError` if `player_id` is not one of the two match participants; (4) raise `MatchFinishedError` if `match.status` is `FINISHED` — a finished match retains `phase=PLAY` from the last card that ended it, so a phase check alone is insufficient (see §6.3 error paths: "Match already finished → 409 Conflict"); (5) raise `NotYourTurnError` if it is not `player_id`'s turn; (6) raise `WrongPhaseError` if `match.phase` is not `PLAY`; (7) look up the card at `card_index` in the active player's hand, raising `InvalidCardIndexError` if out of range; (8) call `TurnEngine.play_card(match, card)`; (9) save the updated match via `MatchRepository`; (10) return the updated `Match`.

#### SCENARIO 1: Valid card play returns updated match

**Scenario ID**: GAME-BE-004.3-S1

**GIVEN**
* a match exists in `PLAY` phase for alice and bob
* it is alice's turn, alice has mana=3 and a card with mana_cost=2 at index 0

**WHEN**
* `MatchService.play_card(match_id, alice_id, card_index=0)` is called

**THEN**
* the returned match has alice's mana=1 and the opponent's health reduced by 2
* `MatchRepository.save` was called with the updated match

#### SCENARIO 2: Non-participant is rejected

**Scenario ID**: GAME-BE-004.3-S2

**GIVEN**
* a match exists for alice and bob

**WHEN**
* `MatchService.play_card(match_id, charlie_id, card_index=0)` is called

**THEN**
* `NotParticipantError` is raised
* `MatchRepository.save` is **not** called

#### SCENARIO 3: Out-of-turn play is rejected

**Scenario ID**: GAME-BE-004.3-S3

**GIVEN**
* a match is in `PLAY` phase and it is alice's turn

**WHEN**
* `MatchService.play_card(match_id, bob_id, card_index=0)` is called

**THEN**
* `NotYourTurnError` is raised
* `MatchRepository.save` is **not** called

#### SCENARIO 4: Card play on a FINISHED match is rejected

**Scenario ID**: GAME-BE-004.3-S4

**GIVEN**
* a match has `status=FINISHED` (and `phase=PLAY`, as left by the card that ended it)

**WHEN**
* `MatchService.play_card(match_id, alice_id, card_index=0)` is called

**THEN**
* `MatchFinishedError` is raised
* `MatchRepository.save` is **not** called

---

### GAME-BE-004.4: `Match Blueprint` — `POST /matches/{id}/cards` endpoint

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (Match Blueprint component); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Request authentication; §8.2 Error Handling; §8.4 Input Validation

Implement the Flask route `POST /matches/{id}/cards`, protected by the `require_auth` decorator. It validates that `card_index` is present and is a non-negative integer, calls `MatchService.play_card`, and maps domain exceptions to HTTP status codes: `MatchNotFoundError` → 404, `NotParticipantError` → 403, `NotYourTurnError` → 403, `WrongPhaseError` → 409, `MatchFinishedError` → 409, `InsufficientManaError` → 422, `InvalidCardIndexError` → 400. The response body on success is the full serialised match state plus the event list.

#### SCENARIO 1: Valid card play returns 200 with updated state and events

**Scenario ID**: GAME-BE-004.4-S1

**GIVEN**
* the Flask test client is initialised with a valid JWT for alice
* `MatchService.play_card` returns an updated `Match` with `CardPlayed` and `PlayerDamaged` events

**WHEN**
* `POST /matches/{id}/cards` is called with `{ "card_index": 0 }`

**THEN**
* response status is `200 OK`
* response body contains the updated match state (mana, health) and an `events` list with `CardPlayed` and `PlayerDamaged`

#### SCENARIO 2: Insufficient mana returns 422

**Scenario ID**: GAME-BE-004.4-S2

**GIVEN**
* `MatchService.play_card` raises `InsufficientManaError`

**WHEN**
* `POST /matches/{id}/cards` is called

**THEN**
* response status is `422 Unprocessable Entity`
* response body matches `{ "error": { "code": "INSUFFICIENT_MANA", ... } }`

#### SCENARIO 3: Out-of-turn play returns 403

**Scenario ID**: GAME-BE-004.4-S3

**GIVEN**
* `MatchService.play_card` raises `NotYourTurnError`

**WHEN**
* `POST /matches/{id}/cards` is called

**THEN**
* response status is `403 Forbidden`
* response body matches `{ "error": { "code": "NOT_YOUR_TURN", ... } }`

#### SCENARIO 4: Non-integer card_index returns 400

**Scenario ID**: GAME-BE-004.4-S4

**GIVEN**
* the Flask test client is initialised with a valid JWT

**WHEN**
* `POST /matches/{id}/cards` is called with `{ "card_index": "two" }`

**THEN**
* response status is `400 Bad Request`
* response body names `card_index` as the offending field
* `MatchService.play_card` is **not** called

#### SCENARIO 5: Play on a finished match returns 409

**Scenario ID**: GAME-BE-004.4-S5

**GIVEN**
* `MatchService.play_card` raises `MatchFinishedError`

**WHEN**
* `POST /matches/{id}/cards` is called

**THEN**
* response status is `409 Conflict`
* response body matches `{ "error": { "code": "MATCH_FINISHED", ... } }`

---

## FE Stories

### GAME-FE-004.1: Card play UI — hand display and card selection

**Parent**: GAME-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.1 Level 1 — System (White-Box) (React SPA container); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authorisation within a match (Hand visibility); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U1, QS-U2

Implement the React match view's card-play interaction. The player's hand is displayed as a list of cards showing each card's mana cost. Clicking a card sends `POST /api/matches/{id}/cards { "card_index": N }` with the JWT in the `Authorization` header. After a successful response the UI updates the displayed mana, opponent health, and hand without a full page reload. The opponent's hand is never shown — only hand size is displayed. On a `422` response the UI shows which card was rejected and states how much mana is missing.

#### SCENARIO 1: Clicking a card submits the correct card_index

**Scenario ID**: GAME-FE-004.1-S1

**GIVEN**
* the player is on the match view, it is their turn, match is in `PLAY` phase
* the player's hand contains three cards with mana costs [1, 3, 2]

**WHEN**
* the player clicks the card with mana cost 3 (index 1)

**THEN**
* the SPA sends `POST /api/matches/{id}/cards` with `{ "card_index": 1 }` and the `Authorization: Bearer <token>` header

#### SCENARIO 2: Successful play updates mana, health, and hand in the UI

**Scenario ID**: GAME-FE-004.1-S2

**GIVEN**
* the player has mana=3, the opponent has health=30
* the player clicks a card with mana_cost=3
* the API returns `200 OK` with updated state (mana=0, opponent health=27) and events

**WHEN**
* the response is received

**THEN**
* the displayed mana updates to 0
* the displayed opponent health updates to 27
* the played card is removed from the displayed hand
* no full page reload occurs

#### SCENARIO 3: Insufficient mana response shows an actionable error message

**Scenario ID**: GAME-FE-004.1-S3

**GIVEN**
* the player attempts to play a card costing 4 mana but has only 2 mana
* the API returns `422` with `{ "error": { "code": "INSUFFICIENT_MANA", "message": "Card costs 4 mana but player only has 2." } }`

**WHEN**
* the response is received

**THEN**
* the UI displays a message that names the card and states the mana shortfall (e.g. "Card costs 4 mana but you only have 2.")
* the raw status code `422` is not shown to the player
* the hand and mana display remain unchanged

---

# GAME-STORY-005: End a Turn & Advance Active Player

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box), Turn execution flow, End of turn; `docs/architecture/06-runtime-view.md` — §6.3 Human Player Turn (Two-Phase Flow); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authorisation within a match; `docs/architecture/09-architecture-decisions.md` — ADR-005
**Pareto**: Supporting

```
AS A player whose turn it is
I WANT to end my turn
SO THAT my opponent starts their turn with a refreshed mana pool and a new card
```

Rejection of `end-turn` on a finished match is specified in GAME-STORY-009. The PvC case (computer plays inside the same request) is specified in GAME-STORY-010.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Ending the turn hands the turn to the opponent

**Scenario ID**: GAME-STORY-005-S1

**GIVEN**
* a PvP match between alice and bob is `ACTIVE` in `PLAY` phase and it is alice's turn
* bob has `mana_slots=0`, `mana=0` and 3 cards in hand

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* the response status is `200 OK`
* the active player is bob and `phase` is `PLAY`
* bob has `mana_slots=1`, `mana=1` and `hand_size=4`
* the response `events` list contains `TurnEnded`

---

### SCENARIO 2: Ending the turn out of turn is forbidden

**Scenario ID**: GAME-STORY-005-S2

**GIVEN**
* a PvP match is `ACTIVE` in `PLAY` phase and it is alice's turn

**WHEN**
* bob submits `POST /matches/{id}/end-turn` with his valid JWT

**THEN**
* the response status is `403 Forbidden` with error code `NOT_YOUR_TURN`
* the match state is unchanged

---

## INFRA Stories

### GAME-INFRA-005.1: Deployment — shared with GAME-STORY-001

**Parent**: GAME-STORY-005
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

Served by the same `api` container and Nginx proxy as GAME-INFRA-001.1.

#### SCENARIO 1: End-turn endpoint is reachable through the proxy

**Scenario ID**: GAME-INFRA-005.1-S1

**GIVEN**
* both containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `POST http://localhost:80/api/matches/{id}/end-turn` is submitted

**THEN**
* a response is returned from the application (any HTTP status, confirming the proxy path is live)

---

### GAME-INFRA-005.2: Data store — shared with GAME-INFRA-001.2

**Parent**: GAME-STORY-005
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository)

The active player pointer and phase are part of the serialised `Match` state; no schema change.

---

### GAME-INFRA-005.3: Domain events — `TurnEnded` returned, not persisted

**Parent**: GAME-STORY-005
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; `docs/architecture/09-architecture-decisions.md` — ADR-004

`TurnEngine.end_turn` raises `TurnEnded` in-process; `MatchService` returns it in the response using the mechanism from GAME-INFRA-004.3.

#### SCENARIO 1: TurnEnded is in the response but not in the stored state

**Scenario ID**: GAME-INFRA-005.3-S1

**GIVEN**
* a match in `PLAY` phase where it is alice's turn

**WHEN**
* alice's `POST /matches/{id}/end-turn` is processed successfully

**THEN**
* the response `events` list contains `TurnEnded`
* the stored `state` of the match row contains no `TurnEnded` entry

---

### GAME-INFRA-005.4: Logging out-of-sequence requests

**Parent**: GAME-STORY-005
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 logs "a client sending a request out of sequence" at `WARNING`. The turn start that follows is logged by GAME-INFRA-003.4.

#### SCENARIO 1: Out-of-turn end-turn emits a WARNING

**Scenario ID**: GAME-INFRA-005.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a `POST /matches/{id}/end-turn` request is rejected with `NotYourTurnError`

**THEN**
* stdout contains a JSON log line at level `WARNING` that includes the `match_id` and no stack trace

---

### GAME-INFRA-005.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-005
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview

No new dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: End-turn tests pass inside the container

**Scenario ID**: GAME-INFRA-005.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the GAME-STORY-005 tests as passed

---

## BE Stories

### GAME-BE-005.1: `TurnEngine.end_turn` — emit TurnEnded, advance active player

**Parent**: GAME-STORY-005
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (TurnEngine component); `docs/architecture/12-glossary.md` — Phase

Implement `TurnEngine.end_turn(match) -> Match` as a pure function: append `TurnEnded`, make the opponent the active player and set `phase=AWAITING_START` (the glossary state "between turns").

#### SCENARIO 1: Active player switches and TurnEnded is raised

**Scenario ID**: GAME-BE-005.1-S1

**GIVEN**
* a `Match` in `PLAY` phase with alice as active player

**WHEN**
* `TurnEngine.end_turn(match)` is called

**THEN**
* the active player is bob
* `phase` is `AWAITING_START`
* `match.events` ends with a `TurnEnded` event

---

### GAME-BE-005.2: `MatchService.end_turn` — guards, end_turn, begin_turn for opponent, persist

**Parent**: GAME-STORY-005
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow, End of turn (steps 6–8, 10); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authorisation within a match

Implement `MatchService.end_turn(match_id, player_id) -> Match`: load (`MatchNotFoundError`), participant check (`NotParticipantError`), turn check (`NotYourTurnError`), then `TurnEngine.end_turn` followed immediately by `TurnEngine.begin_turn` for the new active player, save once and return the match. The finished-match guard is added by GAME-BE-009.2; the PvC branch by GAME-BE-010.2.

#### SCENARIO 1: Turn passes to the opponent in PLAY phase

**Scenario ID**: GAME-BE-005.2-S1

**GIVEN**
* a saved PvP match in `PLAY` phase where it is alice's turn and bob has `mana_slots=2`

**WHEN**
* `MatchService.end_turn(match_id, alice_id)` is called

**THEN**
* the saved match has bob as active player, `phase=PLAY` and bob's `mana_slots=3`

#### SCENARIO 2: Out-of-turn call raises NotYourTurnError

**Scenario ID**: GAME-BE-005.2-S2

**GIVEN**
* a saved match where it is alice's turn

**WHEN**
* `MatchService.end_turn(match_id, bob_id)` is called

**THEN**
* `NotYourTurnError` is raised
* `MatchRepository.save` is not called

---

### GAME-BE-005.3: `Match Blueprint` — `POST /matches/{id}/end-turn` endpoint

**Parent**: GAME-STORY-005
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (Match Blueprint); `docs/architecture/08-crosscutting-concepts.md` — §8.2 Error Handling

Implement `POST /matches/{id}/end-turn`, protected by `require_auth` (GAME-BE-001.1). Calls `MatchService.end_turn(id, g.player_id)` and returns `200 OK` with the match state and the `events` list. Domain exceptions map through the central handler from GAME-BE-004.4.

#### SCENARIO 1: Successful end-turn returns 200 with TurnEnded

**Scenario ID**: GAME-BE-005.3-S1

**GIVEN**
* the Flask test client holds a valid JWT for alice
* `MatchService.end_turn` returns a match whose events contain `TurnEnded`

**WHEN**
* `POST /matches/{id}/end-turn` is called

**THEN**
* the response status is `200 OK` and the `events` list contains `TurnEnded`

#### SCENARIO 2: Out-of-turn returns 403

**Scenario ID**: GAME-BE-005.3-S2

**GIVEN**
* `MatchService.end_turn` raises `NotYourTurnError`

**WHEN**
* `POST /matches/{id}/end-turn` is called

**THEN**
* the response status is `403 Forbidden` and the body matches `{ "error": { "code": "NOT_YOUR_TURN", ... } }`

---

## FE Stories

None. This is a rule story; the End Turn button is part of GAME-FE-011.2.

---

# GAME-STORY-006: Bleeding Out

**Architecture References**: `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Special Rules); `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow, Phase 1 — Start of turn; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C2
**Pareto**: Supporting

```
AS A player
I WANT a player who must draw from an empty deck to take 1 damage instead
SO THAT a match cannot stall once the decks run out
```

The case where Bleeding Out drops health to 0 or below (QS-C6) is specified in GAME-STORY-009.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Empty deck at turn start costs 1 health

**Scenario ID**: GAME-STORY-006-S1

**GIVEN**
* a PvP match in `PLAY` phase where it is alice's turn
* bob has `health=10`, an empty deck and 2 cards in hand

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* the response status is `200 OK`
* bob has `health=9` and `hand_size=2`
* the response `events` list contains `BleedingOut`

---

### SCENARIO 2: Mana is still gained and refilled when bleeding out

**Scenario ID**: GAME-STORY-006-S2

**GIVEN**
* a PvP match where it is alice's turn
* bob has `mana_slots=4` and an empty deck

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* bob has `mana_slots=5` and `mana=5`
* `phase` is `PLAY` with bob as active player

---

## INFRA Stories

### GAME-INFRA-006.1: Deployment — not applicable

**Parent**: GAME-STORY-006
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow

No new endpoint; the rule runs inside `begin_turn` during `POST /matches/{id}/end-turn` (GAME-INFRA-005.1).

---

### GAME-INFRA-006.2: Data store — shared with GAME-INFRA-001.2

**Parent**: GAME-STORY-006
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository)

An empty deck is stored as an empty list in the serialised state; no schema change.

---

### GAME-INFRA-006.3: Domain events — `BleedingOut` — shared with GAME-INFRA-005.3

**Parent**: GAME-STORY-006
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

`BleedingOut` is raised by `begin_turn` and returned in the end-turn response through the same mechanism as `TurnEnded` (GAME-INFRA-005.3). It is verified by GAME-STORY-006-S1; no extra infrastructure.

---

### GAME-INFRA-006.4: Monitoring — shared with GAME-INFRA-003.4

**Parent**: GAME-STORY-006
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 requires no dedicated log line for Bleeding Out; the turn start is already logged by GAME-INFRA-003.4.

---

### GAME-INFRA-006.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-006
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview

No new dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: Bleeding Out tests pass inside the container

**Scenario ID**: GAME-INFRA-006.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the Bleeding Out tests as passed

---

## BE Stories

### GAME-BE-006.1: `TurnEngine.begin_turn` — Bleeding Out branch

**Parent**: GAME-STORY-006
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (TurnEngine component); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C2

Extend `begin_turn` (GAME-BE-003.1): when the active player's deck is empty, reduce their `health` by 1 instead of drawing and append a `BleedingOut` event. Mana slot gain and refill happen as usual.

#### SCENARIO 1: Empty deck deals exactly 1 damage and draws nothing

**Scenario ID**: GAME-BE-006.1-S1

**GIVEN**
* the active player has `health=10`, an empty deck and 2 cards in hand

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `health=9` and 2 cards in hand
* `match.events` contains a `BleedingOut` event
* `status` is `ACTIVE` and `phase` is `PLAY`

#### SCENARIO 2: Mana slot is still gained and mana refilled

**Scenario ID**: GAME-BE-006.1-S2

**GIVEN**
* the active player has `mana_slots=4`, `mana=0` and an empty deck

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `mana_slots=5` and `mana=5`

---

## FE Stories

None. This is a rule story; the health change is displayed by GAME-FE-011.1.

---

# GAME-STORY-007: Overload

**Architecture References**: `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Special Rules); `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow, Phase 1 — Start of turn; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C3
**Pareto**: Supporting

```
AS A player
I WANT a card drawn into a full hand of 5 to be discarded
SO THAT the hand limit is enforced and hoarding cards has a cost
```

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Drawing into a full hand discards the card

**Scenario ID**: GAME-STORY-007-S1

**GIVEN**
* a PvP match in `PLAY` phase where it is alice's turn
* bob has 5 cards in hand and 8 cards in deck

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* bob has `hand_size=5` and `deck_size=7`
* the response `events` list contains `CardDiscarded`

---

### SCENARIO 2: Drawing into a hand of 4 keeps the card

**Scenario ID**: GAME-STORY-007-S2

**GIVEN**
* a PvP match where it is alice's turn
* bob has 4 cards in hand and 8 cards in deck

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* bob has `hand_size=5` and `deck_size=7`
* the response `events` list contains no `CardDiscarded`

---

## INFRA Stories

### GAME-INFRA-007.1: Deployment — not applicable

**Parent**: GAME-STORY-007
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow

No new endpoint; the rule runs inside `begin_turn` during `POST /matches/{id}/end-turn` (GAME-INFRA-005.1).

---

### GAME-INFRA-007.2: Data store — shared with GAME-INFRA-001.2

**Parent**: GAME-STORY-007
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository)

Discarded cards are not stored (no discard pile in `PlayerState`); no schema change.

---

### GAME-INFRA-007.3: Domain events — `CardDiscarded` — shared with GAME-INFRA-005.3

**Parent**: GAME-STORY-007
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

`CardDiscarded` is raised by `begin_turn` and returned in the end-turn response through the mechanism of GAME-INFRA-005.3. Verified by GAME-STORY-007-S1; no extra infrastructure.

---

### GAME-INFRA-007.4: Monitoring — shared with GAME-INFRA-003.4

**Parent**: GAME-STORY-007
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 requires no dedicated log line for Overload; the turn start is logged by GAME-INFRA-003.4.

---

### GAME-INFRA-007.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-007
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview

No new dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: Overload tests pass inside the container

**Scenario ID**: GAME-INFRA-007.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the Overload tests as passed

---

## BE Stories

### GAME-BE-007.1: `TurnEngine.begin_turn` — Overload branch

**Parent**: GAME-STORY-007
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (TurnEngine component); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C3

Extend `begin_turn`: when the deck is not empty and the hand already holds 5 cards, remove the top card from the deck, do not add it to the hand, and append a `CardDiscarded` event. The empty-deck check runs first (05 §5.3 Phase 1 order), so an empty deck with a full hand triggers Bleeding Out only.

#### SCENARIO 1: Full hand discards the drawn card

**Scenario ID**: GAME-BE-007.1-S1

**GIVEN**
* the active player has 5 cards in hand and 8 cards in deck

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the hand holds the same 5 cards as before
* the deck holds 7 cards
* `match.events` contains a `CardDiscarded` event

#### SCENARIO 2: Empty deck with a full hand triggers Bleeding Out only

**Scenario ID**: GAME-BE-007.1-S2

**GIVEN**
* the active player has 5 cards in hand, an empty deck and `health=10`

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `health=9` and 5 cards in hand
* `match.events` contains `BleedingOut` and no `CardDiscarded`

---

## FE Stories

None. This is a rule story; the hand is displayed by GAME-FE-011.1.

---

# GAME-STORY-008: Dud

**Architecture References**: `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Special Rules); `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow, Phase 2 — Card play; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C4
**Pareto**: Supporting

```
AS A player
I WANT a 0-mana card to deal no damage when played
SO THAT free cards cannot be used to damage the opponent
```

Card play itself (endpoint, mana deduction, damage, turn and phase guards) is specified in GAME-STORY-004; this story adds only the 0-cost case.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Playing a 0-mana card deals no damage

**Scenario ID**: GAME-STORY-008-S1

**GIVEN**
* it is alice's turn, the match is in `PLAY` phase
* alice has `mana=3` and a card with `mana_cost=0` at index 0; the opponent has `health=30`

**WHEN**
* alice submits `POST /matches/{id}/cards { "card_index": 0 }`

**THEN**
* the response status is `200 OK`
* alice has `mana=3` and the card is removed from her hand
* the opponent has `health=30`
* the response `events` list contains `CardPlayed` and no `PlayerDamaged`

---

### SCENARIO 2: A 0-mana card can be played with 0 mana

**Scenario ID**: GAME-STORY-008-S2

**GIVEN**
* it is alice's turn, the match is in `PLAY` phase
* alice has `mana=0` and a card with `mana_cost=0` at index 0

**WHEN**
* alice submits `POST /matches/{id}/cards { "card_index": 0 }`

**THEN**
* the response status is `200 OK` and alice has `mana=0`

---

## INFRA Stories

### GAME-INFRA-008.1: Deployment — shared with GAME-INFRA-004.1

**Parent**: GAME-STORY-008
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

Uses the `POST /matches/{id}/cards` endpoint already verified by GAME-INFRA-004.1-S1.

---

### GAME-INFRA-008.2: Data store — shared with GAME-INFRA-004.2

**Parent**: GAME-STORY-008
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository)

No schema change.

---

### GAME-INFRA-008.3: Domain events — shared with GAME-INFRA-004.3

**Parent**: GAME-STORY-008
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

`CardPlayed` is returned through the GAME-INFRA-004.3 mechanism; the absence of `PlayerDamaged` is verified by GAME-STORY-008-S1.

---

### GAME-INFRA-008.4: Monitoring — shared with GAME-INFRA-004.4

**Parent**: GAME-STORY-008
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

A Dud is logged like any other card play (GAME-INFRA-004.4-S1).

---

### GAME-INFRA-008.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-008
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview

No new dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: Dud tests pass inside the container

**Scenario ID**: GAME-INFRA-008.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the Dud tests as passed

---

## BE Stories

### GAME-BE-008.1: `TurnEngine.play_card` — Dud branch

**Parent**: GAME-STORY-008
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (TurnEngine component); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C4; `docs/architecture/12-glossary.md` — Dud

`play_card` (GAME-BE-004.1) must treat a 0-cost card as affordable at any mana, deduct 0, leave the opponent's health unchanged and append `CardPlayed` without `PlayerDamaged`.

#### SCENARIO 1: 0-cost card with 0 mana — no damage, no PlayerDamaged

**Scenario ID**: GAME-BE-008.1-S1

**GIVEN**
* a `Match` in `PLAY` phase with active player `mana=0` and opponent `health=30`
* a `Card` with `mana_cost=0`

**WHEN**
* `TurnEngine.play_card(match, card)` is called

**THEN**
* the active player has `mana=0` and the opponent has `health=30`
* `match.events` contains `CardPlayed` and no `PlayerDamaged`
* no exception is raised

---

## FE Stories

None. This is a rule story; card play UI is GAME-FE-004.1.

---

# GAME-STORY-009: Win Condition

**Architecture References**: `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Core Game Rules — Win condition); `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow, Phase 1 — Start of turn (win check after Bleeding Out); `docs/architecture/06-runtime-view.md` — §6.3 Human Player Turn (Two-Phase Flow); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C5, QS-C6
**Pareto**: Supporting

```
AS A player
I WANT the match to end as soon as a player's health reaches 0 or below
SO THAT there is a clear winner and no further moves are possible
```

The win check after a played card (`play_card`, QS-C5) and the rejection of card play on a finished match are already specified in GAME-BE-004.1-S4/S5, GAME-BE-004.3-S4 and GAME-BE-004.4-S5. This story adds the win check after Bleeding Out (QS-C6) and the rejection of `end-turn` on a finished match.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Bleeding Out to 0 health finishes the match at turn start

**Scenario ID**: GAME-STORY-009-S1

**GIVEN**
* a PvP match in `PLAY` phase where it is alice's turn
* bob has `health=1` and an empty deck

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* the response status is `200 OK`
* bob has `health=0` and the match `status` is `FINISHED`
* the response `events` list contains `BleedingOut` followed by `GameWon`

---

### SCENARIO 2: Ending a turn on a finished match is rejected

**Scenario ID**: GAME-STORY-009-S2

**GIVEN**
* a match with `status=FINISHED`

**WHEN**
* a participant submits `POST /matches/{id}/end-turn`

**THEN**
* the response status is `409 Conflict` with error code `MATCH_FINISHED`
* the stored match state is unchanged

---

## INFRA Stories

### GAME-INFRA-009.1: Deployment — not applicable

**Parent**: GAME-STORY-009
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow

No new endpoint; the check runs inside existing `begin_turn` and `play_card` calls.

---

### GAME-INFRA-009.2: Data store — FINISHED status is persisted

**Parent**: GAME-STORY-009
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (Match, MatchRepository)

`status` is part of the serialised state (no schema change); a finished match must survive a reload so later requests are rejected.

#### SCENARIO 1: A finished match reloads as FINISHED

**Scenario ID**: GAME-INFRA-009.2-S1

**GIVEN**
* an end-turn request finished the match through Bleeding Out

**WHEN**
* the match is loaded again with `MatchRepository.load(match_id)`

**THEN**
* the loaded match has `status=FINISHED`

---

### GAME-INFRA-009.3: Domain events — `GameWon` — shared with GAME-INFRA-004.3

**Parent**: GAME-STORY-009
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

`GameWon` is accumulated and returned like every other event (GAME-INFRA-004.3); verified by GAME-STORY-009-S1.

---

### GAME-INFRA-009.4: Structured logging for game won

**Parent**: GAME-STORY-009
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 lists "game won" as an `INFO` lifecycle event.

#### SCENARIO 1: Game won emits an INFO log

**Scenario ID**: GAME-INFRA-009.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a request that raises `GameWon` is processed

**THEN**
* stdout contains a JSON log line at level `INFO` with the event name `game_won` and the `match_id`

---

### GAME-INFRA-009.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-009
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview

No new dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: Win condition tests pass inside the container

**Scenario ID**: GAME-INFRA-009.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the win condition tests as passed

---

## BE Stories

### GAME-BE-009.1: `TurnEngine.begin_turn` — win check after Bleeding Out

**Parent**: GAME-STORY-009
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow, Phase 1 — Start of turn (steps 1–2); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C6

Extend `begin_turn`: if Bleeding Out reduces the active player's health to ≤ 0, set `status=FINISHED`, append `GameWon`, and do not set `phase` to `PLAY` (05 §5.3 step 2: phase becomes `PLAY` only if the match is not finished).

#### SCENARIO 1: Health 1 with empty deck finishes the match

**Scenario ID**: GAME-BE-009.1-S1

**GIVEN**
* the active player has `health=1`, an empty deck and `phase=AWAITING_START`

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `health=0`
* `status` is `FINISHED` and `phase` is `AWAITING_START`
* `match.events` contains `BleedingOut` followed by `GameWon`

#### SCENARIO 2: Health 2 with empty deck does not finish the match

**Scenario ID**: GAME-BE-009.1-S2

**GIVEN**
* the active player has `health=2` and an empty deck

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `health=1`
* `status` is `ACTIVE` and `match.events` contains no `GameWon`

---

### GAME-BE-009.2: `MatchService.end_turn` — reject a finished match

**Parent**: GAME-STORY-009
**Architecture References**: `docs/architecture/06-runtime-view.md` — §6.3 Human Player Turn (Two-Phase Flow), error paths; `docs/architecture/08-crosscutting-concepts.md` — §8.2 Error Handling

Extend `MatchService.end_turn` (GAME-BE-005.2): after the participant check, raise `MatchFinishedError` (→ `409 MATCH_FINISHED` via the central handler) if `status` is `FINISHED`.

#### SCENARIO 1: end_turn on a finished match raises MatchFinishedError

**Scenario ID**: GAME-BE-009.2-S1

**GIVEN**
* a saved match with `status=FINISHED`

**WHEN**
* `MatchService.end_turn(match_id, alice_id)` is called

**THEN**
* `MatchFinishedError` is raised
* `MatchRepository.save` is not called

---

## FE Stories

None. This is a rule story; the finished status is displayed by GAME-FE-011.1.

---

# GAME-STORY-010: Computer Opponent Turn (PvC)

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (ComputerAI component; Turn execution flow, step 9); `docs/architecture/06-runtime-view.md` — §6.4 Computer Opponent Turn (PvC); `docs/architecture/09-architecture-decisions.md` — ADR-006
**Pareto**: Supporting

```
AS A player in a Player vs Computer match
I WANT the computer to play its whole turn as soon as I end mine
SO THAT I can play a full match alone
```

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Computer plays greedily and the turn returns to the human

**Scenario ID**: GAME-STORY-010-S1

**GIVEN**
* a PvC match in `PLAY` phase where it is alice's turn and alice has `health=30`
* the computer has `mana_slots=4`, hand mana costs `[4, 3, 1]` and the top card of its deck costs `2`

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* the response status is `200 OK`
* alice has `health=25` (the computer played the 4-cost card, then the 1-cost card)
* the computer's hand mana costs are `[3, 2]`
* alice is the active player in `PLAY` phase with her `mana_slots` increased by 1

---

### SCENARIO 2: Computer bleeds out to 0 and plays no cards

**Scenario ID**: GAME-STORY-010-S2

**GIVEN**
* a PvC match where it is alice's turn
* the computer has `health=1`, an empty deck and cards in hand

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* the match `status` is `FINISHED`
* the response `events` list contains `GameWon` and no `CardPlayed`

---

### SCENARIO 3: Computer wins mid-turn and the loop stops

**Scenario ID**: GAME-STORY-010-S3

**GIVEN**
* a PvC match where it is alice's turn and alice has `health=3` and 4 cards in hand
* after its start of turn the computer can afford a card with `mana_cost=3`

**WHEN**
* alice submits `POST /matches/{id}/end-turn`

**THEN**
* the match `status` is `FINISHED` and alice has `health` ≤ 0
* alice still has 4 cards in hand (her start of turn did not run)

---

## INFRA Stories

### GAME-INFRA-010.1: Deployment — not applicable

**Parent**: GAME-STORY-010
**Architecture References**: `docs/architecture/06-runtime-view.md` — §6.4 Computer Opponent Turn (PvC)

The computer turn runs synchronously inside the human's `POST /matches/{id}/end-turn` request (GAME-INFRA-005.1); no new endpoint, worker or container.

---

### GAME-INFRA-010.2: Data store — shared with GAME-INFRA-001.2

**Parent**: GAME-STORY-010
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository)

`ComputerAI` is stateless (ADR-006); the mode and computer participant are already in the serialised state from GAME-STORY-001. No schema change.

---

### GAME-INFRA-010.3: Domain events — shared with GAME-INFRA-005.3

**Parent**: GAME-STORY-010
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

The computer's `CardPlayed`, `PlayerDamaged`, `TurnEnded` and any `GameWon` accumulate on the same aggregate during the request and are returned in the one response; no extra infrastructure.

---

### GAME-INFRA-010.4: Monitoring — shared with GAME-INFRA-003.4

**Parent**: GAME-STORY-010
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

The computer's turn start is logged by GAME-INFRA-003.4 and a win by GAME-INFRA-009.4; §8.3 requires no further log line.

---

### GAME-INFRA-010.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-010
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T1

No new dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: ComputerAI tests pass inside the container

**Scenario ID**: GAME-INFRA-010.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the `ComputerAI` tests as passed

---

## BE Stories

### GAME-BE-010.1: `ComputerAI.next_card` — highest-cost affordable card

**Parent**: GAME-STORY-010
**Architecture References**: `docs/architecture/09-architecture-decisions.md` — ADR-006; `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (ComputerAI component)

Implement `ComputerAI.next_card(player_state) -> Card | None` as a pure, deterministic function: return the single highest-cost card in hand whose `mana_cost` ≤ current `mana`, or `None` if no card is affordable.

#### SCENARIO 1: Returns the highest-cost affordable card

**Scenario ID**: GAME-BE-010.1-S1

**GIVEN**
* a `PlayerState` with `mana=5` and hand mana costs `[4, 3, 1, 2, 6]`

**WHEN**
* `ComputerAI.next_card(player_state)` is called

**THEN**
* the returned card has `mana_cost=4`

#### SCENARIO 2: Returns None when nothing is affordable

**Scenario ID**: GAME-BE-010.1-S2

**GIVEN**
* a `PlayerState` with `mana=1` and hand mana costs `[2, 3]`

**WHEN**
* `ComputerAI.next_card(player_state)` is called

**THEN**
* `None` is returned

---

### GAME-BE-010.2: `MatchService.end_turn` — PvC computer loop

**Parent**: GAME-STORY-010
**Architecture References**: `docs/architecture/06-runtime-view.md` — §6.4 Computer Opponent Turn (PvC); `docs/architecture/05-building-block-view.md` — §5.3 Turn execution flow, step 9

Extend `MatchService.end_turn` (GAME-BE-005.2) for PvC: after `begin_turn` for the computer, if the match is still `ACTIVE`, loop `ComputerAI.next_card` → `TurnEngine.play_card` until `next_card` returns `None` or the match is `FINISHED`; then, if still `ACTIVE`, call `TurnEngine.end_turn` and `TurnEngine.begin_turn` for the human. Save once and return.

#### SCENARIO 1: Full computer turn ends with the human active in PLAY phase

**Scenario ID**: GAME-BE-010.2-S1

**GIVEN**
* a saved PvC match where it is alice's turn; after its start of turn the computer has `mana=5` and hand mana costs `[4, 3, 1, 2]`

**WHEN**
* `MatchService.end_turn(match_id, alice_id)` is called

**THEN**
* the computer played the cards with `mana_cost` 4 and 1, in that order
* the saved match has alice as active player with `phase=PLAY`

#### SCENARIO 2: Loop stops when the computer wins

**Scenario ID**: GAME-BE-010.2-S2

**GIVEN**
* a saved PvC match where it is alice's turn and alice has `health=3`; after its start of turn the computer has `mana=5` and hand mana costs `[3, 2]`

**WHEN**
* `MatchService.end_turn(match_id, alice_id)` is called

**THEN**
* the saved match has `status=FINISHED`
* the computer played only the 3-cost card
* `TurnEngine.begin_turn` was not called for alice

---

## FE Stories

None. The computer turn runs server-side inside `POST /matches/{id}/end-turn` (ADR-006, 06 §6.4); its result is displayed by GAME-FE-011.2.

---

# GAME-STORY-011: View Match State

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Match Blueprint `GET /matches/{id}`); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authorisation within a match (Participant check, Hand visibility); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U2; `docs/architecture/12-glossary.md` — Polling
**Pareto**: Supporting

```
AS A participant of a match
I WANT to see my hand, mana, mana slots, health, and my opponent's health and hand size
SO THAT I can decide which cards to play and know when it is my turn
```

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Participant sees own hand but only the opponent's hand size

**Scenario ID**: GAME-STORY-011-S1

**GIVEN**
* an `ACTIVE` match between alice and bob where bob holds 3 cards

**WHEN**
* alice submits `GET /matches/{id}` with her valid JWT

**THEN**
* the response status is `200 OK`
* the body contains alice's hand card mana costs, `mana`, `mana_slots` and `health`
* the body contains bob's `health` and `hand_size=3` and no bob hand card values

---

### SCENARIO 2: Non-participant is forbidden

**Scenario ID**: GAME-STORY-011-S2

**GIVEN**
* a match between alice and bob

**WHEN**
* charlie submits `GET /matches/{id}` with his valid JWT

**THEN**
* the response status is `403 Forbidden`

---

### SCENARIO 3: Waiting player sees whose turn it is

**Scenario ID**: GAME-STORY-011-S3

**GIVEN**
* a PvP match in `PLAY` phase where it is alice's turn

**WHEN**
* bob submits `GET /matches/{id}`

**THEN**
* the response status is `200 OK` and the active player is alice

---

## INFRA Stories

### GAME-INFRA-011.1: Deployment — shared with GAME-STORY-001

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

Served by the same `api` container; the match view page is served by the `spa` container (Nginx) deployed in IDENTITY-INFRA-001.1.

#### SCENARIO 1: Match state endpoint is reachable through the proxy

**Scenario ID**: GAME-INFRA-011.1-S1

**GIVEN**
* both containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `GET http://localhost:80/api/matches/{id}` is requested

**THEN**
* a response is returned from the application (any HTTP status, confirming the proxy path is live)

---

### GAME-INFRA-011.2: Data store — shared with GAME-INFRA-001.2

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (MatchRepository)

Read-only use of `MatchRepository.load`; no schema change.

---

### GAME-INFRA-011.3: Domain events — not applicable

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

`GET /matches/{id}` runs no `TurnEngine` function, so no events are raised.

---

### GAME-INFRA-011.4: Monitoring — shared with GAME-INFRA-004.4

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

Incoming requests are logged at `INFO` with the logging set up for card play (GAME-INFRA-004.4); hand contents are not logged.

---

### GAME-INFRA-011.5: Docker build and test-suite execution — shared with GAME-INFRA-004.5

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview

No new backend dependency; the GAME-INFRA-004.5 image is reused.

#### SCENARIO 1: Match view backend tests pass inside the container

**Scenario ID**: GAME-INFRA-011.5-S1

**GIVEN**
* the `kata-tests` image has been built

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the GAME-STORY-011 backend tests as passed

---

## BE Stories

### GAME-BE-011.1: `MatchService.get_match` — participant check

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authorisation within a match (Participant check)

Implement `MatchService.get_match(match_id, player_id) -> Match`: load (`MatchNotFoundError`) and raise `NotParticipantError` if `player_id` is not one of the two participants. No turn check (read endpoint).

#### SCENARIO 1: Non-participant raises NotParticipantError

**Scenario ID**: GAME-BE-011.1-S1

**GIVEN**
* a saved match between alice and bob

**WHEN**
* `MatchService.get_match(match_id, charlie_id)` is called

**THEN**
* `NotParticipantError` is raised

---

### GAME-BE-011.2: `Match Blueprint` — `GET /matches/{id}` with hand visibility

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (Match Blueprint); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authorisation within a match (Hand visibility)

Implement `GET /matches/{id}`, protected by `require_auth`. Calls `MatchService.get_match(id, g.player_id)` and serialises the match for the requesting player: own `hand`, `mana`, `mana_slots`, `health`; opponent `health` and `hand_size` only; plus `status`, `phase` and the active player. The same player view is used for the responses of the other match endpoints.

#### SCENARIO 1: Response omits the opponent's hand

**Scenario ID**: GAME-BE-011.2-S1

**GIVEN**
* the Flask test client holds a valid JWT for alice
* `MatchService.get_match` returns a match where bob holds cards with mana costs `[5, 7]`

**WHEN**
* `GET /matches/{id}` is called

**THEN**
* the response status is `200 OK`
* the opponent section contains `hand_size=2` and no `hand` field

---

## FE Stories

### GAME-FE-011.1: Match view — display state and poll while waiting

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U2; `docs/architecture/12-glossary.md` — Polling; `docs/architecture/11-risks-and-technical-debts.md` — TD-01

The match view at `/matches/{id}` loads `GET /api/matches/{id}` on mount and shows the player's hand (mana cost of each card), mana, mana slots and health, plus the opponent's health and hand size. Playing a card from the hand is GAME-FE-004.1, mounted in this view. While it is not the player's turn, the view polls `GET /api/matches/{id}` and re-renders when the active player changes.

#### SCENARIO 1: State is visible on initial render

**Scenario ID**: GAME-FE-011.1-S1

**GIVEN**
* the API returns a match where the player has hand mana costs `[1, 3]`, `mana=2`, `mana_slots=2` and the opponent has `health=27` and `hand_size=4`

**WHEN**
* the player opens `/matches/{id}`

**THEN**
* the view shows cards costing 1 and 3, mana 2, mana slots 2, opponent health 27 and opponent hand size 4 without any click

#### SCENARIO 2: Polling picks up the start of the player's turn

**Scenario ID**: GAME-FE-011.1-S2

**GIVEN**
* the view shows that it is the opponent's turn
* the next `GET /api/matches/{id}` response names the player as active player

**WHEN**
* the poll interval elapses

**THEN**
* the view shows that it is the player's turn

---

### GAME-FE-011.2: End Turn button

**Parent**: GAME-STORY-011
**Architecture References**: `docs/architecture/06-runtime-view.md` — §6.3 Human Player Turn (Two-Phase Flow); §6.4 Computer Opponent Turn (PvC)

On the player's turn the view shows an End Turn button. Clicking it sends `POST /api/matches/{id}/end-turn` with the `Bearer` token and re-renders from the returned state; in PvC that state already contains the computer's turn and the player's next hand and mana (06 §6.4).

#### SCENARIO 1: Clicking End Turn sends the request

**Scenario ID**: GAME-FE-011.2-S1

**GIVEN**
* it is the player's turn on `/matches/m-1`

**WHEN**
* the player clicks End Turn

**THEN**
* the SPA sends `POST /api/matches/m-1/end-turn` with header `Authorization: Bearer <token>`

#### SCENARIO 2: The view renders the returned state

**Scenario ID**: GAME-FE-011.2-S2

**GIVEN**
* in a PvC match the end-turn response shows the player with `health=25`, `mana=3` and 5 cards in hand

**WHEN**
* the response is received

**THEN**
* the view shows health 25, mana 3 and 5 cards without a page reload
