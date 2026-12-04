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

Not applicable in the kata scope. The scope decision limits FE work to GAME-STORY-001 and GAME-STORY-011; the join action is exercised through the API with a match ID shared out of band (there is no match listing, `docs/architecture/11-risks-and-technical-debts.md` — TD-05). UI join added later by GAME-STORY-012.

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

> **Change (GAME-STORY-019, GAME-BE-019.4):** the starting player is chosen at random. The test injects the first seat (alice), so the expectations stay.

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

> **Change (GAME-STORY-019, GAME-BE-019.1):** the active player has `mana=3` (3 mana per turn instead of a full refill).

#### SCENARIO 2: Mana slots never exceed 10

**Scenario ID**: GAME-BE-003.1-S2

**GIVEN**
* the active player has `mana_slots=10` and `mana=2`

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `mana_slots=10` and `mana=10`

> **Change (GAME-STORY-019, GAME-BE-019.1):** the active player has `mana=5` (2 unspent mana plus 3).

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

> **Change (GAME-STORY-019, GAME-FE-019.1):** a click selects the card; the request is sent after a click on `Attack for 3` and also has `"target": "opponent"`. The same second click is needed in every scenario where a card is clicked to play it.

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

> **Change (GAME-STORY-019, GAME-BE-019.1):** bob has `mana=3`.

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

> **Change (GAME-STORY-019, GAME-BE-019.1):** the active player has `mana=3`.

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

> **Change (GAME-STORY-019, GAME-BE-019.5):** the computer uses the most mana instead of playing the most expensive card first. It has 2 mana before its turn, so the expectations stay.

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

> **Change (GAME-STORY-019, GAME-BE-019.5):** `next_card` also gets the opponent's health and returns the card with its target. It chooses the cards that use the most mana; both scenarios still return the same card or `None`.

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

> **Change (GAME-STORY-019, GAME-BE-019.1):** the computer has 2 mana before its turn, so it still starts with `mana=5`.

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

---

# GAME-STORY-012: Join a PvP Match from the UI

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchesPage — join planned, API client); §5.3 Level 2 — Game Bounded Context (White-Box) (Join flow, MatchService); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), step 4; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (API client and error mapping, Accessibility and testability); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U6, QS-S6; §8.2 Error Handling (HTTP status code mapping); `docs/architecture/12-glossary.md` — Join (a match); `docs/architecture/11-risks-and-technical-debts.md` — TD-07
**Pareto**: Supporting

```
AS A logged-in player
I WANT to join an open Player vs Player match by entering its match ID on the Matches page, and be told when I try to join my own match
SO THAT I can play against a friend without using the API directly and never end up seated against myself
```

> **Scope note:** GAME-STORY-002 delivered the join endpoint without UI; the match ID is still shared out of band (from the creator's URL `/matches/{id}`, ADR-007), because there is no match listing (TD-05). This story depends on IDENTITY-STORY-004 (API client and message table). Because the UI makes it easy to enter your own match ID, the story also adds the self-join rule of §5.3 Join flow to the backend (GAME-BE-012.1, QS-S6): today `seat_second_player` only checks that the second seat is empty, so a creator can be seated twice.
>
> **Test note:** GAME-STORY-012-S1 to S3 are verified as App-level integration tests (Vitest + React Testing Library, `<App>` in a `MemoryRouter`, `fetch` stubbed with the responses of GAME-BE-002.2 and GAME-BE-012.1). GAME-STORY-012-S4 is an API-level pytest E2E test in `tests/e2e/` (real Flask app, real services, temporary SQLite database, no mocks), like `tests/e2e/test_join_match_e2e.py` of GAME-STORY-002.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: The second player joins an open PvP match and lands in the match view

**Scenario ID**: GAME-STORY-012-S1

**GIVEN**
* bob is signed in and on `/matches`
* alice created the PvP match `m-1`, which has no second participant
* `POST /api/matches/m-1/join` returns `200 OK` with the match state for bob, where alice is the active player
* `GET /api/matches/m-1` returns the same state

**WHEN**
* bob enters `m-1` into the field `Match ID` and clicks `Join`

**THEN**
* the browser is on `/matches/m-1`
* the match view shows `Opponent's turn`

---

### SCENARIO 2: An unknown match ID shows a readable message

**Scenario ID**: GAME-STORY-012-S2

**GIVEN**
* bob is signed in and on `/matches`
* `POST /api/matches/unknown-id/join` returns `404` with code `MATCH_NOT_FOUND`

**WHEN**
* bob enters `unknown-id` and clicks `Join`

**THEN**
* the alert `Match not found. Check the match ID.` is shown
* bob stays on `/matches`

---

### SCENARIO 3: A full match shows a readable message

**Scenario ID**: GAME-STORY-012-S3

**GIVEN**
* charlie is signed in and on `/matches`
* `POST /api/matches/m-1/join` returns `409` with code `MATCH_FULL` (alice and bob already play, or `m-1` is a PvC match)

**WHEN**
* charlie enters `m-1` and clicks `Join`

**THEN**
* the alert `This match already has two players.` is shown
* charlie stays on `/matches`

---

### SCENARIO 4: The creator cannot join their own match (API)

**Scenario ID**: GAME-STORY-012-S4

**GIVEN**
* alice is registered and logged in and holds a valid JWT
* alice created the PvP match `m-1`, which has no second participant

**WHEN**
* alice submits `POST /matches/m-1/join` with her own JWT

**THEN**
* the response status is `409 Conflict` and the body matches `{ "error": { "code": "CANNOT_JOIN_OWN_MATCH", ... } }`
* the stored match `m-1` still has alice as the only participant and an empty second seat (`player_id` = `null`)
* a later `POST /matches/m-1/join` by bob still returns `200 OK`

---

## INFRA Stories

### GAME-INFRA-012.1: Deployment — shared with IDENTITY-INFRA-001.1

**Parent**: GAME-STORY-012
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

No new container; the join form ships in the existing `spa` bundle and calls the existing `/api/matches/{id}/join` route through the nginx proxy (reachability verified by GAME-INFRA-002.1-S1).

---

### GAME-INFRA-012.2: Data store — shared with GAME-INFRA-002.2

**Parent**: GAME-STORY-012
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (MatchRepository)

The join request updates the existing `matches` row exactly as in GAME-STORY-002; no schema change.

---

### GAME-INFRA-012.3: Domain events — not applicable

**Parent**: GAME-STORY-012
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

§8.5 defines no event for joining; the join form ignores the `events` of the response.

---

### GAME-INFRA-012.4: Monitoring — shared with GAME-INFRA-002.4

**Parent**: GAME-STORY-012
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

A successful join is logged by the API as `match_joined` (GAME-INFRA-002.4-S1); the SPA adds no logging.

---

### GAME-INFRA-012.5: Docker build and frontend test execution — shared with IDENTITY-INFRA-004.5

**Parent**: GAME-STORY-012
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

No new npm or Python dependency; the `spa` image build of IDENTITY-INFRA-004.5 runs the new frontend tests and the `kata-tests` image of GAME-INFRA-004.5 runs the new backend tests.

#### SCENARIO 1: Join tests pass in the spa image build

**Scenario ID**: GAME-INFRA-012.5-S1

**GIVEN**
* the GAME-STORY-012 Vitest tests exist under `frontend/src/`

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* the `npm test` step lists the GAME-STORY-012 tests as passed and the image is created with exit code 0

#### SCENARIO 2: Self-join backend tests pass inside the kata-tests container

**Scenario ID**: GAME-INFRA-012.5-S2

**GIVEN**
* the `kata-tests` image (GAME-INFRA-004.5) has been built with the GAME-BE-012.1 tests and `tests/e2e/` test for GAME-STORY-012-S4

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the GAME-BE-012.1 and GAME-STORY-012-S4 tests as passed

---

## BE Stories

### GAME-BE-012.1: Reject joining a match you already sit in (`CANNOT_JOIN_OWN_MATCH`)

**Parent**: GAME-STORY-012
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Join flow, MatchService, Match Blueprint); `docs/architecture/08-crosscutting-concepts.md` — §8.2 Error Handling (HTTP status code mapping); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-S6

Add a domain exception `CannotJoinOwnMatchError`. `seat_second_player(match, player_id)` (called by `MatchService.join_match`) raises it when `player_id` is already one of the match's participants, before the seat check. The check order of the join flow is: unknown match → `MatchNotFoundError` (`404 MATCH_NOT_FOUND`); player already in the match → `CannotJoinOwnMatchError` (`409 CANNOT_JOIN_OWN_MATCH`); second seat taken → `MatchFullError` (`409 MATCH_FULL`). On a rejection the match is neither changed nor saved and no start-of-turn runs. The `Match Blueprint` maps the new exception to `409` with the §8.2 envelope. The existing join scenarios (GAME-BE-002.1, GAME-BE-002.2, GAME-STORY-002) keep passing.

#### SCENARIO 1: The creator joining their own open match is rejected

**Scenario ID**: GAME-BE-012.1-S1

**GIVEN**
* a PvP match created by alice whose second seat is empty

**WHEN**
* `seat_second_player(match, alice_id)` is called

**THEN**
* `CannotJoinOwnMatchError` is raised and the match is unchanged

#### SCENARIO 2: `MatchService.join_match` does not save a rejected join

**Scenario ID**: GAME-BE-012.1-S2

**GIVEN**
* a saved PvP match created by alice whose second seat is empty

**WHEN**
* `MatchService.join_match(match_id, alice_id)` is called

**THEN**
* `CannotJoinOwnMatchError` is raised
* `MatchRepository.save` is not called; the stored match has `phase=AWAITING_START` and an empty second seat

#### SCENARIO 3: The self-join check runs before the seat check

**Scenario ID**: GAME-BE-012.1-S3

**GIVEN**
* a saved match with alice and bob as participants (second seat taken)

**WHEN**
* `MatchService.join_match(match_id, bob_id)` is called

**THEN**
* `CannotJoinOwnMatchError` is raised, not `MatchFullError`
* for a third player charlie the same call still raises `MatchFullError`

#### SCENARIO 4: An unknown match still raises `MatchNotFoundError` first

**Scenario ID**: GAME-BE-012.1-S4

**GIVEN**
* no match exists with id `unknown-id`

**WHEN**
* `MatchService.join_match("unknown-id", alice_id)` is called

**THEN**
* `MatchNotFoundError` is raised

#### SCENARIO 5: The endpoint returns `409 CANNOT_JOIN_OWN_MATCH`

**Scenario ID**: GAME-BE-012.1-S5

**GIVEN**
* the Flask test client holds a valid JWT for alice
* `MatchService.join_match` raises `CannotJoinOwnMatchError`

**WHEN**
* `POST /matches/m-1/join` is called

**THEN**
* the response status is `409 Conflict`
* the body matches `{ "error": { "code": "CANNOT_JOIN_OWN_MATCH", "message": ... } }`

---

## FE Stories

### GAME-FE-012.1: Join form on the Matches page

**Parent**: GAME-STORY-012
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchesPage); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), step 4; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Accessibility and testability)

Below the existing create form, `MatchesPage` shows a second form with the heading `Join a match`, a text field labelled `Match ID` and a `<button>` `Join`. Surrounding whitespace is trimmed. An empty ID shows `Match ID is required` and sends nothing. Otherwise the page sends `POST /matches/{id}/join` through the API client (IDENTITY-FE-004.5) and, on `200`, navigates to `/matches/{id}`. The create form keeps working unchanged (GAME-FE-001.1).

#### SCENARIO 1: Join sends the request for the entered ID

**Scenario ID**: GAME-FE-012.1-S1

**GIVEN**
* the signed-in player is on `/matches`

**WHEN**
* the player types ` m-1 ` (with surrounding spaces) into `Match ID` and clicks `Join`

**THEN**
* the SPA sends `POST /api/matches/m-1/join` with header `Authorization: Bearer <token>`

#### SCENARIO 2: A successful join opens the match view

**Scenario ID**: GAME-FE-012.1-S2

**GIVEN**
* `POST /api/matches/m-1/join` returns `200 OK` with the match state

**WHEN**
* the response is received

**THEN**
* the browser navigates to `/matches/m-1`

#### SCENARIO 3: An empty match ID is rejected on the client

**Scenario ID**: GAME-FE-012.1-S3

**GIVEN**
* the signed-in player is on `/matches` and the field `Match ID` is empty

**WHEN**
* the player clicks `Join`

**THEN**
* the message `Match ID is required` is shown
* `fetch` was not called

---

### GAME-FE-012.2: Join error messages

**Parent**: GAME-STORY-012
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (API client and error mapping); §8.2 Error Handling (HTTP status code mapping); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U6, QS-S6

Errors of the join request are shown in the shared error element (`role="alert"`) with the message from the API client; the player stays on `/matches` and the entered ID stays in the field so it can be corrected. A `401` is handled by the API client (IDENTITY-FE-004.5-S3).

#### SCENARIO 1: `404` shows "Match not found"

**Scenario ID**: GAME-FE-012.2-S1

**GIVEN**
* `POST /api/matches/unknown-id/join` returns `404` with `{ "error": { "code": "MATCH_NOT_FOUND", ... } }`

**WHEN**
* the player submits the join form with `unknown-id`

**THEN**
* the alert shows `Match not found. Check the match ID.`
* the route is still `/matches` and the field `Match ID` still contains `unknown-id`

#### SCENARIO 2: `409 MATCH_FULL` shows "already has two players"

**Scenario ID**: GAME-FE-012.2-S2

**GIVEN**
* `POST /api/matches/m-1/join` returns `409` with `{ "error": { "code": "MATCH_FULL", ... } }`

**WHEN**
* the player submits the join form with `m-1`

**THEN**
* the alert shows `This match already has two players.`
* the text `409` is not shown

#### SCENARIO 3: An unexpected error shows the generic message

**Scenario ID**: GAME-FE-012.2-S3

**GIVEN**
* `POST /api/matches/m-1/join` returns `500` (or the network request fails)

**WHEN**
* the player submits the join form with `m-1`

**THEN**
* the alert shows `Something went wrong. Please try again.`

#### SCENARIO 4: `409 CANNOT_JOIN_OWN_MATCH` tells the player to share the ID

**Scenario ID**: GAME-FE-012.2-S4

**GIVEN**
* `POST /api/matches/m-1/join` returns `409` with `{ "error": { "code": "CANNOT_JOIN_OWN_MATCH", ... } }`

**WHEN**
* the player submits the join form with `m-1`

**THEN**
* the alert shows `You cannot join your own match — share the match ID with your opponent.`
* the route is still `/matches` and the text `409` is not shown

---

# GAME-STORY-013: Game Board

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (GameBoard, PlayerHand, Card, OpponentHand, HealthBar / ManaBar, Shared UI components + global stylesheet, MatchPage); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), steps 5–7 and "Board and animations"; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Visual design, Game board and animations, Accessibility and testability); `docs/architecture/09-architecture-decisions.md` — ADR-007; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U2, QS-U7, QS-U8, QS-T4; `docs/architecture/11-risks-and-technical-debts.md` — TD-07; `docs/architecture/12-glossary.md` — Game Board, Card Tile, Card Back, Reduced Motion
**Pareto**: Supporting

```
AS A player in a match
I WANT to see the match as a card-game board — my cards face up at the bottom, my opponent's cards face down at the top, health and mana as bars — with short animations for plays, damage and draws
SO THAT I can read the state of the game at a glance and follow what happens, also with reduced motion
```

> **Scope note:** today `MatchPage` renders plain text lines and one button per card, has no stylesheet, and after a card play rebuilds the hand from the cards on screen (`withPlayedCardRemoved`) instead of using the hand returned by the API (TD-07). This story replaces the view's layout and fixes TD-07. It keeps every accessible name and text that earlier scenarios test (`Your hand`, `Your turn`, `Opponent's turn`, `Health: 30`, `Mana: 2`, `Mana slots: 2`, `Opponent health: 27`, `Opponent hand size: 4`, `End Turn`, the `role="alert"` messages), so GAME-FE-004.1, GAME-FE-011.1 and GAME-FE-011.2 keep passing (QS-T4). It is independent of GAME-STORY-014; if the game-over banner exists, the board places it in the play area.
>
> **Test note:** jsdom does not run CSS animations, so no scenario waits for or measures an animation. Scenarios check state, labels, roles and the animation class names applied to elements; the stylesheet rules (`:root` variables, `prefers-reduced-motion`) are checked by reading the CSS file in a Vitest test. The end-to-end scenarios are App-level integration tests (Vitest + React Testing Library, `fetch` stubbed with `_match_view` responses).

Animation class names used by this story (defined in the global stylesheet):

| Class | Applied to | Trigger |
|---|---|---|
| `card--played` | The played card in the play area | `CardPlayed` of the viewer in the play-card response |
| `damage-indicator` | The `−N` label over a health bar | `PlayerDamaged` or `BleedingOut` for that player |
| `card--drawn` | The newest tile of the player's hand | The hand grew compared with the previous state (end-turn or poll) |
| `card--discarded` | A face-down card in the play area | `CardDiscarded` of the viewer |
| `card--revealed` | Each computer card in the play area | `CardPlayed` of the computer in the end-turn response |

## Acceptance Criteria (end-to-end)

### SCENARIO 1: The match is shown as a board with hidden opponent cards

**Scenario ID**: GAME-STORY-013-S1

**GIVEN**
* alice is signed in; `GET /api/matches/m-1` returns a PvC match in `PLAY` phase where alice has hand mana costs `[1, 3, 0]`, `health=30`, `mana=2`, `mana_slots=2`, and the computer has `health=27` and `hand_size=4`

**WHEN**
* alice opens `/matches/m-1`

**THEN**
* the regions `Opponent area`, `Play area` and `Your area` appear in this order
* `Your area` contains the list `Your hand` with three card buttons named `Play card, 1 mana`, `Play card, 3 mana` and `Play card, 0 mana`
* `Opponent area` contains the list `Opponent's hand` with exactly 4 items named `Face-down card` and no mana value (QS-U7)
* the meters `Your health` (30 of 30), `Your mana` (2 of 2) and `Opponent health` (27 of 30) are present, with their numbers also shown as text

---

### SCENARIO 2: Playing a card renders the hand returned by the API and marks the animations

**Scenario ID**: GAME-STORY-013-S2

**GIVEN**
* alice's hand on screen is `[1, 3, 0]`, she has `mana=3`, and the computer has `health=27`
* `POST /api/matches/m-1/cards` with `card_index=1` returns `200` with alice's `hand` `[1, 0]`, `mana=0`, computer `health=24`, and events `CardPlayed` (alice, 3) and `PlayerDamaged` (computer, 3, health 24)

**WHEN**
* alice clicks `Play card, 3 mana`

**THEN**
* `Your hand` shows exactly the tiles of the returned hand (`Play card, 1 mana`, `Play card, 0 mana`) (TD-07)
* `Play area` contains a card named `Played card, 3 mana` with the class `card--played`
* the `Opponent health` meter has value 24 and a `−3` damage indicator in the same render as the response

---

### SCENARIO 3: The computer's cards are revealed after End Turn

**Scenario ID**: GAME-STORY-013-S3

**GIVEN**
* it is alice's turn in a PvC match with 2 cards in hand
* `POST /api/matches/m-1/end-turn` returns `200` with alice holding 3 cards and events `TurnEnded` (alice), `CardPlayed` (computer, 5), `PlayerDamaged` (alice, 5), `CardPlayed` (computer, 2), `PlayerDamaged` (alice, 2), `TurnEnded` (computer)

**WHEN**
* alice clicks `End Turn`

**THEN**
* `Play area` shows `Computer played card, 5 mana` and `Computer played card, 2 mana` in this order, each with the class `card--revealed`
* `Your hand` has 3 tiles and the newest tile has the class `card--drawn`
* the `Your health` meter shows the health returned by the API

---

### SCENARIO 4: With reduced motion the same state is shown

**Scenario ID**: GAME-STORY-013-S4

**GIVEN**
* `window.matchMedia('(prefers-reduced-motion: reduce)')` matches
* the play-card response of GAME-STORY-013-S2

**WHEN**
* alice clicks `Play card, 3 mana`

**THEN**
* the same tiles, meters, texts and play-area card as in GAME-STORY-013-S2 are shown (QS-U8)
* the global stylesheet contains a `@media (prefers-reduced-motion: reduce)` block that sets `animation: none` and `transition: none` for the board

---

## INFRA Stories

### GAME-INFRA-013.1: Deployment — shared with IDENTITY-INFRA-001.1

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers; `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery)

No new container. The global stylesheet is imported by the entry point and bundled by `vite build` into `dist/`, which the existing nginx stage serves.

#### SCENARIO 1: The built bundle contains the stylesheet

**Scenario ID**: GAME-INFRA-013.1-S1

**GIVEN**
* `src/main.jsx` imports the global stylesheet

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* the `npm run build` step emits a CSS asset in `dist/assets/` and `dist/index.html` links it

---

### GAME-INFRA-013.2: Data store — not applicable

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/04-solution-strategy.md` — §4.6 Frontend Strategy

The board renders the state returned by the API; nothing is stored in the browser and no table changes.

---

### GAME-INFRA-013.3: Domain events — consumed in the SPA, produced by GAME-INFRA-004.3 and GAME-INFRA-005.3

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; §8.6 Frontend Concepts (React SPA) (Game board and animations)

The animations are triggered by the `events` already returned by the API (`CardPlayed`, `PlayerDamaged`, `BleedingOut`, `CardDiscarded`) and by comparing the hand size with the previous state. No event infrastructure changes; the presence of the events in the responses is verified by GAME-INFRA-014.3-S1.

---

### GAME-INFRA-013.4: Monitoring — not applicable in the SPA

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

The board is presentation only; API logging of card plays and turns (GAME-INFRA-004.4, GAME-INFRA-003.4) is unchanged and the SPA adds no logging.

---

### GAME-INFRA-013.5: Docker build and frontend test execution — shared with IDENTITY-INFRA-004.5

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/09-architecture-decisions.md` — ADR-007; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

No UI framework, CSS-in-JS or animation library is added (ADR-007); `package.json` keeps its current dependencies.

#### SCENARIO 1: Board tests pass in the spa image build without new dependencies

**Scenario ID**: GAME-INFRA-013.5-S1

**GIVEN**
* the GAME-STORY-013 Vitest tests exist under `frontend/src/`
* `package.json` lists only `react`, `react-dom` and `react-router-dom` as runtime dependencies

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* the `npm test` step lists the GAME-STORY-013 tests as passed and the image is created with exit code 0

---

## BE Stories

None — the existing endpoints `GET /matches/{id}` (GAME-BE-011.2), `POST /matches/{id}/cards` (GAME-BE-004.4) and `POST /matches/{id}/end-turn` (GAME-BE-005.3) already return the viewer's updated `hand`, the opponent's `hand_size` without card values (§8.1 Hand visibility) and the `events` the animations need.

---

## FE Stories

### GAME-FE-013.1: Global stylesheet with CSS variables and reduced motion

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Shared UI components + global stylesheet); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Visual design, Game board and animations); `docs/architecture/09-architecture-decisions.md` — ADR-007; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U8

Add one global stylesheet (e.g. `src/styles.css`) imported once in `src/main.jsx`. It declares the design tokens as CSS custom properties on `:root` (colours, spacing, radius), styles the shared components, defines the animation classes of this story with `transition` / `@keyframes`, and switches all of them off under `@media (prefers-reduced-motion: reduce)`. A shared `ErrorMessage` component renders the alert (`role="alert"`) used by all pages.

#### SCENARIO 1: Design tokens are declared on `:root`

**Scenario ID**: GAME-FE-013.1-S1

**GIVEN**
* the global stylesheet file

**WHEN**
* a Vitest test reads its content

**THEN**
* it contains a `:root` rule declaring at least one `--color-`, one `--space-` and one `--radius-` custom property
* `src/main.jsx` imports the stylesheet exactly once

#### SCENARIO 2: Every animation class is disabled under reduced motion

**Scenario ID**: GAME-FE-013.1-S2

**GIVEN**
* the global stylesheet file

**WHEN**
* a Vitest test reads its content

**THEN**
* it defines `card--played`, `damage-indicator`, `card--drawn`, `card--discarded` and `card--revealed`
* it contains a `@media (prefers-reduced-motion: reduce)` block that sets `animation: none` and `transition: none` (QS-U8)

#### SCENARIO 3: The shared error component is an alert

**Scenario ID**: GAME-FE-013.1-S3

**GIVEN**
* `ErrorMessage` is rendered with the message `It is not your turn.`

**WHEN**
* the test queries by role

**THEN**
* `getByRole('alert')` has the text `It is not your turn.`
* with an empty message nothing is rendered

---

### GAME-FE-013.2: Card tiles in the player's hand, using the hand from the API

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (PlayerHand, Card, MatchPage); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), step 6; `docs/architecture/11-risks-and-technical-debts.md` — TD-07; `docs/architecture/12-glossary.md` — Card Tile

`PlayerHand` renders the viewer's hand as the list `Your hand`, one `Card` tile per card. A tile is a `<button>` with the accessible name `Play card, <n> mana`; its face shows the mana cost and the damage (`<n> damage`, `0 damage` for a Dud). Tiles are `disabled` when it is not the viewer's turn or the match is `FINISHED`. After every successful response `MatchPage` renders the `hand` returned by the API; `withPlayedCardRemoved` is removed (TD-07).

#### SCENARIO 1: Tiles show mana cost and damage

**Scenario ID**: GAME-FE-013.2-S1

**GIVEN**
* the viewer's hand has mana costs `[3, 0]` and it is the viewer's turn

**WHEN**
* the match view renders

**THEN**
* the list `Your hand` has two buttons named `Play card, 3 mana` and `Play card, 0 mana`
* the first tile shows `3 damage`, the second `0 damage`

#### SCENARIO 2: Tiles are disabled on the opponent's turn

**Scenario ID**: GAME-FE-013.2-S2

**GIVEN**
* the viewer's hand has mana costs `[1, 2]` and `active_player_id` is the opponent

**WHEN**
* the match view renders

**THEN**
* both tiles have the `disabled` attribute and clicking them sends no request

#### SCENARIO 3: The hand returned by the API replaces the hand on screen

**Scenario ID**: GAME-FE-013.2-S3

**GIVEN**
* the hand on screen is `[1, 3, 0]`
* the play-card response for `card_index=1` returns the viewer's `hand` `[0]` (different from the on-screen hand minus the played card)

**WHEN**
* the response is received

**THEN**
* `Your hand` contains exactly one tile, `Play card, 0 mana`

#### SCENARIO 4: Clicking a tile plays that card

**Scenario ID**: GAME-FE-013.2-S4

**GIVEN**
* it is the viewer's turn with hand `[1, 3, 2]`

**WHEN**
* the viewer clicks `Play card, 3 mana`

**THEN**
* the SPA sends `POST /api/matches/m-1/cards` with `{ "card_index": 1 }` (same contract as GAME-FE-004.1-S1)

> **Change (GAME-STORY-019, GAME-FE-019.1):** a click selects the card; the request is sent after a click on `Attack for 3` and also has `"target": "opponent"`.

---

### GAME-FE-013.3: Opponent hand as face-down card backs

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (OpponentHand); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authorisation within a match (Hand visibility); §8.6 Frontend Concepts (React SPA) (Game board and animations); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U7; `docs/architecture/12-glossary.md` — Card Back

`OpponentHand` renders the list `Opponent's hand` with one item per card of the opponent's `hand_size`; each item is a card back with the accessible name `Face-down card` and no value. The text `Opponent hand size: <n>` stays visible.

#### SCENARIO 1: The number of card backs equals `hand_size`

**Scenario ID**: GAME-FE-013.3-S1

**GIVEN**
* the opponent has `hand_size=4`

**WHEN**
* the match view renders

**THEN**
* the list `Opponent's hand` contains exactly 4 items named `Face-down card`
* `Opponent hand size: 4` is shown

#### SCENARIO 2: No opponent card value is in the DOM

**Scenario ID**: GAME-FE-013.3-S2

**GIVEN**
* the opponent has `hand_size=3`

**WHEN**
* the match view renders

**THEN**
* the region `Opponent area` contains no text matching `mana` or `damage` and no button

#### SCENARIO 3: The card backs follow the polled state

**Scenario ID**: GAME-FE-013.3-S3

**GIVEN**
* the view polls and shows 3 card backs
* the next poll returns the opponent with `hand_size=5`

**WHEN**
* the poll interval elapses

**THEN**
* the list `Opponent's hand` contains 5 items

---

### GAME-FE-013.4: Health and mana bars with damage indicator

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (HealthBar / ManaBar); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Visual design, Game board and animations); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U2, QS-U8

`HealthBar` and `ManaBar` render `role="meter"` elements with `aria-valuenow`, `aria-valuemin="0"` and `aria-valuemax`: `Your health` and `Opponent health` (max 30), `Your mana` (max = `mana_slots`) and `Your mana slots` (max 10). The fill width is the value as a percentage of the maximum. The existing text values stay visible. When a `PlayerDamaged` or `BleedingOut` event hits a player, a `−<n>` label with the class `damage-indicator` is rendered over that player's health bar until the next response.

#### SCENARIO 1: Bars expose values and maxima

**Scenario ID**: GAME-FE-013.4-S1

**GIVEN**
* the viewer has `health=30`, `mana=2`, `mana_slots=2`; the opponent has `health=27`

**WHEN**
* the match view renders

**THEN**
* the meter `Your health` has `aria-valuenow="30"` and `aria-valuemax="30"`
* the meter `Your mana` has `aria-valuenow="2"` and `aria-valuemax="2"`; `Your mana slots` has `aria-valuenow="2"` and `aria-valuemax="10"`
* the meter `Opponent health` has `aria-valuenow="27"` and its fill has `width: 90%`
* the texts `Health: 30`, `Mana: 2`, `Mana slots: 2` and `Opponent health: 27` are shown

#### SCENARIO 2: Damage shows an indicator on the hit player's bar

**Scenario ID**: GAME-FE-013.4-S2

**GIVEN**
* the play-card response contains `PlayerDamaged` (opponent, damage 3, health 24)

**WHEN**
* the response is received

**THEN**
* the meter `Opponent health` has `aria-valuenow="24"`
* a `−3` label with the class `damage-indicator` is shown next to `Opponent health`, and none next to `Your health`

#### SCENARIO 3: Bleeding Out shows a 1-point indicator on the viewer's bar

**Scenario ID**: GAME-FE-013.4-S3

**GIVEN**
* a poll or end-turn response contains `BleedingOut` (viewer, health 9)

**WHEN**
* the response is received

**THEN**
* the meter `Your health` has `aria-valuenow="9"` and a `−1` label with the class `damage-indicator` is shown next to it

---

### GAME-FE-013.5: Game board layout and event-driven animations

**Parent**: GAME-STORY-013
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (GameBoard); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), "Board and animations"; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Game board and animations); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U7, QS-U8

`GameBoard` lays out the match view in three `<section>` regions: `Opponent area` (OpponentHand, opponent health bar), `Play area` (played and revealed cards, game-over banner if present) and `Your area` (PlayerHand, health and mana bars, `End Turn`). The new state is applied in the same render as the response (state first, animation second); animation classes are added from the response's `events` and the hand-size change, and the play area is replaced on the next response. Animations never delay requests, polling or disabling of controls.

#### SCENARIO 1: Board regions are rendered in order

**Scenario ID**: GAME-FE-013.5-S1

**GIVEN**
* a match in `PLAY` phase

**WHEN**
* the match view renders

**THEN**
* the regions `Opponent area`, `Play area` and `Your area` exist in this DOM order
* `Your hand`, `Your health`, `Your mana` and the `End Turn` button are inside `Your area`; `Opponent's hand` and `Opponent health` are inside `Opponent area`

#### SCENARIO 2: The viewer's played card lands in the play area

**Scenario ID**: GAME-FE-013.5-S2

**GIVEN**
* the play-card response contains `CardPlayed` (viewer, 3)

**WHEN**
* the response is received

**THEN**
* `Play area` contains an element named `Played card, 3 mana` with the class `card--played`

#### SCENARIO 3: A drawn card is marked as new

**Scenario ID**: GAME-FE-013.5-S3

**GIVEN**
* the viewer holds 2 cards
* the next end-turn or poll response gives the viewer 3 cards

**WHEN**
* the response is received

**THEN**
* only the last tile of `Your hand` has the class `card--drawn`
* when the following response keeps 3 cards, no tile has the class `card--drawn`

#### SCENARIO 4: The computer's played cards are revealed in order

**Scenario ID**: GAME-FE-013.5-S4

**GIVEN**
* a PvC end-turn response contains `CardPlayed` (computer, 5) and `CardPlayed` (computer, 2)

**WHEN**
* the response is received

**THEN**
* `Play area` contains `Computer played card, 5 mana` and `Computer played card, 2 mana` in this order, each with the class `card--revealed`
* after the viewer's next card play, these two elements are no longer in the play area

#### SCENARIO 5: An Overload discard is shown briefly as a face-down card

**Scenario ID**: GAME-FE-013.5-S5

**GIVEN**
* a response contains `CardDiscarded` (viewer)

**WHEN**
* the response is received

**THEN**
* `Play area` contains an element named `Discarded card` with the class `card--discarded` and no mana value

#### SCENARIO 6: Animations do not delay the new state

**Scenario ID**: GAME-FE-013.5-S6

**GIVEN**
* `window.matchMedia('(prefers-reduced-motion: reduce)')` matches in one test run and does not match in another
* the play-card response of GAME-FE-013.5-S2 with opponent `health=24`

**WHEN**
* the response is received, without advancing any timer

**THEN**
* in both runs `Opponent health: 24`, the updated hand and `Played card, 3 mana` are shown immediately
* the same assertions pass in both runs (QS-U8)

---

# GAME-STORY-014: Match Outcome & Error Messages

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage — game-over banner, API client); §5.3 Level 2 — Game Bounded Context (White-Box) (Match, MatchRepository, Match view (response body), Turn execution flow); `docs/architecture/09-architecture-decisions.md` — ADR-008; `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), steps 6–9; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Domain events in the UI, Polling, API client and error mapping); §8.5 Domain Events; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U4, QS-U6, QS-C7; `docs/architecture/11-risks-and-technical-debts.md` — TD-07; `docs/architecture/12-glossary.md` — Game-Over Banner, winner_id
**Pareto**: Supporting

```
AS A player in a match
I WANT to see clearly when the match is over and who won — also after a reload or a poll — and get understandable messages when an action is rejected
SO THAT I never click on a dead match or a silent error
```

> **Scope note:** today `MatchPage` keeps all controls active on a `FINISHED` match, ignores the `events` of every response and shows feedback only for `422` (TD-07). This story depends on IDENTITY-STORY-004 (API client and message table). The board layout and animations are GAME-STORY-013; this story only needs the existing match view. The winner is announced today only by the transient `GameWon` event, so `GET /matches/{id}` (poll, reload) cannot say who won; the story therefore persists `winner_id` on the `Match` aggregate and adds it to the match view (GAME-BE-014.1, ADR-008, QS-C7).
>
> **Outcome rule in the SPA:** the banner is driven only by the match view's `status` and `winner_id` (§5.3 Match view (response body), §8.6 Domain events in the UI): `You won` if `winner_id` equals the viewer's `player_id`, otherwise `You lost`. The `GameWon` event is not read by the banner. Because `winner_id` is persisted (ADR-008), the banner is the same after a card play, an end-turn, a poll and a reload. The SPA never derives the winner from health values (§5.4 Dependency rules).
>
> **Change after implementation:** the event log (GAME-FE-014.2) was removed from the match view on the user's decision; its code and tests were removed in ee00406. GAME-FE-014.2 and its scenarios are kept below as withdrawn. Domain events now feed only the board of GAME-STORY-013 (play area, animations, damage indicator).
>
> **Test note:** GAME-STORY-014-S1 to S4 are verified as App-level integration tests (Vitest + React Testing Library, `<App>` in a `MemoryRouter`, `fetch` stubbed with responses of the `_match_view` shape including `winner_id` and `events`). GAME-STORY-014-S5 is an API-level pytest E2E test in `tests/e2e/` (real Flask app, real services, temporary SQLite database, no mocks), like `tests/e2e/test_win_condition_e2e.py` of GAME-STORY-009. The event fields are covered by the pytest E2E suites of GAME-STORY-004 to GAME-STORY-010.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Winning with a card play shows "You won" and disables all controls

**Scenario ID**: GAME-STORY-014-S1

**GIVEN**
* alice plays a PvC match on `/matches/m-1`; the computer has `health=3`; it is her turn
* `POST /api/matches/m-1/cards` returns `200` with `status=FINISHED`, `winner_id` = alice and events `CardPlayed` (alice, 3), `PlayerDamaged` (computer, 3, health 0), `GameWon` (winner alice)

**WHEN**
* alice clicks the card costing 3

**THEN**
* the banner `You won` is shown in the same render as the `FINISHED` state
* every card button and `End Turn` is disabled
* no event log is shown (no log lines)

---

### SCENARIO 2: The computer's turn can end the match

**Scenario ID**: GAME-STORY-014-S2

**GIVEN**
* alice has `health=4` in a PvC match and it is her turn
* `POST /api/matches/m-1/end-turn` returns `200` with `status=FINISHED`, `winner_id` = `computer` and events `TurnEnded` (alice), `CardPlayed` (computer, 5), `PlayerDamaged` (alice, 5, health -1), `GameWon` (winner computer)

**WHEN**
* alice clicks `End Turn`

**THEN**
* the banner `You lost` is shown and all controls are disabled
* no event log is shown (no log lines)
* no raw event type name (e.g. `CardPlayed`) appears on the page

---

### SCENARIO 3: The losing PvP player discovers the end by polling

**Scenario ID**: GAME-STORY-014-S3

**GIVEN**
* bob waits on `/matches/m-1` while it is alice's turn, so the view polls every 2 s
* the next `GET /api/matches/m-1` returns `status=FINISHED`, `winner_id` = alice and no events

**WHEN**
* the poll interval elapses

**THEN**
* the banner `You lost` is shown
* after further poll intervals `fetch` is not called again (polling stopped, QS-U4)

---

### SCENARIO 4: A rejected action in the match view shows a readable message

**Scenario ID**: GAME-STORY-014-S4

**GIVEN**
* alice's view of `m-1` still shows an active match, but the match has finished meanwhile
* `POST /api/matches/m-1/end-turn` returns `409` with code `MATCH_FINISHED`

**WHEN**
* alice clicks `End Turn`

**THEN**
* the alert `This match is already finished.` is shown
* the text `409` is not shown (QS-U6)

---

### SCENARIO 5: A finished match loaded with GET reports the winner (API)

**Scenario ID**: GAME-STORY-014-S5

**GIVEN**
* alice and bob are registered and logged in and play the PvP match `m-1`
* alice has won `m-1` in an earlier request (`POST /matches/m-1/cards` brought bob's health to 0 or below; the state is prepared through `MatchRepository` as in the GAME-STORY-009 E2E tests)
* a second match `m-2` between alice and bob is still `ACTIVE`

**WHEN**
* bob submits `GET /matches/m-1` and `GET /matches/m-2` with his valid JWT

**THEN**
* the `m-1` response status is `200 OK` with `status` = `FINISHED`, `winner_id` = alice's `player_id` and `events` = `[]` (QS-C7)
* the `m-2` response has `status` = `ACTIVE` and `winner_id` = `null`

---

## INFRA Stories

### GAME-INFRA-014.1: Deployment — shared with IDENTITY-INFRA-001.1

**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

No new container; the banner and error handling ship in the existing `spa` bundle.

---

### GAME-INFRA-014.2: Data store — `winner_id` in the stored aggregate, data migration for existing rows

**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/09-architecture-decisions.md` — ADR-008 (Consequences); `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (MatchRepository); `docs/architecture/02-constraints.md` — CV-05 Explicit migrations; `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

The aggregate is stored as JSON in the `matches.state` column (GAME-INFRA-004.2), so `winner_id` needs no new SQL column. Rows written before this change are updated by an explicit, idempotent data migration in `src/game/migrations.py`; its behaviour is specified with the repository in GAME-BE-014.1 (S6 to S8). Events stay unpersisted.

---

### GAME-INFRA-014.3: Domain events — consumed in the SPA, produced by GAME-INFRA-004.3 and GAME-INFRA-005.3

**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Domain events raised by TurnEngine)

The API already returns `events` as `{ "type": ..., ...fields }` objects in every match response (`_event_view`). This story only reads them; no event infrastructure changes.

#### SCENARIO 1: Every event type of §8.5 reaches the SPA in the response

**Scenario ID**: GAME-INFRA-014.3-S1

**GIVEN**
* the backend test suite of GAME-STORY-004 to GAME-STORY-010 (`tests/game/test_match_events.py`, `tests/e2e/`)

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0, confirming that `CardPlayed`, `PlayerDamaged`, `BleedingOut`, `CardDiscarded`, `TurnEnded` and `GameWon` are returned with their fields (`player_id`, `mana_cost`, `damage`, `winner_id`)

---

### GAME-INFRA-014.4: Monitoring — shared with GAME-INFRA-009.4

**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

The end of a match is logged by the API as `game_won` (GAME-INFRA-009.4); rejected actions are logged at `WARNING` (GAME-INFRA-004.4, GAME-INFRA-005.4). The SPA adds no logging.

---

### GAME-INFRA-014.5: Docker build and frontend test execution — shared with IDENTITY-INFRA-004.5

**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

No new npm or Python dependency; the `spa` image build of IDENTITY-INFRA-004.5 runs the new frontend tests and the `kata-tests` image of GAME-INFRA-004.5 runs the new backend tests.

#### SCENARIO 1: Outcome and error-message tests pass in the spa image build

**Scenario ID**: GAME-INFRA-014.5-S1

**GIVEN**
* the GAME-STORY-014 Vitest tests exist under `frontend/src/`

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* the `npm test` step lists the GAME-STORY-014 tests as passed and the image is created with exit code 0

#### SCENARIO 2: Winner backend tests pass inside the kata-tests container

**Scenario ID**: GAME-INFRA-014.5-S2

**GIVEN**
* the `kata-tests` image (GAME-INFRA-004.5) has been built with the GAME-BE-014.1 tests and the `tests/e2e/` test for GAME-STORY-014-S5

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists the GAME-BE-014.1 and GAME-STORY-014-S5 tests as passed

---

## BE Stories

### GAME-BE-014.1: Persist `winner_id` on the Match aggregate and expose it in the match view

**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/09-architecture-decisions.md` — ADR-008; `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Match, MatchRepository, Match view (response body), Turn execution flow); `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C7

Add `winner_id: str | None` to the `Match` aggregate, `None` for every new match. `TurnEngine` sets it in the same step that sets `status` to `FINISHED`: in `play_card` to the active player when the opponent's health reaches 0 or below, in `begin_turn` to the opponent when Bleeding Out brings the active player to 0 or below. `GameWon` is still raised as a domain event. `MatchRepository` stores `winner_id` in the JSON `state`; `load` treats a missing `winner_id` as `None`. An explicit data migration in `src/game/migrations.py` sets `winner_id` for existing `FINISHED` rows without one to the player whose opponent's health is 0 or below. `_match_view` includes `winner_id` in the response of every match endpoint (`POST /matches`, `GET /matches/{id}`, `POST /matches/{id}/join`, `POST /matches/{id}/cards`, `POST /matches/{id}/end-turn`). The other endpoints keep their behaviour and still map every domain error to the §8.2 envelope.

#### SCENARIO 1: A new match has no winner

**Scenario ID**: GAME-BE-014.1-S1

**GIVEN**
* the match factory

**WHEN**
* `new_match(alice_id, "PvP")` and `new_match(alice_id, "PvC")` are called

**THEN**
* both matches have `status="ACTIVE"` and `winner_id=None`

#### SCENARIO 2: A winning card play sets `FINISHED` and the winner together

**Scenario ID**: GAME-BE-014.1-S2

**GIVEN**
* an `ACTIVE` match in `PLAY` phase where alice is active with `mana=3` and bob has `health=3`

**WHEN**
* `TurnEngine.play_card(match, Card(mana_cost=3))` is called

**THEN**
* the returned match has `status="FINISHED"` and `winner_id=alice_id`
* its events still end with `GameWon(winner_id=alice_id)`

#### SCENARIO 3: Bleeding Out to 0 health sets the opponent as winner

**Scenario ID**: GAME-BE-014.1-S3

**GIVEN**
* an `ACTIVE` match in `AWAITING_START` where bob is active with `health=1` and an empty deck, and alice is the opponent

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the returned match has `status="FINISHED"` and `winner_id=alice_id`
* its events are `BleedingOut` followed by `GameWon(winner_id=alice_id)`

#### SCENARIO 4: Without a win the winner stays empty

**Scenario ID**: GAME-BE-014.1-S4

**GIVEN**
* an `ACTIVE` match where the opponent has `health=10` and the active player has cards in the deck

**WHEN**
* `TurnEngine.play_card` with a 3-mana card, `TurnEngine.end_turn` and `TurnEngine.begin_turn` are called

**THEN**
* every returned match has `status="ACTIVE"` and `winner_id=None` (`FINISHED` always has a `winner_id`, `ACTIVE` never has one, ADR-008)

#### SCENARIO 5: The repository round-trips `winner_id`

**Scenario ID**: GAME-BE-014.1-S5

**GIVEN**
* a `FINISHED` match with `winner_id=alice_id`

**WHEN**
* `MatchRepository.save(match)` and then `MatchRepository.load(match_id)` are called

**THEN**
* the loaded match has `status="FINISHED"` and `winner_id=alice_id`
* the stored JSON in `matches.state` contains `"winner_id"` and no domain events

#### SCENARIO 6: Loading a row without `winner_id` yields `None`

**Scenario ID**: GAME-BE-014.1-S6

**GIVEN**
* a `matches` row whose `state` JSON was written before this change and has no `winner_id` key

**WHEN**
* `MatchRepository.load(match_id)` is called

**THEN**
* no error is raised and the loaded match has `winner_id=None`

#### SCENARIO 7: The data migration fills `winner_id` for finished rows only

**Scenario ID**: GAME-BE-014.1-S7

**GIVEN**
* a `FINISHED` row without `winner_id` where bob has `health=0` and alice has `health=12`
* an `ACTIVE` row without `winner_id`

**WHEN**
* `run_migrations(connection)` of `src/game/migrations.py` is executed

**THEN**
* the `FINISHED` row's `state` has `winner_id` equal to alice's `player_id`
* the `ACTIVE` row's `state` is unchanged (loaded `winner_id` is `None`)

#### SCENARIO 8: The data migration is idempotent

**Scenario ID**: GAME-BE-014.1-S8

**GIVEN**
* the migration of GAME-BE-014.1-S7 has already run

**WHEN**
* `run_migrations(connection)` is executed again (container restart)

**THEN**
* no error is raised and every row's `state` is identical to the state after the first run

#### SCENARIO 9: Every match response contains `winner_id`

**Scenario ID**: GAME-BE-014.1-S9

**GIVEN**
* the Flask test client holds a valid JWT for bob
* `MatchService.get_match` returns a `FINISHED` match with `winner_id=alice_id` and no events, and `MatchService.play_card` returns an `ACTIVE` match

**WHEN**
* `GET /matches/m-1` and `POST /matches/m-2/cards` are called

**THEN**
* the `GET` response contains `"status": "FINISHED"`, `"winner_id": "<alice_id>"` and `"events": []`
* the `POST` response contains `"winner_id": null`

---

## FE Stories

### GAME-FE-014.1: Game-over banner, disabled controls and stopped polling

**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage — game-over banner); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), step 8; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Domain events in the UI, Polling, Accessibility and testability); `docs/architecture/09-architecture-decisions.md` — ADR-008; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U4

When the match state has `status: FINISHED` (from a card play, an end-turn, a poll or the initial load), `MatchPage` shows a banner element with `role="status"` and the text `You won` if the match view's `winner_id` is the viewer's `player_id`, otherwise `You lost` (GAME-BE-014.1; the `GameWon` event is not used for the banner), replaces the turn indicator, sets `disabled` on every card button and on `End Turn` (End Turn is shown disabled even on the viewer's turn), and stops polling.

#### SCENARIO 1: `winner_id` of the viewer shows "You won"

**Scenario ID**: GAME-FE-014.1-S1

**GIVEN**
* it is the viewer's turn with hand mana costs `[3, 1]`
* the play-card response has `status=FINISHED` and `winner_id` equal to the viewer's `player_id`

**WHEN**
* the response is received

**THEN**
* the `status` element shows `You won`
* the remaining card button and `End Turn` have the `disabled` attribute
* `Your turn` is no longer shown

#### SCENARIO 2: `winner_id` of the opponent shows "You lost"

**Scenario ID**: GAME-FE-014.1-S2

**GIVEN**
* the end-turn response has `status=FINISHED` and `winner_id` = `computer`

**WHEN**
* the response is received

**THEN**
* the `status` element shows `You lost`
* every card button and `End Turn` are disabled

#### SCENARIO 3: After a reload the banner comes from `winner_id` without events

**Scenario ID**: GAME-FE-014.1-S3

**GIVEN**
* `GET /api/matches/m-1` returns `status=FINISHED`, `events: []` and `winner_id` equal to the opponent's `player_id`

**WHEN**
* the viewer opens (or reloads) `/matches/m-1`

**THEN**
* the `status` element shows `You lost` and all controls are disabled
* with `winner_id` equal to the viewer's `player_id` instead, it shows `You won`
* no event log is shown in either case

#### SCENARIO 4: Polling stops when the match is finished

**Scenario ID**: GAME-FE-014.1-S4

**GIVEN**
* the view polls because it is the opponent's turn (fake timers)
* the next poll returns `status=FINISHED` and `winner_id` of the opponent

**WHEN**
* three more poll intervals (3 × 2 s) elapse

**THEN**
* `fetch` was called exactly once for the poll that returned `FINISHED` and not again afterwards

---

### GAME-FE-014.2: Event log (withdrawn)

**Status**: Withdrawn (user decision, event log removed; tests removed in ee00406)
**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage, the former event log row); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Domain events in the UI); §8.5 Domain Events; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U5 (withdrawn); `docs/architecture/12-glossary.md` — Event Log (dropped)

> The text below is kept as history only; it is no longer a requirement.

`MatchPage` shows an ordered list `<ol aria-label="Event log">`. The `events` of every play-card and end-turn response are appended in response order, one `<li>` per event; responses with no events (initial load, polling) append nothing. The log is page state and starts empty. The actor of an event is `You` when its `player_id` (or `winner_id`) is the viewer, otherwise `Computer` in a PvC match and `Opponent` in a PvP match.

| Event | Line |
|---|---|
| `CardPlayed` with `mana_cost` > 0 | `<Actor> played a <mana_cost>-mana card` |
| `CardPlayed` with `mana_cost` = 0 (Dud) | `<Actor> played a Dud: 0-mana card dealt no damage` |
| `PlayerDamaged` | `<Actor> took <damage> damage` |
| `BleedingOut` | `Bleeding Out: <Actor> took 1 damage from an empty deck` |
| `CardDiscarded` (Overload) | `Overload: <Actor> discarded the drawn card` |
| `TurnEnded` | `<Actor> ended the turn` |
| `GameWon` | `<Actor> won the match` |
| unknown type | not shown |

#### SCENARIO 1: A card play adds its lines

**Scenario ID**: GAME-FE-014.2-S1
**Status**: Withdrawn (user decision, event log removed; tests removed in ee00406)

**GIVEN**
* a PvC match where the event log is empty
* the play-card response contains `CardPlayed` (viewer, 3) and `PlayerDamaged` (computer, 3)

**WHEN**
* the response is received

**THEN**
* the list `Event log` contains exactly `You played a 3-mana card` and `Computer took 3 damage`, in this order

#### SCENARIO 2: The computer's turn after End Turn is listed line by line

**Scenario ID**: GAME-FE-014.2-S2
**Status**: Withdrawn (user decision, event log removed; tests removed in ee00406)

**GIVEN**
* a PvC match
* the end-turn response contains `TurnEnded` (viewer), `CardDiscarded` (computer), `CardPlayed` (computer, 5), `PlayerDamaged` (viewer, 5), `TurnEnded` (computer)

**WHEN**
* the response is received

**THEN**
* the list `Event log` shows `You ended the turn`, `Overload: Computer discarded the drawn card`, `Computer played a 5-mana card`, `You took 5 damage`, `Computer ended the turn` in this order
* the texts `TurnEnded`, `CardDiscarded`, `CardPlayed` and `PlayerDamaged` do not appear on the page

#### SCENARIO 3: Dud and Bleeding Out are described

**Scenario ID**: GAME-FE-014.2-S3
**Status**: Withdrawn (user decision, event log removed; tests removed in ee00406)

**GIVEN**
* a PvP match
* one response contains `CardPlayed` (viewer, 0) without `PlayerDamaged`
* a later end-turn response contains `TurnEnded` (viewer) and `BleedingOut` (opponent, health 9)

**WHEN**
* both responses are received

**THEN**
* the list `Event log` contains `You played a Dud: 0-mana card dealt no damage`, `You ended the turn` and `Bleeding Out: Opponent took 1 damage from an empty deck`

#### SCENARIO 4: The log accumulates and ignores responses without events

**Scenario ID**: GAME-FE-014.2-S4
**Status**: Withdrawn (user decision, event log removed; tests removed in ee00406)

**GIVEN**
* the log already contains two lines from a card play

**WHEN**
* a second card play returns `CardPlayed` (viewer, 1) and `PlayerDamaged` (computer, 1)
* a `GET /api/matches/m-1` returns `events: []`

**THEN**
* the log contains four lines, the new two appended after the first two
* the `GET` added no line

---

### GAME-FE-014.3: Readable error messages in the match view

**Parent**: GAME-STORY-014
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (API client and error mapping); §8.2 Error Handling (HTTP status code mapping); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U1, QS-U6, QS-S4; `docs/architecture/11-risks-and-technical-debts.md` — TD-07

All requests of `MatchPage` (`GET` on load and while polling, play-card, end-turn) go through the API client (IDENTITY-FE-004.5) and show its message in the `role="alert"` element; the displayed state stays unchanged after an error. If the initial `GET` fails, the alert replaces `Loading match…` so the page never hangs. `422` keeps the existing message built from the values on screen (GAME-FE-004.1-S3). A `401` ends the session (IDENTITY-FE-004.5-S3).

#### SCENARIO 1: `400` names the field

**Scenario ID**: GAME-FE-014.3-S1

**GIVEN**
* the play-card response is `400` with `{ "error": { "code": "INVALID_FIELD", "field": "card_index", ... } }`

**WHEN**
* the response is received

**THEN**
* the alert shows `Please check card_index.` and the hand is unchanged

#### SCENARIO 2: `403 NOT_YOUR_TURN` explains the turn

**Scenario ID**: GAME-FE-014.3-S2

**GIVEN**
* the end-turn (or play-card) response is `403` with code `NOT_YOUR_TURN`

**WHEN**
* the response is received

**THEN**
* the alert shows `It is not your turn.`

#### SCENARIO 3: `403 NOT_PARTICIPANT` on load replaces the loading text

**Scenario ID**: GAME-FE-014.3-S3

**GIVEN**
* `GET /api/matches/m-1` returns `403` with code `NOT_PARTICIPANT`

**WHEN**
* the player opens `/matches/m-1`

**THEN**
* the alert shows `You are not a player in this match.`
* `Loading match…` is no longer shown

#### SCENARIO 4: `404` on load shows "Match not found"

**Scenario ID**: GAME-FE-014.3-S4

**GIVEN**
* `GET /api/matches/unknown-id` returns `404` with code `MATCH_NOT_FOUND`

**WHEN**
* the player opens `/matches/unknown-id`

**THEN**
* the alert shows `Match not found. Check the match ID.`

#### SCENARIO 5: `409 MATCH_FINISHED` on an action

**Scenario ID**: GAME-FE-014.3-S5

**GIVEN**
* the play-card response is `409` with code `MATCH_FINISHED`

**WHEN**
* the response is received

**THEN**
* the alert shows `This match is already finished.`
* the text `409` is not shown

#### SCENARIO 6: `401` while playing ends the session

**Scenario ID**: GAME-FE-014.3-S6

**GIVEN**
* the session holds a token and the play-card response is `401` with code `UNAUTHORIZED`

**WHEN**
* the response is received

**THEN**
* `getToken()` returns `null` and the login form is shown

#### SCENARIO 7: An unexpected error shows the generic message

**Scenario ID**: GAME-FE-014.3-S7

**GIVEN**
* the end-turn response is `500`

**WHEN**
* the response is received

**THEN**
* the alert shows `Something went wrong. Please try again.` and the displayed state is unchanged

---

# GAME-STORY-015: Main Menu

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (App / Router, Route guard, App Header, LoginPage, MenuPage, Dependency rules); `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, steps 1, 2 and 6; §6.5 Frontend: From Login to Game Over (React SPA), steps 1–3; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Routing and route guard, API client and error mapping, Accessibility and testability); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U9, QS-U3; `docs/architecture/12-glossary.md` — Main Menu, App Header, Route Guard
**Pareto**: Supporting

```
AS A logged-in player
I WANT a main menu as my starting point, from which I can start a game against the computer with one click, go to the Player vs Player page, open the rules guide or log out, and which I can reach again from every page
SO THAT I always know where to start and never have to type a URL to find my way around the app
```

> **Scope note:** today a successful login without a requested route lands on `/matches`, `/` always redirects to `/login`, and the App Header has no way back to a start page. This story adds the guarded route `/menu` with `MenuPage`, makes it the default target after login and the target of `/` with a session, and adds the **Main menu** link to the App Header. It depends on IDENTITY-STORY-004 (route guard, session module, API client, App Header). Play vs Computer uses the existing `POST /matches` endpoint (GAME-BE-001.4), so there is no BE sub-story. The menu entry **Guide** only links to `/guide`; the page itself is GAME-STORY-016.
>
> **Changes to existing scenarios** (the expectations change when this story is implemented; the affected tests are updated in the same commit as the scenario that changes them):
> * IDENTITY-FE-002.1-S1 — after a successful login the browser navigates to `/menu` instead of `/matches` (the menu entry **Play vs Player** leads to the create/join page). Changed by GAME-FE-015.1-S3.
> * IDENTITY-FE-004.3 (description) — after login `LoginPage` navigates to the requested location, otherwise to `/menu` (was `/matches`). IDENTITY-FE-004.3-S4 is unchanged: a requested route such as `/matches/m-1` still wins.
> * IDENTITY-STORY-004-S2 — "alice has logged in and is on `/matches`": after the login she lands on `/menu`, so the test first opens `/matches` (e.g. through **Play vs Player**); the expectations about the header and Logout are unchanged.
> * The unnumbered App test "root URL shows the login page" stays valid only for the case without a session; GAME-FE-015.1-S1/S2 specify both cases.
> * IDENTITY-FE-004.4-S1 stays valid; the header now additionally contains the link `Main menu` (GAME-FE-015.3).
>
> **Test note:** all scenarios of this story are verified as App-level integration tests (Vitest + React Testing Library, `<App>` in a `MemoryRouter`, `fetch` stubbed with the `_match_view` responses of GAME-BE-001.4 and GAME-BE-011.2 and the error envelope of §8.2). The API side of `POST /matches {mode: "PvC"}` is already covered by the pytest E2E test of GAME-STORY-001-S1.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: After login the player lands on the main menu

**Scenario ID**: GAME-STORY-015-S1

**GIVEN**
* the SPA holds no session and the player opens `/login` directly (no requested route kept by the guard)
* `POST /api/auth/login` returns `200 OK` with `{ "token": "<jwt>" }`

**WHEN**
* the player logs in as `alice` with a valid password

**THEN**
* the browser is on `/menu`
* the heading `Main menu` is shown with the entries `Play vs Computer` (button), `Play vs Player` (link), `Guide` (link) and `Log out` (button), in this order
* the `banner` landmark shows `Signed in as alice` and a link `Main menu`

---

### SCENARIO 2: Play vs Computer starts a PvC match with one click

**Scenario ID**: GAME-STORY-015-S2

**GIVEN**
* alice is signed in and on `/menu`
* `POST /api/matches` returns `201 Created` with the PvC match view of `m-1`, where alice is the active player in `PLAY` phase
* `GET /api/matches/m-1` returns the same state

**WHEN**
* alice clicks `Play vs Computer`

**THEN**
* exactly one `POST /api/matches` with body `{ "mode": "PvC" }` was sent (QS-U9)
* the browser is on `/matches/m-1` and the match view shows `Your turn`

---

### SCENARIO 3: Play vs Player and Guide lead to their pages

**Scenario ID**: GAME-STORY-015-S3

**GIVEN**
* alice is signed in and on `/menu`

**WHEN**
* alice clicks `Play vs Player`

**THEN**
* the browser is on `/matches` and shows the create form (button `Create`) and the join form (field `Match ID`)
* no request was sent by the click
* back on `/menu`, the link `Guide` points to `/guide`

---

### SCENARIO 4: Log out from the menu ends the session

**Scenario ID**: GAME-STORY-015-S4

**GIVEN**
* alice is signed in and on `/menu`

**WHEN**
* alice clicks `Log out`

**THEN**
* `getToken()` and `getUsername()` return `null`
* the login form is shown
* opening `/menu` again shows the login form (guarded route)

---

### SCENARIO 5: The root URL follows the session

**Scenario ID**: GAME-STORY-015-S5

**GIVEN**
* the session holds a token for `alice` in the first case and no token in the second case

**WHEN**
* `<App>` is rendered at `/`

**THEN**
* with a token the main menu (heading `Main menu`) is shown and the route is `/menu`
* without a token the login form is shown and the route is `/login`
* in neither case is `fetch` called

---

### SCENARIO 6: The header brings the player back to the menu from a match

**Scenario ID**: GAME-STORY-015-S6

**GIVEN**
* alice is signed in and on `/matches/m-1`, an `ACTIVE` match where it is her turn

**WHEN**
* alice clicks the link `Main menu` in the header

**THEN**
* the browser is on `/menu` and the heading `Main menu` is shown
* no request to `/api/matches/m-1` is sent after the click (the match view is unmounted)

---

## INFRA Stories

### GAME-INFRA-015.1: Deployment — shared with IDENTITY-INFRA-001.1

**Parent**: GAME-STORY-015
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers; `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery)

No new container. `MenuPage` ships in the existing `spa` bundle; the existing nginx fallback (`try_files ... /index.html`) serves the new deep link `/menu`, so a reload of `/menu` loads the SPA, whose guard then sends the player to `/login` (the session is in memory only, R-06).

#### SCENARIO 1: The `/menu` deep link is served by the SPA

**Scenario ID**: GAME-INFRA-015.1-S1

**GIVEN**
* both containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `GET http://localhost:80/menu` is requested directly (as on a browser reload)

**THEN**
* the response status is `200 OK` and the body is the SPA's `index.html`, not an nginx `404`

---

### GAME-INFRA-015.2: Data store — not applicable

**Parent**: GAME-STORY-015
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Session token in memory); `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (MatchRepository)

The menu stores nothing; the session stays in memory (IDENTITY-INFRA-004.2). Play vs Computer creates a row in the existing `matches` table through the unchanged `POST /matches` (GAME-INFRA-001.2); no schema change.

---

### GAME-INFRA-015.3: Domain events — not applicable

**Parent**: GAME-STORY-015
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

Navigation raises no domain events; the menu ignores the `events` of the `POST /matches` response (match creation raises none).

---

### GAME-INFRA-015.4: Monitoring — shared with GAME-INFRA-001.4

**Parent**: GAME-STORY-015
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

A match started with Play vs Computer is logged by the API as `match_created` (GAME-INFRA-001.4-S1) and `turn_started`; the SPA adds no logging.

---

### GAME-INFRA-015.5: Docker build and frontend test execution — shared with IDENTITY-INFRA-004.5

**Parent**: GAME-STORY-015
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/09-architecture-decisions.md` — ADR-007; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

No new npm or Python dependency (React Router is already installed, ADR-007); the `spa` image build of IDENTITY-INFRA-004.5 runs the new frontend tests. The backend `kata-tests` image is unchanged.

#### SCENARIO 1: Menu tests pass in the spa image build

**Scenario ID**: GAME-INFRA-015.5-S1

**GIVEN**
* the GAME-STORY-015 Vitest tests exist under `frontend/src/` and the updated tests of IDENTITY-FE-002.1-S1 and IDENTITY-STORY-004-S2 expect `/menu`

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* the `npm test` step lists the GAME-STORY-015 tests and every earlier frontend test as passed and the image is created with exit code 0

---

## BE Stories

None — Play vs Computer uses the existing `POST /matches` (GAME-BE-001.4) with `{ "mode": "PvC" }`, which already creates the match with the computer in the second seat and runs the player's start of turn (§6.4), and the match view is loaded with the existing `GET /matches/{id}` (GAME-BE-011.2).

---

## FE Stories

### GAME-FE-015.1: Routes — guarded `/menu`, `/` by session, `/menu` as default after login

**Parent**: GAME-STORY-015
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (App / Router, Route guard, LoginPage); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Routing and route guard); `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, step 1; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U9, QS-U3

`App.jsx` adds the route `/menu` (rendering `MenuPage`) inside the existing `RequireSession` guard, next to `/matches` and `/matches/:id`, so it gets the App Header and the redirect to `/login` with the requested location kept. The `/` route redirects (with `replace`) to `/menu` when `getToken()` returns a token, otherwise to `/login`. `LoginPage` navigates after a `200` to the location kept by the guard, otherwise to `/menu` (was `/matches`). `/login`, `/register` and (GAME-STORY-016) `/guide` stay outside the guard.

#### SCENARIO 1: `/` with a session redirects to the menu

**Scenario ID**: GAME-FE-015.1-S1

**GIVEN**
* the session holds a token for `alice`

**WHEN**
* `<App>` is rendered at `/`

**THEN**
* the current route is `/menu` and the heading `Main menu` is shown

#### SCENARIO 2: `/` without a session still redirects to login

**Scenario ID**: GAME-FE-015.1-S2

**GIVEN**
* the session holds no token

**WHEN**
* `<App>` is rendered at `/`

**THEN**
* the current route is `/login` and the login form is shown

#### SCENARIO 3: Login without a requested route lands on `/menu`

**Scenario ID**: GAME-FE-015.1-S3

**GIVEN**
* the visitor opened `/login` directly
* `POST /api/auth/login` returns `200 OK` with a token

**WHEN**
* the visitor submits valid credentials

**THEN**
* the current route is `/menu` (not `/matches`)

#### SCENARIO 4: A requested route still wins over the menu

**Scenario ID**: GAME-FE-015.1-S4

**GIVEN**
* the session holds no token and `<App>` was rendered at `/matches/m-1`, so the login form is shown
* `POST /api/auth/login` returns `200 OK` with a token

**WHEN**
* the player submits valid credentials

**THEN**
* the current route is `/matches/m-1` (not `/menu`)

#### SCENARIO 5: `/menu` without a session redirects to login and back

**Scenario ID**: GAME-FE-015.1-S5

**GIVEN**
* the session holds no token

**WHEN**
* `<App>` is rendered at `/menu`, and the player then logs in with valid credentials

**THEN**
* the login form is shown on the first render and `fetch` was not called before the login
* after the login the current route is `/menu`

---

### GAME-FE-015.2: MenuPage with Play vs Computer, Play vs Player, Guide and Log out

**Parent**: GAME-STORY-015
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MenuPage, Dependency rules, Shared UI components + global stylesheet); `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, step 2; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (API client and error mapping, Accessibility and testability); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U9, QS-U6

New page `src/pages/MenuPage.jsx` in the styled page layout of the shared stylesheet (menu styles added to `src/styles.css`, no new dependency). It shows the heading `Main menu` (`<h1>`) and four entries in this order:

| Entry | Element | Action |
|---|---|---|
| `Play vs Computer` | `<button>` | `POST /matches {mode: "PvC"}` through the API client; `201` → navigate to `/matches/{match_id}`. The button is `disabled` while the request is pending, so a double click sends one request. An error shows the API client's message in the `role="alert"` element, the player stays on `/menu` and the button is enabled again; a `401` ends the session (IDENTITY-FE-004.5-S3) |
| `Play vs Player` | link (`<Link to="/matches">`) | Opens the existing create / join page (GAME-FE-001.1, GAME-FE-012.1) |
| `Guide` | link (`<Link to="/guide">`) | Opens the rules guide (GAME-STORY-016) |
| `Log out` | `<button>` | `clearSession()` and navigate to `/login` with `replace` (same behaviour as the header's `Logout`, IDENTITY-FE-004.4) |

The page passes the new match to `MatchPage` only through the URL (§5.4 Dependency rules).

#### SCENARIO 1: The menu shows its four entries

**Scenario ID**: GAME-FE-015.2-S1

**GIVEN**
* the session holds a token for `alice`

**WHEN**
* `<App>` is rendered at `/menu`

**THEN**
* the heading `Main menu` is shown
* the entries are, in this order, the button `Play vs Computer`, the link `Play vs Player` (`href` `/matches`), the link `Guide` (`href` `/guide`) and the button `Log out`
* `fetch` was not called on render

#### SCENARIO 2: Play vs Computer sends one PvC create request

**Scenario ID**: GAME-FE-015.2-S2

**GIVEN**
* alice is on `/menu`
* `POST /api/matches` stays pending until the test resolves it

**WHEN**
* alice clicks `Play vs Computer` twice

**THEN**
* `fetch` was called exactly once, with `POST /api/matches`, header `Authorization: Bearer <token>` and body `{ "mode": "PvC" }`
* while the request is pending the button `Play vs Computer` has the `disabled` attribute

#### SCENARIO 3: A created PvC match opens the match view

**Scenario ID**: GAME-FE-015.2-S3

**GIVEN**
* `POST /api/matches` returns `201 Created` with `match_id` `m-7`

**WHEN**
* the response is received

**THEN**
* the current route is `/matches/m-7`

#### SCENARIO 4: A failed create shows a readable message and stays on the menu

**Scenario ID**: GAME-FE-015.2-S4

**GIVEN**
* `POST /api/matches` returns `500` (or the network request fails)

**WHEN**
* alice clicks `Play vs Computer`

**THEN**
* the alert shows `Something went wrong. Please try again.`
* the current route is still `/menu` and the button `Play vs Computer` is enabled again
* the text `500` is not shown

#### SCENARIO 5: Play vs Player opens the Matches page without a request

**Scenario ID**: GAME-FE-015.2-S5

**GIVEN**
* alice is on `/menu`

**WHEN**
* alice clicks the link `Play vs Player`

**THEN**
* the current route is `/matches` and the button `Create` and the field `Match ID` are shown
* `fetch` was not called

#### SCENARIO 6: Log out clears the session

**Scenario ID**: GAME-FE-015.2-S6

**GIVEN**
* alice is on `/menu` with a session

**WHEN**
* alice clicks `Log out`

**THEN**
* `getToken()` and `getUsername()` return `null`
* the current route is `/login` and no `banner` with `Signed in as` is present

---

### GAME-FE-015.3: App Header — Main menu link

**Parent**: GAME-STORY-015
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (App Header); `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, steps 1 and 6; `docs/architecture/12-glossary.md` — App Header

`AppHeader` gets a link `Main menu` (`<Link to="/menu">`, a real `<a>` element) next to `Signed in as <username>` and the `Logout` button. Because the route guard renders the header above every guarded page, the link appears on `/menu`, `/matches` and `/matches/:id`. Public pages still show no header (IDENTITY-FE-004.4-S3).

#### SCENARIO 1: The header contains the Main menu link on every guarded page

**Scenario ID**: GAME-FE-015.3-S1

**GIVEN**
* the session holds a token and the username `alice`

**WHEN**
* `<App>` is rendered at `/menu`, at `/matches` and at `/matches/m-1` (each separately)

**THEN**
* on each page the `banner` landmark contains a link named `Main menu` with `href` `/menu`, the text `Signed in as alice` and the button `Logout`

#### SCENARIO 2: The Main menu link opens the menu

**Scenario ID**: GAME-FE-015.3-S2

**GIVEN**
* alice is on `/matches`

**WHEN**
* alice clicks the header link `Main menu`

**THEN**
* the current route is `/menu` and the heading `Main menu` is shown
* the session is unchanged (`getToken()` still returns the token)

#### SCENARIO 3: Public pages still have no header link

**Scenario ID**: GAME-FE-015.3-S3

**GIVEN**
* the session holds no token

**WHEN**
* `<App>` is rendered at `/login`, and separately at `/register`

**THEN**
* no link named `Main menu` and no button named `Logout` are present

---

# GAME-STORY-016: Rules Guide

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (GuidePage, Card (card tile) / CardBack, LoginPage, Dependency rules, Shared UI components + global stylesheet); `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, step 3; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Routing and route guard, Accessibility and testability, Visual design, Game board and animations); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U10, QS-U8, QS-T4; `docs/architecture/12-glossary.md` — Guide, Card Tile, Card Back, Reduced Motion
**Pareto**: Supporting

```
AS A visitor or player who does not know the game yet
I WANT an illustrated page that explains every rule of the game — the goal, the deck, the start, a turn, playing cards, Bleeding Out, Overload, Dud, winning and the two game modes — with the same card tiles as on the board
SO THAT I understand what happens in a match before I play, without an account and without reading the kata text
```

> **Scope note:** the guide is a public, static page (`/guide`, outside the route guard): no API request, no session needed. It is linked from the main menu (GAME-STORY-015, entry `Guide`) and from the login page. Its illustrations reuse the shared `Card` and `CardBack` components of GAME-STORY-013 as static images (`role="img"`), so the guide shows exactly the tiles the player later sees on the board. The page depends on GAME-STORY-015 only for the back link target `/menu`. The rule texts describe the behaviour implemented by `TurnEngine`, `ComputerAI` and the match factory (`src/game/`); the guide never states a rule the backend does not enforce.
>
> **Test note:** jsdom does not run CSS animations, so the scenarios check headings, regions, texts, roles and accessible names (QS-T4); the reduced-motion rule is checked by reading the stylesheet in a Vitest test, as in GAME-STORY-013. All scenarios are App-level integration tests (Vitest + React Testing Library, `<App>` in a `MemoryRouter`, `fetch` replaced by a spy that must not be called).

Content of the guide (each row is one `<section>` with an `<h2>` heading, exposed as a `region` named by its heading; the texts are the exact sentences the scenarios check):

| Section heading | Text (exact sentences) | Illustration (shared components) |
|---|---|---|
| `Goal` | `Both players start with 30 health.` `Bring your opponent's health to 0 to win.` | — |
| `Your deck` | `Each player has a deck of 20 cards.` `A card's mana cost is also the damage it deals.` | A list `Deck of 20 cards` with 20 `Card` tiles named `Card, <N> mana` for the costs 0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8 in this order |
| `The start` | `Each player starts with 3 cards in hand and 0 mana slots.` | 3 `CardBack` tiles named `Starting card` |
| `Each turn` | `You get one more mana slot, up to 10.` `Your mana is refilled to your number of mana slots.` `You draw one card from your deck.` | 1 `CardBack` tile named `Drawn card` |
| `Playing cards` | `Play a card by paying its mana cost; it deals that much damage to your opponent.` `Play as many cards as your mana allows, then end your turn.` | 1 `Card` tile named `Card, 3 mana` (its face shows `3 damage`) |
| `Bleeding Out` | `If your deck is empty when you have to draw, you take 1 damage instead.` | 1 empty card slot `role="img"` named `Empty deck` |
| `Overload` | `If you already hold 5 cards, the card you draw is discarded.` | 5 `CardBack` tiles named `Card in hand` and 1 `CardBack` named `Discarded card` |
| `Dud` | `A 0-mana card costs nothing and deals no damage.` | 1 `Card` tile named `Card, 0 mana` (its face shows `0 damage`) |
| `Winning` | `When a player's health drops to 0 or below, the other player wins the match.` | — |
| `Player vs Computer and Player vs Player` | `Player vs Computer: the computer takes its turn right after you end yours and keeps playing the most expensive card it can afford until none is left.` `Player vs Player: create a match and share its match ID, or join a friend's match with its ID.` | — |

> **Change (GAME-STORY-018, GAME-FE-018.3):** when GAME-STORY-018 is implemented, `The start` reads `Each player starts with 3 random cards in hand and 0 mana slots.` and the last sentence of `Each turn` reads `You draw one random card from your deck.`. All other texts and illustrations are unchanged.

> **Change (GAME-STORY-019, GAME-FE-019.4):** sentences in `Your deck`, `The start`, `Each turn`, `Playing cards`, `Dud` and the computer's text change; the new texts are in GAME-FE-019.4. The tests of GAME-FE-016.2-S2 to S6 and GAME-STORY-016-S4 change with them.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: A visitor without an account reads the guide from the login page

**Scenario ID**: GAME-STORY-016-S1

**GIVEN**
* the SPA holds no session and the visitor is on `/login`

**WHEN**
* the visitor clicks the link `Guide`

**THEN**
* the current route is `/guide` (no redirect to `/login`) and the heading `How to play` is shown
* the regions `Goal`, `Your deck`, `The start`, `Each turn`, `Playing cards`, `Bleeding Out`, `Overload`, `Dud`, `Winning` and `Player vs Computer and Player vs Player` are shown in this order (QS-U10)
* `fetch` was not called
* the link `Back to login` is shown

---

### SCENARIO 2: The deck section shows the 20 kata cards as card tiles

**Scenario ID**: GAME-STORY-016-S2

**GIVEN**
* the visitor is on `/guide`

**WHEN**
* the visitor reads the section `Your deck`

**THEN**
* the list `Deck of 20 cards` contains exactly 20 images, named `Card, 0 mana`, `Card, 0 mana`, `Card, 1 mana`, `Card, 1 mana`, `Card, 2 mana`, `Card, 2 mana`, `Card, 2 mana`, `Card, 3 mana`, `Card, 3 mana`, `Card, 3 mana`, `Card, 3 mana`, `Card, 4 mana`, `Card, 4 mana`, `Card, 4 mana`, `Card, 5 mana`, `Card, 5 mana`, `Card, 6 mana`, `Card, 6 mana`, `Card, 7 mana`, `Card, 8 mana` in this order
* each tile shows its damage on the face (e.g. the `Card, 8 mana` tile contains `8 damage`)

---

### SCENARIO 3: A signed-in player opens the guide from the menu and returns

**Scenario ID**: GAME-STORY-016-S3

**GIVEN**
* alice is signed in and on `/menu`

**WHEN**
* alice clicks the menu link `Guide`, then the link `Back to main menu`

**THEN**
* after the first click the heading `How to play` is shown, without a `Logout` button (the guide is outside the guard) and without a `fetch` call
* after the second click the current route is `/menu` and the heading `Main menu` is shown
* the session is unchanged (`getToken()` still returns the token)

---

### SCENARIO 4: The special rules are explained with illustrations

**Scenario ID**: GAME-STORY-016-S4

**GIVEN**
* the visitor is on `/guide`

**WHEN**
* the visitor reads the sections `Bleeding Out`, `Overload` and `Dud`

**THEN**
* `Bleeding Out` contains `If your deck is empty when you have to draw, you take 1 damage instead.` and the image `Empty deck`
* `Overload` contains `If you already hold 5 cards, the card you draw is discarded.`, five images `Card in hand` and one image `Discarded card`
* `Dud` contains `A 0-mana card costs nothing and deals no damage.` and the image `Card, 0 mana` showing `0 damage`

---

### SCENARIO 5: With reduced motion the same guide is shown

**Scenario ID**: GAME-STORY-016-S5

**GIVEN**
* `window.matchMedia('(prefers-reduced-motion: reduce)')` matches

**WHEN**
* the visitor opens `/guide`

**THEN**
* the same headings, regions, texts and images as in GAME-STORY-016-S1 and S2 are shown (QS-U8)
* the global stylesheet's `@media (prefers-reduced-motion: reduce)` block sets `animation: none` and `transition: none` for the guide's animated elements (`.guide` and its card tiles)

---

## INFRA Stories

### GAME-INFRA-016.1: Deployment — shared with IDENTITY-INFRA-001.1

**Parent**: GAME-STORY-016
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers; `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery)

No new container. `GuidePage` and its styles ship in the existing `spa` bundle; the guide has no images or fonts of its own (the card tiles are CSS), so no new static asset is served. The nginx fallback serves the deep link `/guide`.

#### SCENARIO 1: The `/guide` deep link is served by the SPA

**Scenario ID**: GAME-INFRA-016.1-S1

**GIVEN**
* both containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `GET http://localhost:80/guide` is requested directly (as on a browser reload)

**THEN**
* the response status is `200 OK` and the body is the SPA's `index.html`, not an nginx `404`

---

### GAME-INFRA-016.2: Data store — not applicable

**Parent**: GAME-STORY-016
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (GuidePage, Dependency rules)

The guide is static content in the bundle; it reads no data from the API, the browser storage or the session (except `getToken()` to choose the back link) and no table changes.

---

### GAME-INFRA-016.3: Domain events — not applicable

**Parent**: GAME-STORY-016
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

The guide describes the rules behind the events (Bleeding Out, Overload, Dud) in text, but it receives and raises no events.

---

### GAME-INFRA-016.4: Monitoring — not applicable

**Parent**: GAME-STORY-016
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

The guide sends no request, so nothing is logged by the API; the SPA adds no logging.

---

### GAME-INFRA-016.5: Docker build and frontend test execution — shared with IDENTITY-INFRA-004.5

**Parent**: GAME-STORY-016
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/09-architecture-decisions.md` — ADR-007; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

No UI framework, icon set, image or animation library is added (ADR-007); `package.json` keeps its current dependencies.

#### SCENARIO 1: Guide tests pass in the spa image build without new dependencies

**Scenario ID**: GAME-INFRA-016.5-S1

**GIVEN**
* the GAME-STORY-016 Vitest tests exist under `frontend/src/`
* `package.json` lists only `react`, `react-dom` and `react-router-dom` as runtime dependencies

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* the `npm test` step lists the GAME-STORY-016 tests as passed and the image is created with exit code 0

---

## BE Stories

None — the guide is static and calls no endpoint (QS-U10: `fetch` is not called).

---

## FE Stories

### GAME-FE-016.1: Public `/guide` route, GuidePage frame and links

**Parent**: GAME-STORY-016
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (App / Router, GuidePage, LoginPage, Dependency rules); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Routing and route guard); `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, step 3; §6.5 Frontend: From Login to Game Over (React SPA), step 2; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U10

`App.jsx` adds the route `/guide` (rendering `GuidePage`) outside the `RequireSession` guard, so it renders with and without a session and without the App Header. New page `src/pages/GuidePage.jsx` with the heading `How to play` (`<h1>`) above the sections of GAME-FE-016.2. It imports neither the API client nor anything that sends a request; it reads `getToken()` only to choose its back link: with a token the link `Back to main menu` (`/menu`), otherwise the link `Back to login` (`/login`). `LoginPage` gets a link `Guide` to `/guide` below the existing `Register` link (IDENTITY-FE-004.2 keeps passing).

#### SCENARIO 1: `/guide` renders without a session and without a request

**Scenario ID**: GAME-FE-016.1-S1

**GIVEN**
* the session holds no token and `fetch` is a spy

**WHEN**
* `<App>` is rendered at `/guide`

**THEN**
* the heading `How to play` is shown and the current route is still `/guide`
* `fetch` was not called
* no button named `Logout` is present

#### SCENARIO 2: The back link depends on the session

**Scenario ID**: GAME-FE-016.1-S2

**GIVEN**
* the session holds no token in the first case and a token for `alice` in the second case

**WHEN**
* `<App>` is rendered at `/guide`

**THEN**
* without a token the link `Back to login` with `href` `/login` is shown and no link `Back to main menu`
* with a token the link `Back to main menu` with `href` `/menu` is shown and no link `Back to login`

#### SCENARIO 3: The login page links to the guide

**Scenario ID**: GAME-FE-016.1-S3

**GIVEN**
* the visitor is on `/login`

**WHEN**
* the visitor clicks the link `Guide`

**THEN**
* the heading `How to play` is shown
* the links `Register` (IDENTITY-FE-004.2-S1) and `Guide` are both present on the login page before the click

---

### GAME-FE-016.2: Rule sections with card-tile illustrations

**Parent**: GAME-STORY-016
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (GuidePage, Card (card tile) / CardBack); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Accessibility and testability, Visual design); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U10, QS-T4; `docs/architecture/12-glossary.md` — Guide, Card Tile, Card Back

`GuidePage` renders the ten sections of the content table above in that order, each a `<section aria-labelledby>` with an `<h2>`, so tests find it as a `region` by name. The illustrations use the shared `Card` component without `onClick` (it then renders a static `role="img"` with the given accessible name and shows `<N> damage` on its face) and `CardBack` with a label; the deck tiles are items of a `<ul aria-label="Deck of 20 cards">`. The only new illustration element is the `Empty deck` slot (`role="img"`, a dashed card outline). No card value is hard-coded twice: the deck section maps the kata's 20 mana costs (0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8) to tiles.

#### SCENARIO 1: All ten sections are present in order

**Scenario ID**: GAME-FE-016.2-S1

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the regions of the page are queried by role

**THEN**
* the regions are `Goal`, `Your deck`, `The start`, `Each turn`, `Playing cards`, `Bleeding Out`, `Overload`, `Dud`, `Winning`, `Player vs Computer and Player vs Player`, in this order, each with an `<h2>` of the same name

#### SCENARIO 2: Goal, start and turn texts state the numbers of the kata

**Scenario ID**: GAME-FE-016.2-S2

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the sections `Goal`, `The start` and `Each turn` are read

**THEN**
* `Goal` contains `Both players start with 30 health.` and `Bring your opponent's health to 0 to win.`
* `The start` contains `Each player starts with 3 cards in hand and 0 mana slots.` and exactly 3 images named `Starting card`
* `Each turn` contains `You get one more mana slot, up to 10.`, `Your mana is refilled to your number of mana slots.`, `You draw one card from your deck.` and one image `Drawn card`

> **Change (GAME-STORY-018, GAME-FE-018.3):** when GAME-STORY-018 is implemented, the expected sentences are `Each player starts with 3 random cards in hand and 0 mana slots.` and `You draw one random card from your deck.`. The test of this scenario is updated in the same commit.

#### SCENARIO 3: The deck list has the 20 kata mana costs

**Scenario ID**: GAME-FE-016.2-S3

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the list `Deck of 20 cards` is read

**THEN**
* it has 20 list items; their images are named `Card, <N> mana` with N = 0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8 in this order
* the section contains `Each player has a deck of 20 cards.` and `A card's mana cost is also the damage it deals.`

#### SCENARIO 4: Playing cards and winning are explained

**Scenario ID**: GAME-FE-016.2-S4

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the sections `Playing cards` and `Winning` are read

**THEN**
* `Playing cards` contains `Play a card by paying its mana cost; it deals that much damage to your opponent.`, `Play as many cards as your mana allows, then end your turn.` and the image `Card, 3 mana` containing `3 damage`
* `Winning` contains `When a player's health drops to 0 or below, the other player wins the match.`

#### SCENARIO 5: Bleeding Out, Overload and Dud have their illustrations

**Scenario ID**: GAME-FE-016.2-S5

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the sections `Bleeding Out`, `Overload` and `Dud` are read

**THEN**
* `Bleeding Out` contains its sentence from the content table and one image `Empty deck`
* `Overload` contains its sentence, exactly 5 images `Card in hand` and 1 image `Discarded card`
* `Dud` contains its sentence and one image `Card, 0 mana` containing `0 damage`
* no element in the guide is a button (the tiles are images, not playable cards)

#### SCENARIO 6: The two game modes are described

**Scenario ID**: GAME-FE-016.2-S6

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the section `Player vs Computer and Player vs Player` is read

**THEN**
* it contains `Player vs Computer: the computer takes its turn right after you end yours and keeps playing the most expensive card it can afford until none is left.`
* it contains `Player vs Player: create a match and share its match ID, or join a friend's match with its ID.`

---

### GAME-FE-016.3: Guide layout, styles and reduced motion

**Parent**: GAME-STORY-016
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Shared UI components + global stylesheet); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Visual design, Game board and animations); `docs/architecture/09-architecture-decisions.md` — ADR-007; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U8

The guide layout lives in the global stylesheet `src/styles.css` under the class `guide` and uses only the existing `:root` tokens (colours, spacing, radius) and the existing card classes (`card`, `card--face`, `card--back`), so the illustrations look exactly like the board's tiles. Sections are laid out as cards on a table (a step number or rule badge per section, the deck as a fanned row of tiles that wraps on narrow screens). A light entrance animation (the deck tiles are dealt one after another with `@keyframes guide-deal`) is allowed; it is switched off under `@media (prefers-reduced-motion: reduce)` and the content is complete without it.

#### SCENARIO 1: The guide styles use the shared tokens and card classes

**Scenario ID**: GAME-FE-016.3-S1

**GIVEN**
* the global stylesheet `src/styles.css`

**WHEN**
* a Vitest test reads the file

**THEN**
* it contains rules for the class `guide`
* the `guide` rules use `var(--...)` tokens declared on `:root` and declare no new colour literal outside `:root`

#### SCENARIO 2: Reduced motion switches the guide animation off

**Scenario ID**: GAME-FE-016.3-S2

**GIVEN**
* the global stylesheet `src/styles.css`

**WHEN**
* a Vitest test reads its `@media (prefers-reduced-motion: reduce)` block

**THEN**
* the block sets `animation: none` and `transition: none` for `.guide` and its card tiles (in addition to the board rules of GAME-FE-013.1)

#### SCENARIO 3: The illustrations are the shared card tiles

**Scenario ID**: GAME-FE-016.3-S3

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the image `Card, 3 mana` in `Playing cards` and the image `Drawn card` in `Each turn` are inspected

**THEN**
* `Card, 3 mana` is rendered by the shared `Card` component (it shows `3 damage` and has the same accessible structure as the play-area cards of GAME-STORY-013)
* `Drawn card` is rendered by the shared `CardBack` component and shows no mana value

---

# GAME-STORY-017: Rematch

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Rematch flow, Match, MatchService, MatchRepository, Match Blueprint, Match view (response body)); §5.4 Level 2 — React SPA (White-Box) (MatchPage — game-over actions, API client); `docs/architecture/09-architecture-decisions.md` — ADR-009; `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, steps 4–6 and error paths; `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authentication and Authorisation (Authorisation within a match); §8.2 Error Handling (HTTP status code mapping); §8.6 Frontend Concepts (React SPA) (Polling, API client and error mapping); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C8, QS-C9, QS-C10, QS-S7, QS-U11; `docs/architecture/12-glossary.md` — Rematch, rematch_id, Game-Over Banner
**Pareto**: Supporting

```
AS A player whose match has just ended
I WANT to start a new game against the same opponent with one click — against the computer at once, and in Player vs Player in the same new match as my opponent — or go back to the main menu
SO THAT I can keep playing without creating and sharing a new match ID
```

> **Scope note:** today a finished match is a dead end: the game-over banner (GAME-STORY-014) disables every control and the player has to go back through the header. ADR-009 chooses a rematch as a **new match linked from the finished one**: `POST /matches/{id}/rematch` creates a match with the same mode and the same two players already seated (the requester first and active) and stores its ID as `rematch_id` on the finished match; asking again returns the linked match (`200`), so both PvP players meet in it without a join step. The finished match is not changed except for the link. This story adds the backend (GAME-BE-017.1 to 017.4) and the game-over actions **Rematch** / **Join rematch** and **Main menu** in the match view (GAME-FE-017.1 to 017.3). It depends on GAME-STORY-014 (`winner_id`, banner) and GAME-STORY-015 (`/menu`).
>
> **Test note:** GAME-STORY-017-S1 to S4 are API-level pytest E2E tests in `tests/e2e/` (real Flask app, real Identity and Game services, temporary SQLite database, no mocks; finished matches are prepared through the real `MatchRepository` as in `tests/e2e/test_match_outcome_e2e.py`). GAME-STORY-017-S5 to S7 are App-level integration tests (Vitest + React Testing Library, `<App>` in a `MemoryRouter`, fake timers for polling, `fetch` stubbed with `_match_view` responses that include `winner_id` and `rematch_id`).

## Acceptance Criteria (end-to-end)

### SCENARIO 1: A PvC rematch starts a new game against the computer (API)

**Scenario ID**: GAME-STORY-017-S1

**GIVEN**
* alice is registered and logged in and holds a valid JWT
* alice's PvC match `m-1` is `FINISHED` with `winner_id` = `computer` and has no `rematch_id`

**WHEN**
* alice submits `POST /matches/m-1/rematch` without a body

**THEN**
* the response status is `201 Created` and the body is the match view of a new match `m-2` (`match_id` ≠ `m-1`) with `mode` = `PvC`, `status` = `ACTIVE`, `phase` = `PLAY`, `active_player_id` = alice, `winner_id` = `null`, `rematch_id` = `null` and `events` = `[]`
* in `m-2` alice has `health` 30, `mana_slots` 1, `mana` 1, 4 cards in `hand` and `deck_size` 16; the `computer` has `health` 30, `mana_slots` 0, `hand_size` 3 and `deck_size` 17 (QS-C8)
* a following `GET /matches/m-1` returns `status` = `FINISHED`, `winner_id` = `computer`, unchanged players and `rematch_id` = `m-2`

---

### SCENARIO 2: Both PvP players end up in the same rematch (API)

**Scenario ID**: GAME-STORY-017-S2

**GIVEN**
* alice and bob are registered and logged in and played the PvP match `m-1`, which is `FINISHED` with `winner_id` = alice and no `rematch_id`
* the `matches` table holds N rows

**WHEN**
* bob submits `POST /matches/m-1/rematch`
* then alice submits `POST /matches/m-1/rematch`

**THEN**
* bob's response is `201 Created` with a new match `m-2` where bob sits in the first seat and is the active player in `PLAY` phase and alice sits in the second seat (no join step)
* alice's response is `200 OK` with the same `match_id` `m-2`, built for alice (her `hand` is present, bob's is reduced to `hand_size`) (QS-C9)
* the `matches` table holds N + 1 rows
* `GET /matches/m-1` returns `rematch_id` = `m-2` for both players, and a third `POST /matches/m-1/rematch` by bob returns `200` with `m-2` again

---

### SCENARIO 3: A rematch of a match that is still running is rejected (API)

**Scenario ID**: GAME-STORY-017-S3

**GIVEN**
* alice and bob play the PvP match `m-1`, which is still `ACTIVE`
* the `matches` table holds N rows

**WHEN**
* alice submits `POST /matches/m-1/rematch`

**THEN**
* the response status is `409 Conflict` and the body matches `{ "error": { "code": "MATCH_NOT_FINISHED", ... } }` (QS-C10)
* the `matches` table still holds N rows and `GET /matches/m-1` returns `rematch_id` = `null` and the unchanged state

---

### SCENARIO 4: A non-participant gets 403 whatever the match status (API)

**Scenario ID**: GAME-STORY-017-S4

**GIVEN**
* alice and bob have the `FINISHED` PvP match `m-1` and the `ACTIVE` PvP match `m-3`
* charlie is registered and logged in but plays in neither match
* no match exists with id `unknown-id`

**WHEN**
* charlie submits `POST /matches/m-1/rematch`, `POST /matches/m-3/rematch` and `POST /matches/unknown-id/rematch`

**THEN**
* both `m-1` and `m-3` answer `403 Forbidden` with code `NOT_PARTICIPANT` (the status check is not reached, so the response does not reveal whether the match is finished, QS-S7)
* `unknown-id` answers `404 Not Found` with code `MATCH_NOT_FOUND`
* no match row is created and `m-1` still has `rematch_id` = `null`

---

### SCENARIO 5: Rematch against the computer from the game-over banner

**Scenario ID**: GAME-STORY-017-S5

**GIVEN**
* alice is signed in and on `/matches/m-1`, a PvC match that is `FINISHED` with `winner_id` = alice (banner `You won`)
* `POST /api/matches/m-1/rematch` returns `201 Created` with the PvC match view of `m-2`, where alice is active in `PLAY` phase with `health` 30
* `GET /api/matches/m-2` returns the same state

**WHEN**
* alice clicks `Rematch`

**THEN**
* exactly one `POST /api/matches/m-1/rematch` was sent
* the current route is `/matches/m-2`, the view shows `Your turn` and `Health: 30`, and neither the banner `You won` nor the button `Rematch` is shown

---

### SCENARIO 6: The PvP opponent sees the rematch and joins it

**Scenario ID**: GAME-STORY-017-S6

**GIVEN**
* bob is signed in and on `/matches/m-1`, a PvP match that is `FINISHED` with `winner_id` = alice and `rematch_id` = `null` (banner `You lost`)
* alice has meanwhile requested the rematch `m-2`, so the next `GET /api/matches/m-1` returns `rematch_id` = `m-2`
* `POST /api/matches/m-1/rematch` returns `200 OK` with the match view of `m-2` for bob, where alice is the active player; `GET /api/matches/m-2` returns the same state

**WHEN**
* the 5-second rematch poll interval elapses (fake timers)
* bob clicks `Join rematch`

**THEN**
* after the poll the text `Your opponent wants a rematch` and the button `Join rematch` are shown, and no button named `Rematch`
* after further 5-second intervals no further `GET /api/matches/m-1` is sent (polling stopped, QS-U11)
* after the click the current route is `/matches/m-2` and the view shows `Opponent's turn`

---

### SCENARIO 7: Main menu leaves the finished match

**Scenario ID**: GAME-STORY-017-S7

**GIVEN**
* alice is signed in and on `/matches/m-1`, a finished PvP match with `rematch_id` = `null`, so the view polls every 5 s

**WHEN**
* alice clicks the button `Main menu` under the banner

**THEN**
* the current route is `/menu` and the heading `Main menu` is shown
* no request was sent by the click, and after further 5-second intervals no `GET /api/matches/m-1` is sent

---

## INFRA Stories

### GAME-INFRA-017.1: Deployment — shared with IDENTITY-INFRA-001.1

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

No new container. The new route `POST /matches/{id}/rematch` is part of the existing `api` container and reached by the SPA through the existing nginx proxy (`/api/` → `http://api:5000/`).

#### SCENARIO 1: The rematch route is reachable through the proxy

**Scenario ID**: GAME-INFRA-017.1-S1

**GIVEN**
* both containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `POST http://localhost:80/api/matches/unknown-id/rematch` is sent without a JWT

**THEN**
* the response status is `401 Unauthorized` with the §8.2 envelope from the Flask API (the route exists behind the proxy; not an nginx `404` or `405`)

---

### GAME-INFRA-017.2: Data store — `rematch_id` in the stored aggregate, no migration

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/09-architecture-decisions.md` — ADR-009 (Consequences); `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (MatchRepository); `docs/architecture/02-constraints.md` — CV-05 Explicit migrations

`rematch_id` is stored inside the JSON of `matches.state`, like `winner_id`; there is **no new SQL column** and **no data migration**: rows written before this change have no `rematch_id`, which loads as `null`, the correct value for every existing match (GAME-BE-017.1-S3). The conditional link of GAME-BE-017.2 uses SQLite's `json_extract(state, '$.rematch_id') IS NULL` inside one transaction, so the SQLite build of the images must include the JSON functions.

#### SCENARIO 1: The JSON condition works in the kata-tests image

**Scenario ID**: GAME-INFRA-017.2-S1

**GIVEN**
* the `kata-tests` image (GAME-INFRA-004.5) has been built with the GAME-BE-017.2 tests

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the GAME-BE-017.2 tests, which run `json_extract` against a real SQLite database, pass and the container exits with code 0

#### SCENARIO 2: Existing migrations leave the rows unchanged

**Scenario ID**: GAME-INFRA-017.2-S2

**GIVEN**
* a database with `FINISHED` and `ACTIVE` rows written before this change (no `rematch_id` key)

**WHEN**
* `run_migrations(connection)` of `src/game/migrations.py` is executed (container start)

**THEN**
* no row's `state` gains or loses a `rematch_id` key and the schema of `matches` is unchanged (`match_id`, `state`)

---

### GAME-INFRA-017.3: Domain events — not applicable

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; `docs/architecture/09-architecture-decisions.md` — ADR-009

§8.5 defines no rematch event and ADR-009 adds none. The start of turn of the new match runs on fresh decks and hands, so it raises no `BleedingOut` or `CardDiscarded`; the rematch response therefore has `events` = `[]` (GAME-STORY-017-S1).

---

### GAME-INFRA-017.4: Monitoring — rematch logging

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 logs match lifecycle events at `INFO` and requests out of sequence at `WARNING`. A created rematch is logged as `rematch_created` with the finished `match_id`, the new `rematch_id` and the `mode`, followed by the existing `turn_started`; a rejected rematch of a running match is logged as `match_not_finished` at `WARNING` without a stack trace. JWT tokens are never written to the log.

#### SCENARIO 1: A created rematch emits an INFO log line

**Scenario ID**: GAME-INFRA-017.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a `POST /matches/{id}/rematch` request is answered with `201`

**THEN**
* stdout contains a JSON log line at level `INFO` with the event `rematch_created`, the finished `match_id`, the `rematch_id` and the `mode`
* a `200` answer (rematch already linked) adds no `rematch_created` line
* no log line contains the JWT

#### SCENARIO 2: A rejected rematch emits a WARNING without a stack trace

**Scenario ID**: GAME-INFRA-017.4-S2

**GIVEN**
* the `api` container is running

**WHEN**
* a `POST /matches/{id}/rematch` request for an `ACTIVE` match is answered with `409 MATCH_NOT_FINISHED`

**THEN**
* stdout contains a JSON log line at level `WARNING` with the event `match_not_finished` and the `match_id`, and no stack trace

---

### GAME-INFRA-017.5: Docker build and test execution — shared with GAME-INFRA-004.5 and IDENTITY-INFRA-004.5

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

No new npm or Python dependency; the `kata-tests` image of GAME-INFRA-004.5 runs the new backend tests and the `spa` image build of IDENTITY-INFRA-004.5 runs the new frontend tests.

#### SCENARIO 1: Rematch backend tests pass inside the kata-tests container

**Scenario ID**: GAME-INFRA-017.5-S1

**GIVEN**
* the `kata-tests` image has been built with the GAME-BE-017.1 to GAME-BE-017.4 tests and the `tests/e2e/` tests for GAME-STORY-017-S1 to S4

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists these tests and every earlier backend test as passed

#### SCENARIO 2: Rematch frontend tests pass in the spa image build

**Scenario ID**: GAME-INFRA-017.5-S2

**GIVEN**
* the GAME-STORY-017 Vitest tests exist under `frontend/src/`

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* the `npm test` step lists the GAME-STORY-017 tests as passed and the image is created with exit code 0

---

## BE Stories

### GAME-BE-017.1: `rematch_id` on the Match aggregate, in storage and in the match view

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Match, MatchRepository, Match view (response body)); `docs/architecture/09-architecture-decisions.md` — ADR-009; `docs/architecture/12-glossary.md` — rematch_id

Add `rematch_id: str | None = None` to the `Match` aggregate; every new match (`new_match`, and therefore every rematch) starts with `None`. Only `MatchRepository.link_rematch` (GAME-BE-017.2) ever sets it, and only on a `FINISHED` match. `MatchRepository.save` stores it in the JSON `state`; `load` treats a missing `rematch_id` as `None` (no data migration, ADR-009). `_match_view` includes `rematch_id` in the response of every match endpoint (`POST /matches`, `GET /matches/{id}`, `POST /matches/{id}/join`, `POST /matches/{id}/cards`, `POST /matches/{id}/end-turn`, `POST /matches/{id}/rematch`). Existing scenarios keep passing; responses only gain the field.

#### SCENARIO 1: A new match has no rematch

**Scenario ID**: GAME-BE-017.1-S1

**GIVEN**
* the match factory

**WHEN**
* `new_match(alice_id, "PvP")` and `new_match(alice_id, "PvC")` are called

**THEN**
* both matches have `rematch_id=None`

#### SCENARIO 2: The repository round-trips `rematch_id`

**Scenario ID**: GAME-BE-017.1-S2

**GIVEN**
* a `FINISHED` match with `winner_id=alice_id` and `rematch_id="m-2"`

**WHEN**
* `MatchRepository.save(match)` and then `MatchRepository.load(match_id)` are called

**THEN**
* the loaded match has `rematch_id="m-2"`, `status="FINISHED"` and `winner_id=alice_id`
* the stored JSON in `matches.state` contains `"rematch_id": "m-2"`

#### SCENARIO 3: Loading a row without `rematch_id` yields `None`

**Scenario ID**: GAME-BE-017.1-S3

**GIVEN**
* a `matches` row whose `state` JSON was written before this change and has no `rematch_id` key (one `FINISHED`, one `ACTIVE`)

**WHEN**
* `MatchRepository.load(match_id)` is called for each

**THEN**
* no error is raised and both loaded matches have `rematch_id=None`

#### SCENARIO 4: Every match response contains `rematch_id`

**Scenario ID**: GAME-BE-017.1-S4

**GIVEN**
* the Flask test client holds a valid JWT for alice
* `MatchService.get_match` returns a `FINISHED` match with `rematch_id="m-2"`, and `MatchService.play_card` returns an `ACTIVE` match

**WHEN**
* `GET /matches/m-1` and `POST /matches/m-3/cards` are called

**THEN**
* the `GET` response contains `"rematch_id": "m-2"`
* the `POST` response contains `"rematch_id": null`

---

### GAME-BE-017.2: `MatchRepository.link_rematch` — insert and link in one conditional transaction

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Rematch flow, step 7; MatchRepository); `docs/architecture/09-architecture-decisions.md` — ADR-009 (Decision, Consequences); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C9

New method `MatchRepository.link_rematch(finished_match_id, rematch: Match) -> str`. In **one SQLite transaction** it sets `rematch_id` on the finished row **only if** `json_extract(state, '$.rematch_id') IS NULL` (a missing key counts as `NULL`) and inserts the new match row. If the conditional update changed a row, the transaction is committed and `rematch.match_id` is returned. If it changed no row (another request linked a rematch first), the transaction is rolled back — the new match is **not** inserted — and the stored `rematch_id` is returned. Any error inside the transaction rolls back both writes. The finished row's other fields are not rewritten.

#### SCENARIO 1: Linking an unlinked finished match inserts the rematch and sets the link

**Scenario ID**: GAME-BE-017.2-S1

**GIVEN**
* a saved `FINISHED` match `m-1` with `rematch_id=None` in a real SQLite database
* a new, unsaved match `m-2`

**WHEN**
* `link_rematch("m-1", m-2)` is called

**THEN**
* it returns `"m-2"`
* `load("m-2")` returns the new match and `load("m-1")` has `rematch_id="m-2"` with unchanged `status`, `players` and `winner_id`

#### SCENARIO 2: A finished match linked meanwhile keeps its link and no row is added

**Scenario ID**: GAME-BE-017.2-S2

**GIVEN**
* `m-1` is stored with `rematch_id="m-2"` (the caller's loaded copy is stale)
* the `matches` table holds N rows
* a new, unsaved match `m-9`

**WHEN**
* `link_rematch("m-1", m-9)` is called

**THEN**
* it returns `"m-2"`
* the table still holds N rows, `load("m-9")` raises `MatchNotFoundError`, and `m-1` still has `rematch_id="m-2"` (the link never changes once set, QS-C9)

#### SCENARIO 3: A row without the `rematch_id` key can be linked

**Scenario ID**: GAME-BE-017.2-S3

**GIVEN**
* a `FINISHED` row `m-1` whose `state` JSON has no `rematch_id` key (written before this change)

**WHEN**
* `link_rematch("m-1", m-2)` is called

**THEN**
* it returns `"m-2"` and `load("m-1")` has `rematch_id="m-2"`

#### SCENARIO 4: A failing insert rolls back the link

**Scenario ID**: GAME-BE-017.2-S4

**GIVEN**
* a saved `FINISHED` match `m-1` with `rematch_id=None`
* a match whose `match_id` already exists in the table, so its insert fails with `sqlite3.IntegrityError`

**WHEN**
* `link_rematch("m-1", that_match)` is called

**THEN**
* the error is raised
* `load("m-1")` still has `rematch_id=None` (both writes rolled back)

---

### GAME-BE-017.3: `MatchService.rematch` — checks, new match with both players seated, idempotency

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Rematch flow, steps 2–6; MatchService; Turn execution flow); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authentication and Authorisation (Authorisation within a match); `docs/architecture/09-architecture-decisions.md` — ADR-009; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C8, QS-C9, QS-C10, QS-S7

Add a domain exception `MatchNotFinishedError`. `MatchService.rematch(match_id, player_id) -> tuple[Match, bool]` returns the rematch and whether it was created by this call. Check order (§5.3 Rematch flow): load the match (unknown → `MatchNotFoundError`); requester not a participant → `NotParticipantError`, before any status check (QS-S7); status not `FINISHED` → `MatchNotFinishedError` (nothing created, nothing saved); `rematch_id` already set → load and return that match unchanged with `created=False`. Otherwise build the new match from the existing building blocks: `new_match(player_id, match.mode)` (requester in the first seat and active; fresh decks, opening hands, health and mana), in PvP `seat_second_player(new, opponent_id)` with the other participant (in PvC the computer already sits in the second seat), then `TurnEngine.begin_turn` for the requester, so the new match is `ACTIVE` in `PLAY` phase. Store it with `MatchRepository.link_rematch(match_id, new)`; if the returned ID is the new match's ID, return `(new, True)`, otherwise (lost race) load and return the linked match with `False`. The finished match's `status`, players and `winner_id` are never changed.

> **Change (GAME-STORY-018, GAME-BE-018.1):** GAME-STORY-018 is implemented first, so `rematch` passes the service's `shuffle` to `new_match`, as `create_match` does. The decks of a rematch are shuffled too; the scenarios below check only numbers of cards and stay the same.

> **Change (GAME-STORY-019, GAME-BE-019.4):** the requester still takes the first seat, but the starting player is chosen at random. The tests inject the first seat, so the expectations below stay.

#### SCENARIO 1: An unknown match raises `MatchNotFoundError`

**Scenario ID**: GAME-BE-017.3-S1

**GIVEN**
* no match exists with id `unknown-id`

**WHEN**
* `MatchService.rematch("unknown-id", alice_id)` is called

**THEN**
* `MatchNotFoundError` is raised and `link_rematch` is not called

#### SCENARIO 2: A non-participant is rejected before the status check

**Scenario ID**: GAME-BE-017.3-S2

**GIVEN**
* a saved `FINISHED` match and a saved `ACTIVE` match, both between alice and bob

**WHEN**
* `MatchService.rematch(match_id, charlie_id)` is called for each

**THEN**
* `NotParticipantError` is raised in both cases (not `MatchNotFinishedError` for the active one)
* `link_rematch` and `save` are not called

#### SCENARIO 3: A running match raises `MatchNotFinishedError`

**Scenario ID**: GAME-BE-017.3-S3

**GIVEN**
* a saved `ACTIVE` PvP match between alice and bob

**WHEN**
* `MatchService.rematch(match_id, alice_id)` is called

**THEN**
* `MatchNotFinishedError` is raised
* `link_rematch` and `save` are not called; the stored match is unchanged

#### SCENARIO 4: A PvC rematch seats the requester first and the computer second

**Scenario ID**: GAME-BE-017.3-S4

**GIVEN**
* a saved `FINISHED` PvC match `m-1` of alice with `winner_id="computer"` and `rematch_id=None`

**WHEN**
* `MatchService.rematch("m-1", alice_id)` is called

**THEN**
* it returns `(new_match, True)` where `new_match.match_id` ≠ `"m-1"`, `mode="PvC"`, `status="ACTIVE"`, `phase="PLAY"`, `active_player_id=alice_id`, `winner_id=None`, `rematch_id=None`
* the first seat is alice with `health=30`, `mana_slots=1`, `mana=1`, 4 cards in hand and 16 in the deck; the second seat is `computer` with `health=30`, `mana_slots=0`, 3 cards in hand and 17 in the deck (QS-C8)
* `link_rematch` was called once with `"m-1"` and the new match

#### SCENARIO 5: A PvP rematch seats the requester first, even if they sat second before

**Scenario ID**: GAME-BE-017.3-S5

**GIVEN**
* a saved `FINISHED` PvP match created by alice (first seat) and joined by bob (second seat), with `rematch_id=None`

**WHEN**
* `MatchService.rematch(match_id, bob_id)` is called

**THEN**
* the new match has `mode="PvP"`, bob in the first seat as `active_player_id` with `mana_slots=1` and 4 cards in hand, and alice in the second seat with `mana_slots=0` and 3 cards in hand
* `created` is `True`

#### SCENARIO 6: An already linked rematch is returned unchanged

**Scenario ID**: GAME-BE-017.3-S6

**GIVEN**
* a saved `FINISHED` PvP match `m-1` with `rematch_id="m-2"` and the saved match `m-2`

**WHEN**
* `MatchService.rematch("m-1", alice_id)` is called

**THEN**
* it returns `(m-2 as loaded, False)`
* `link_rematch` and `save` are not called, so no new match is created and `m-2` is unchanged

#### SCENARIO 7: A lost race returns the rematch created by the other request

**Scenario ID**: GAME-BE-017.3-S7

**GIVEN**
* `m-1` was loaded with `rematch_id=None`, but `link_rematch` returns `"m-2"` because another request linked `m-2` first

**WHEN**
* `MatchService.rematch("m-1", alice_id)` completes

**THEN**
* it returns the loaded match `m-2` with `created=False`
* the match built by this call is not stored

#### SCENARIO 8: The finished match keeps its outcome

**Scenario ID**: GAME-BE-017.3-S8

**GIVEN**
* a saved `FINISHED` PvP match `m-1` with `winner_id=alice_id`, bob's `health=-2` and `rematch_id=None`

**WHEN**
* `MatchService.rematch("m-1", bob_id)` is called and `m-1` is loaded again

**THEN**
* `m-1` has the same `status`, `phase`, `active_player_id`, players and `winner_id` as before; only `rematch_id` is now the new match's ID

---

### GAME-BE-017.4: `Match Blueprint` — `POST /matches/{id}/rematch` endpoint

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Match Blueprint, Rematch flow, steps 1 and 8; Match view (response body)); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authentication and Authorisation (Request authentication); §8.2 Error Handling (HTTP status code mapping); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C9, QS-C10, QS-S7

New route `POST /matches/<match_id>/rematch` with `require_auth`; the request body is ignored. It calls `MatchService.rematch(match_id, g.player_id)` and answers `201 Created` when the rematch was created, `200 OK` when an existing rematch was returned, each with `_match_view(rematch, g.player_id)`. A new error handler maps `MatchNotFinishedError` to `409` with code `MATCH_NOT_FINISHED` in the §8.2 envelope; `MatchNotFoundError` (`404`) and `NotParticipantError` (`403`) use the existing handlers.

#### SCENARIO 1: A created rematch returns `201` with the match view for the requester

**Scenario ID**: GAME-BE-017.4-S1

**GIVEN**
* the Flask test client holds a valid JWT for alice
* `MatchService.rematch` returns `(new_match, True)`

**WHEN**
* `POST /matches/m-1/rematch` is called without a body

**THEN**
* the response status is `201 Created`
* the body is the match view of the new match built for alice (her `hand` present, the opponent's only as `hand_size`) and contains `winner_id` and `rematch_id`
* `MatchService.rematch` was called with `("m-1", alice_id)`

#### SCENARIO 2: An existing rematch returns `200`

**Scenario ID**: GAME-BE-017.4-S2

**GIVEN**
* the Flask test client holds a valid JWT for bob
* `MatchService.rematch` returns `(existing_match, False)`

**WHEN**
* `POST /matches/m-1/rematch` is called

**THEN**
* the response status is `200 OK` with the match view of the existing match built for bob

#### SCENARIO 3: `MatchNotFinishedError` maps to `409 MATCH_NOT_FINISHED`

**Scenario ID**: GAME-BE-017.4-S3

**GIVEN**
* the Flask test client holds a valid JWT for alice
* `MatchService.rematch` raises `MatchNotFinishedError`

**WHEN**
* `POST /matches/m-1/rematch` is called

**THEN**
* the response status is `409 Conflict`
* the body matches `{ "error": { "code": "MATCH_NOT_FINISHED", "message": ... } }`

#### SCENARIO 4: Not-participant and not-found errors use the existing envelopes

**Scenario ID**: GAME-BE-017.4-S4

**GIVEN**
* the Flask test client holds a valid JWT for charlie
* `MatchService.rematch` raises `NotParticipantError` for `m-1` and `MatchNotFoundError` for `unknown-id`

**WHEN**
* `POST /matches/m-1/rematch` and `POST /matches/unknown-id/rematch` are called

**THEN**
* the first response is `403 Forbidden` with code `NOT_PARTICIPANT`
* the second response is `404 Not Found` with code `MATCH_NOT_FOUND`

#### SCENARIO 5: A request without a JWT is rejected

**Scenario ID**: GAME-BE-017.4-S5

**GIVEN**
* the Flask test client sends no `Authorization` header

**WHEN**
* `POST /matches/m-1/rematch` is called

**THEN**
* the response status is `401 Unauthorized` and `MatchService.rematch` is not called

---

## FE Stories

### GAME-FE-017.1: API client message for `MATCH_NOT_FINISHED`

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (API client); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (API client and error mapping); §8.2 Error Handling (HTTP status code mapping); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U6

The message table of `src/api.js` gets the entry `MATCH_NOT_FINISHED` → `This match is not finished yet.`. The other entries are unchanged.

#### SCENARIO 1: `409 MATCH_NOT_FINISHED` maps to a readable message

**Scenario ID**: GAME-FE-017.1-S1

**GIVEN**
* `fetch` returns `409` with `{ "error": { "code": "MATCH_NOT_FINISHED", "message": "..." } }`

**WHEN**
* `request('POST', '/matches/m-1/rematch')` is called

**THEN**
* it rejects with an `ApiError` whose `status` is `409` and whose `message` is `This match is not finished yet.`

---

### GAME-FE-017.2: Game-over actions — Rematch and Main menu

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage — game-over actions, GameBoard, Dependency rules); `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, steps 4 and 6, error paths; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (API client and error mapping, Accessibility and testability); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U11, QS-U6

When the match is `FINISHED`, `MatchPage` shows under the banner, in the play area, a group (`role="group"`, accessible name `Game over actions`) with two `<button>`s: `Rematch` and `Main menu`. The banner (`role="status"`) keeps exactly `You won` / `You lost` (GAME-FE-014.1 keeps passing). The group is the same in PvC and PvP and is not shown while the match is `ACTIVE`. **Rematch** sends `POST /matches/{id}/rematch` through the API client and is `disabled` while the request is pending; on `201` or `200` the page navigates to `/matches/{match_id of the response}`. Because React Router keeps the `MatchPage` instance when only `:id` changes, the page resets its state for the new ID (loaded match, error, play-area cards, drawn-card marker, rematch state) and loads the new match with `GET`, so nothing of the finished match is shown in the new one. An error shows the API client's message in the `role="alert"` element, the player stays on the finished match and the button is enabled again (`409 MATCH_NOT_FINISHED` → `This match is not finished yet.`, `403` → `You are not a player in this match.`, `404` → `Match not found. Check the match ID.`, other → `Something went wrong. Please try again.`; `401` ends the session). **Main menu** navigates to `/menu` without a request; the page unmounts, so every timer of the finished match is cleared. The header link `Main menu` (GAME-FE-015.3) is a link, these are buttons, so both can be found unambiguously by role.

#### SCENARIO 1: A finished match shows Rematch and Main menu in PvC and PvP

**Scenario ID**: GAME-FE-017.2-S1

**GIVEN**
* `GET /api/matches/m-1` returns a `FINISHED` match with `rematch_id` = `null`, once as PvC with `winner_id` = viewer and once as PvP with `winner_id` = opponent

**WHEN**
* the viewer opens `/matches/m-1` in each case

**THEN**
* the group `Game over actions` contains the buttons `Rematch` and `Main menu`, both enabled
* the `status` element shows exactly `You won` (PvC case) and `You lost` (PvP case)
* the text `Your opponent wants a rematch` is not shown

#### SCENARIO 2: An active match has no game-over actions

**Scenario ID**: GAME-FE-017.2-S2

**GIVEN**
* `GET /api/matches/m-1` returns an `ACTIVE` match where it is the viewer's turn

**WHEN**
* the viewer opens `/matches/m-1`

**THEN**
* no group `Game over actions` and no buttons `Rematch` or `Main menu` are shown (the header link `Main menu` is still present)

#### SCENARIO 3: Rematch sends one request and opens the returned match

**Scenario ID**: GAME-FE-017.2-S3

**GIVEN**
* the viewer is on the finished PvC match `m-1`
* `POST /api/matches/m-1/rematch` stays pending until the test resolves it with `201` and `match_id` `m-2`
* `GET /api/matches/m-2` returns an `ACTIVE` match where it is the viewer's turn

**WHEN**
* the viewer clicks `Rematch` twice, then the request is resolved

**THEN**
* exactly one `POST /api/matches/m-1/rematch` with header `Authorization: Bearer <token>` was sent, and the button was `disabled` while it was pending
* the current route is `/matches/m-2`, `GET /api/matches/m-2` was sent, and the view shows `Your turn`

#### SCENARIO 4: The new match shows nothing of the finished one

**Scenario ID**: GAME-FE-017.2-S4

**GIVEN**
* the viewer was on the finished match `m-1` with the banner `You won` and an alert from an earlier error
* the rematch navigated to `/matches/m-2`, whose `GET` returns an `ACTIVE` match with `events` = `[]`

**WHEN**
* the `GET /api/matches/m-2` response is received

**THEN**
* no `status` banner `You won`, no group `Game over actions` and no alert are shown
* the play area contains no played card
* no card tile has the class `card--drawn`

#### SCENARIO 5: A `200` with the existing rematch also opens it

**Scenario ID**: GAME-FE-017.2-S5

**GIVEN**
* the viewer is on the finished PvC match `m-1`, which already has `rematch_id` = `m-2` (e.g. opened again with the browser's back button)
* `POST /api/matches/m-1/rematch` returns `200 OK` with `match_id` `m-2`

**WHEN**
* the viewer clicks `Rematch`

**THEN**
* the current route is `/matches/m-2`

#### SCENARIO 6: A rejected rematch shows a readable message

**Scenario ID**: GAME-FE-017.2-S6

**GIVEN**
* the viewer is on the finished match `m-1`
* `POST /api/matches/m-1/rematch` returns `409` with code `MATCH_NOT_FINISHED`

**WHEN**
* the viewer clicks `Rematch`

**THEN**
* the alert shows `This match is not finished yet.` and the text `409` is not shown
* the current route is still `/matches/m-1` and `Rematch` is enabled again
* with a `500` response instead, the alert shows `Something went wrong. Please try again.`

#### SCENARIO 7: Main menu opens the menu without a request

**Scenario ID**: GAME-FE-017.2-S7

**GIVEN**
* the viewer is on the finished match `m-1`

**WHEN**
* the viewer clicks the button `Main menu`

**THEN**
* the current route is `/menu` and the heading `Main menu` is shown
* `fetch` was not called by the click

---

### GAME-FE-017.3: PvP rematch polling and Join rematch

**Parent**: GAME-STORY-017
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage — game-over actions); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Polling); `docs/architecture/06-runtime-view.md` — §6.6 Main Menu, Guide and Rematch, step 5; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U11

A finished **PvP** match view whose `rematch_id` is `null` polls `GET /matches/{id}` every **5 seconds** (`REMATCH_POLL_INTERVAL_MS = 5000`), separate from the 2-second turn polling, which stays stopped on a finished match (GAME-FE-014.1-S4). A finished **PvC** view never polls. Poll errors are ignored as in the turn polling, except `401`, which ends the session. As soon as the view's `rematch_id` is set — from a poll or already on load — the polling stops, the group `Game over actions` shows the text `Your opponent wants a rematch` (in an element with `aria-live="polite"`) and the button `Rematch` is replaced by `Join rematch`. **Join rematch** sends the same `POST /matches/{id}/rematch` (answered `200` with the existing match) and navigates like **Rematch** (GAME-FE-017.2). The interval is cleared when `rematch_id` is set, when the page unmounts (e.g. **Main menu**) and when the route changes to the new match, so there is never more than one timer.

#### SCENARIO 1: A finished PvP view polls every 5 seconds while there is no rematch

**Scenario ID**: GAME-FE-017.3-S1

**GIVEN**
* fake timers; `GET /api/matches/m-1` returns a `FINISHED` PvP match with `rematch_id` = `null` on load and on every poll

**WHEN**
* the viewer opens `/matches/m-1` and 4.9 s, then 0.1 s more, then 5 s more elapse

**THEN**
* no poll is sent within the first 4.9 s
* exactly one `GET /api/matches/m-1` poll is sent at 5 s and a second one at 10 s
* the button `Rematch` stays shown

#### SCENARIO 2: A finished PvC view does not poll

**Scenario ID**: GAME-FE-017.3-S2

**GIVEN**
* fake timers; `GET /api/matches/m-1` returns a `FINISHED` PvC match with `rematch_id` = `null`

**WHEN**
* the viewer opens `/matches/m-1` and three intervals of 5 s elapse

**THEN**
* `fetch` was called only once (the initial load)

#### SCENARIO 3: A poll that reports a rematch shows Join rematch and stops polling

**Scenario ID**: GAME-FE-017.3-S3

**GIVEN**
* fake timers; the viewer is on the finished PvP match `m-1` with `rematch_id` = `null`
* the next poll returns the same match with `rematch_id` = `m-2`

**WHEN**
* 5 s elapse, then three more intervals of 5 s

**THEN**
* after the first poll the text `Your opponent wants a rematch` and the button `Join rematch` are shown, and no button named `Rematch`
* the banner still shows exactly `You won` or `You lost`
* no further `GET /api/matches/m-1` is sent after the poll that returned `rematch_id`

#### SCENARIO 4: A view loaded with a rematch shows Join rematch at once and does not poll

**Scenario ID**: GAME-FE-017.3-S4

**GIVEN**
* fake timers; `GET /api/matches/m-1` returns a `FINISHED` PvP match with `rematch_id` = `m-2` (e.g. the page was reopened)

**WHEN**
* the viewer opens `/matches/m-1` and three intervals of 5 s elapse

**THEN**
* `Your opponent wants a rematch` and `Join rematch` are shown on the first render of the match
* `fetch` was called only once (the initial load)

#### SCENARIO 5: Join rematch opens the shared match

**Scenario ID**: GAME-FE-017.3-S5

**GIVEN**
* the viewer is on the finished PvP match `m-1` showing `Join rematch`
* `POST /api/matches/m-1/rematch` returns `200 OK` with `match_id` `m-2`; `GET /api/matches/m-2` returns an `ACTIVE` match where the opponent is active

**WHEN**
* the viewer clicks `Join rematch`

**THEN**
* exactly one `POST /api/matches/m-1/rematch` was sent
* the current route is `/matches/m-2` and the view shows `Opponent's turn` (the 2-second turn polling of `m-2` takes over)

#### SCENARIO 6: Leaving the finished match stops the rematch polling

**Scenario ID**: GAME-FE-017.3-S6

**GIVEN**
* fake timers; the viewer is on the finished PvP match `m-1` with `rematch_id` = `null`, so the view polls every 5 s

**WHEN**
* the viewer clicks `Main menu`, then three intervals of 5 s elapse

**THEN**
* no `GET /api/matches/m-1` is sent after the click

#### SCENARIO 7: A `401` during rematch polling ends the session

**Scenario ID**: GAME-FE-017.3-S7

**GIVEN**
* fake timers; the viewer is on the finished PvP match `m-1` with `rematch_id` = `null`
* the next poll returns `401` with code `UNAUTHORIZED`

**WHEN**
* 5 s elapse, then three more intervals of 5 s

**THEN**
* `getToken()` returns `null` and the login form is shown
* no further `GET /api/matches/m-1` is sent (no retry loop, QS-S4)

---

# GAME-STORY-018: Random Cards and Waiting for the Opponent

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Match factory, Deck shuffle, Waiting for an opponent); §5.4 Level 2 — React SPA (White-Box) (MatchPage — waiting for an opponent, GuidePage); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), step 5; `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authentication and Authorisation (Authorisation within a match); §8.2 Error Handling (HTTP status code mapping); §8.6 Frontend Concepts (React SPA) (Polling, API client and error mapping); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C11, QS-C12, QS-U12
**Pareto**: Supporting

```
AS A player
I WANT random cards in every match, and a Player vs Player match that waits until my opponent has joined
SO THAT every game is different and a match cannot break before it has started
```

> **Scope note:** this story fixes three defects found in an audit against the original kata. (1) The decks are dealt in ascending cost order, although the kata asks for 3 random starting cards and a random card each turn. (2) The creator of a PvP match can end the turn before anybody has joined; `active_player_id` becomes `null` and both players get `NOT_YOUR_TURN` forever. (3) The creator's match page does not poll while waiting, so it shows 0 mana and the old hand after the opponent has joined. It is implemented **before** GAME-STORY-017, because a rematch uses the same match factory and the same match page. Matches that are already stored keep their card order, and matches that are already locked stay locked; there is no data migration.
>
> **Test note:** no test depends on chance. Tests inject the shuffle, a function that reorders a list in place: `list.reverse` gives each player the deck 8, 7, 6, 6, 5, 5, 4, 4, 4, 3, 3, 3, 3, 2, 2, 2, 1, 1, 0, 0, and `lambda deck: None` keeps the ascending order. GAME-STORY-018-S1 and S2 are API-level pytest E2E tests in `tests/e2e/` (real Flask app and services, temporary SQLite database, no mocks). GAME-STORY-018-S3 and the FE scenarios are App-level Vitest tests (`<App>` in a `MemoryRouter`, `fetch` stubbed, fake timers for polling).

Existing tests that rely on the unshuffled order (found by running the suite with a reversed and with a random deck order). Each keeps its expectations; only its setup changes, to `MatchService(MatchRepository(conn), shuffle=lambda deck: None)`:

| Test file | Existing tests (scenario) | Where the order matters |
|---|---|---|
| `tests/game/test_match_events.py` | GAME-INFRA-004.3-S1, GAME-INFRA-004.3-S2 | Fixture `alice_pvc_match`: expects a 1-mana card at `_ONE_MANA_CARD_INDEX` and an affordable card at index 0 |
| `tests/game/test_match_logging.py` | GAME-INFRA-004.4-S1, GAME-INFRA-004.4-S2 | Helper `_alice_client_with_pvc_match`: expects the hand 0, 0, 1, 1 |

The other tests in `tests/game`, `tests/e2e` and `tests/infra` set the hands they need or check only numbers of cards, so they pass with any order. In the frontend only `frontend/src/Guide.test.jsx` changes (GAME-FE-018.3).

## Acceptance Criteria (end-to-end)

### SCENARIO 1: The cards dealt and drawn follow the shuffled deck (API)

**Scenario ID**: GAME-STORY-018-S1

**GIVEN**
* the app runs with `MatchService(repository, shuffle=list.reverse)`
* alice is registered and logged in and holds a valid JWT

**WHEN**
* alice submits `POST /matches` with `{ "mode": "PvC" }`

**THEN**
* the response status is `201 Created` and alice's `hand` has the mana costs `[8, 7, 6, 6]` (3 starting cards and the card drawn at the start of her turn)

---

### SCENARIO 2: Ending the turn too early does not lock the match (API)

**Scenario ID**: GAME-STORY-018-S2

**GIVEN**
* alice created a PvP match that nobody has joined
* alice submitted `POST /matches/{id}/end-turn` and got `409 Conflict` with code `WAITING_FOR_OPPONENT`

**WHEN**
* bob joins the match and alice submits `POST /matches/{id}/end-turn` again

**THEN**
* the response status is `200 OK` and `active_player_id` is bob's id (QS-C12)

---

### SCENARIO 3: The creator starts playing when the opponent joins

**Scenario ID**: GAME-STORY-018-S3

**GIVEN**
* alice is signed in and on `/matches`; `POST /api/matches` returns the PvP match `m-1` with an empty second seat
* alice created the match and sees `Waiting for an opponent`
* bob has joined meanwhile, so the next `GET /api/matches/m-1` returns bob's `player_id`, alice active in `PLAY` phase with `mana` 1 and the hand `[0, 3, 5, 1]`

**WHEN**
* 2 seconds elapse and alice clicks `Play card, 1 mana`

**THEN**
* exactly one `POST /api/matches/m-1/cards` with `{ "card_index": 3 }` was sent, without a reload (QS-U12)

> **Change (GAME-STORY-019, GAME-FE-019.1):** alice also clicks `Attack for 1`, and the request also has `"target": "opponent"`.

---

## INFRA Stories

### GAME-INFRA-018.1: Deployment — not applicable

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

No new container, route or environment variable; the changes ship in the existing `api` and `spa` containers. The copy button needs no nginx change: `http://localhost` is a secure context, and everywhere else the match ID is selectable text (GAME-FE-018.2-S5).

---

### GAME-INFRA-018.2: Data store — not applicable

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Deck shuffle, Waiting for an opponent)

The stored JSON already keeps the order of each deck, and waiting follows from the empty second seat. No new field, column or migration.

---

### GAME-INFRA-018.3: Domain events — not applicable

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

Shuffling and waiting raise no domain event.

---

### GAME-INFRA-018.4: Monitoring — rejected actions while waiting

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 logs a request out of sequence at `WARNING`. A rejected card play or end of turn in a waiting match is logged as `waiting_for_opponent` with the `match_id`.

#### SCENARIO 1: A rejected end of turn emits a WARNING without a stack trace

**Scenario ID**: GAME-INFRA-018.4-S1

**GIVEN**
* the app runs and alice created a PvP match that nobody has joined

**WHEN**
* alice's `POST /matches/{id}/end-turn` is answered with `409 WAITING_FOR_OPPONENT`

**THEN**
* the log contains a JSON line at level `WARNING` with the event `waiting_for_opponent` and the `match_id`, and no stack trace

---

### GAME-INFRA-018.5: Docker build and test execution — shared with GAME-INFRA-004.5 and IDENTITY-INFRA-004.5

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

No new Python or npm dependency: the shuffle comes from the standard library (`random.SystemRandom`, which bandit does not report), and the clipboard is a browser API. The `spa` image build keeps running the Vitest suite (IDENTITY-INFRA-004.5).

#### SCENARIO 1: The backend tests pass inside the kata-tests container

**Scenario ID**: GAME-INFRA-018.5-S1

**GIVEN**
* the `kata-tests` image has been built with the GAME-STORY-018 backend tests

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists these tests and every earlier backend test as passed

---

## BE Stories

### GAME-BE-018.1: Match factory — shuffle each player's deck

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Match factory, Deck shuffle); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C11

`new_match(creator_id, mode, shuffle=...)` builds each player's 20-card deck as a list, calls `shuffle(deck)` once per player and then deals the first 3 cards as the opening hand. The default is `random.SystemRandom().shuffle`. `MatchService(repository, shuffle=...)` has the same default and passes its shuffle to `new_match`. `TurnEngine.begin_turn` does not change: it still takes the top card. The domain code stays free of Flask and SQLite.

#### SCENARIO 1: The opening hand is the top of the shuffled deck

**Scenario ID**: GAME-BE-018.1-S1

**GIVEN**
* the shuffle `list.reverse`

**WHEN**
* `new_match(alice_id, "PvC", shuffle=list.reverse)` is called

**THEN**
* alice's hand has the mana costs 8, 7, 6 and her deck starts with 6, 5, 5

#### SCENARIO 2: Each player's deck is shuffled on its own

**Scenario ID**: GAME-BE-018.1-S2

**GIVEN**
* a shuffle that reverses the deck on its first call and leaves it unchanged on its second call

**WHEN**
* `new_match(alice_id, "PvC", shuffle=...)` is called with it

**THEN**
* one player's hand has the mana costs 8, 7, 6 and the other's 0, 0, 1

#### SCENARIO 3: The default shuffle keeps the 20 kata costs

**Scenario ID**: GAME-BE-018.1-S3

**GIVEN**
* no shuffle is injected

**WHEN**
* `new_match(alice_id, "PvC")` is called

**THEN**
* for each player the sorted mana costs of hand plus deck are 0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8

#### SCENARIO 4: The default shuffle uses the operating system's random source

**Scenario ID**: GAME-BE-018.1-S4

**GIVEN**
* `random.SystemRandom.getrandbits` is patched to return 0 and record its calls

**WHEN**
* `new_match(alice_id, "PvC")` is called

**THEN**
* `getrandbits` was called, so the default does not silently skip the shuffle

---

### GAME-BE-018.2: Reject turn actions while the second seat is empty

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Waiting for an opponent); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Authentication and Authorisation (Authorisation within a match); §8.2 Error Handling (HTTP status code mapping); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C12

Add a domain exception `WaitingForOpponentError`. `MatchService.play_card` and `MatchService.end_turn` run the same checks in the order of §8.1: match exists, participant, not finished, **both seats taken**, requester's turn. The Match Blueprint maps the new exception to `409` with code `WAITING_FOR_OPPONENT`. `end_turn` skips the participant check today, although GAME-BE-005.2 describes it, so a non-participant gets `NOT_YOUR_TURN` or `MATCH_FINISHED`; this story adds the missing check.

#### SCENARIO 1: A card cannot be played against the empty seat

**Scenario ID**: GAME-BE-018.2-S1

**GIVEN**
* a saved PvP match of alice with an empty second seat and a 0-mana card in her hand

**WHEN**
* `MatchService.play_card(match_id, alice_id, card_index)` is called for that card

**THEN**
* `WaitingForOpponentError` is raised and the stored match is unchanged

#### SCENARIO 2: The turn cannot be ended while waiting

**Scenario ID**: GAME-BE-018.2-S2

**GIVEN**
* a saved PvP match of alice with an empty second seat

**WHEN**
* `MatchService.end_turn(match_id, alice_id)` is called

**THEN**
* `WaitingForOpponentError` is raised and the stored match is unchanged

#### SCENARIO 3: The participant check runs first

**Scenario ID**: GAME-BE-018.2-S3

**GIVEN**
* a saved PvP match of alice with an empty second seat

**WHEN**
* `MatchService.end_turn(match_id, charlie_id)` is called

**THEN**
* `NotParticipantError` is raised, not `WaitingForOpponentError`

#### SCENARIO 4: The error maps to `409 WAITING_FOR_OPPONENT`

**Scenario ID**: GAME-BE-018.2-S4

**GIVEN**
* the Flask test client holds a valid JWT for alice and `MatchService.play_card` raises `WaitingForOpponentError`

**WHEN**
* `POST /matches/m-1/cards` is called with `{ "card_index": 0 }`

**THEN**
* the response status is `409 Conflict` and the body matches `{ "error": { "code": "WAITING_FOR_OPPONENT", "message": ... } }`

---

## FE Stories

### GAME-FE-018.1: API client message for `WAITING_FOR_OPPONENT`

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (API client and error mapping)

The message table of `src/api.js` gets the entry `WAITING_FOR_OPPONENT` → `Your opponent has not joined yet.`.

#### SCENARIO 1: `409 WAITING_FOR_OPPONENT` maps to a readable message

**Scenario ID**: GAME-FE-018.1-S1

**GIVEN**
* `fetch` returns `409` with `{ "error": { "code": "WAITING_FOR_OPPONENT", "message": "..." } }`

**WHEN**
* `request('POST', '/matches/m-1/end-turn')` is called

**THEN**
* it rejects with an `ApiError` whose `message` is `Your opponent has not joined yet.`

---

### GAME-FE-018.2: Match page while waiting for an opponent

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage — waiting for an opponent); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), step 5; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Polling, Accessibility and testability); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U12

The match is waiting while the opponent's entry has `player_id` = `null`. The banner then reads `Waiting for an opponent` instead of `Your turn`. Under it the page shows the match ID as normal, selectable text in its own element and a button `Copy match ID`, which calls `navigator.clipboard.writeText` with the match ID and then shows `Match ID copied.`. If the clipboard is missing or rejects, the page shows `Select the match ID and copy it.` instead. The card tiles and `End Turn` are `disabled`. The existing 2-second turn polling also runs while waiting; when a poll returns an opponent, the normal view takes over.

#### SCENARIO 1: The creator sees the waiting banner and the match ID

**Scenario ID**: GAME-FE-018.2-S1

**GIVEN**
* `GET /api/matches/m-1` returns alice's PvP match with `active_player_id` = alice and an opponent with `player_id` = `null`

**WHEN**
* alice opens `/matches/m-1`

**THEN**
* `Waiting for an opponent` and the text `m-1` are shown, and `Your turn` is not shown

#### SCENARIO 2: The controls are disabled while waiting

**Scenario ID**: GAME-FE-018.2-S2

**GIVEN**
* the waiting match of GAME-FE-018.2-S1

**WHEN**
* alice opens `/matches/m-1`

**THEN**
* every card in `Your hand` and the button `End Turn` are `disabled`

#### SCENARIO 3: The page polls until the seat is taken

**Scenario ID**: GAME-FE-018.2-S3

**GIVEN**
* fake timers; alice is on the waiting match `m-1`
* the first poll returns the same state, the second poll returns bob as opponent and alice active in `PLAY` phase

**WHEN**
* five intervals of 2 seconds elapse

**THEN**
* exactly two polls `GET /api/matches/m-1` were sent and the view shows `Your turn`

#### SCENARIO 4: Copy match ID copies the ID

**Scenario ID**: GAME-FE-018.2-S4

**GIVEN**
* alice is on the waiting match `m-1` and `navigator.clipboard.writeText` is a spy that resolves

**WHEN**
* alice clicks `Copy match ID`

**THEN**
* the spy was called with `m-1` and `Match ID copied.` is shown

#### SCENARIO 5: Without a clipboard the player can select the ID

**Scenario ID**: GAME-FE-018.2-S5

**GIVEN**
* alice is on the waiting match `m-1` and `navigator.clipboard` is `undefined`

**WHEN**
* alice clicks `Copy match ID`

**THEN**
* `Select the match ID and copy it.` is shown and the text `m-1` is still shown

---

### GAME-FE-018.3: The guide says that the cards are random

**Parent**: GAME-STORY-018
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (GuidePage)

Two sentences of `GuidePage` change: `The start` and `Each turn` now say that the cards are random. GAME-FE-016.2-S2 checks these sentences and is updated in the same commit (see its change note).

#### SCENARIO 1: The starting cards and the drawn card are described as random

**Scenario ID**: GAME-FE-018.3-S1

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the sections `The start` and `Each turn` are read

**THEN**
* `The start` contains `Each player starts with 3 random cards in hand and 0 mana slots.`
* `Each turn` contains `You draw one random card from your deck.`

---

# GAME-STORY-019: Attack or Heal

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (TurnEngine, ComputerAI, Starting player, Computer strategy, Turn execution flow); `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage, GuidePage, HealthBar); `docs/architecture/09-architecture-decisions.md` — ADR-010; `docs/architecture/01-introduction-and-goals.md` — §1.2 Requirements Overview (Core Game Rules); `docs/architecture/08-crosscutting-concepts.md` — §8.4 Input Validation; §8.5 Domain Events; §8.6 Frontend Concepts (React SPA) (Playing a card); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C13, QS-C14, QS-C15, QS-U13
**Pareto**: Supporting

```
AS A player
I WANT to choose for every card whether it damages my opponent or heals me, and to get 3 mana per turn instead of a full refill
SO THAT my decisions matter and the match does not depend on who starts
```

> **Scope note:** this story changes the core rules on purpose (ADR-010); the new rules replace the kata rules in every match. The win condition, the deck, the hand limit, the 10 mana slots, Bleeding Out and Overload do not change.
>
> **Test note:** no test depends on chance. `MatchService` gets `choose_starter`, a function that receives the two player IDs in seat order and returns one; tests inject `itemgetter(0)` (first seat: creator or rematch requester) or `itemgetter(1)` (second seat: opponent or computer) from the standard module `operator`. GAME-STORY-019-S1 and S2 are API-level pytest E2E tests in `tests/e2e/`; GAME-STORY-019-S3 and the FE scenarios are App-level Vitest tests (`fetch` stubbed). Dragging is tested with `fireEvent.pointerDown`, `pointerMove` and `pointerUp`.

**Existing tests that change**

The backend tests were found by running the suite with a prototype of the new rules, once with the first and once with the second seat starting; the frontend tests are those that click a card or read a changed sentence. Each test changes in the same commit as the scenario that breaks it.

| Changed by | Existing tests | What changes |
|---|---|---|
| GAME-BE-019.1 | GAME-BE-003.1-S1, GAME-BE-003.1-S2, GAME-BE-006.1-S2, GAME-STORY-006-S2 | Expected mana: 3, 5, 3 and 3 instead of a full refill |
| GAME-BE-019.1 | GAME-BE-010.2-S1, GAME-STORY-010-S1 | Setup only: the computer holds 2 mana before its turn, so it still has 5 |
| GAME-BE-019.3 | GAME-BE-004.4-S1 | The service call also gets the target `"opponent"` |
| GAME-BE-019.4 | All tests in `tests/e2e/` and `tests/game/` that build a `MatchService` | Setup only: `choose_starter=itemgetter(0)`. Without it these fail when the second seat starts: GAME-STORY-001-S1, 003-S2, 004-S3, 005-S1, 005-S2, 006-S1, 006-S2, 007-S1, 007-S2, 009-S1, 011-S1, 011-S3, 014-S5, 017-S1, 017-S2, 018-S2; GAME-BE-003.2-S2, 017.3-S4, 017.3-S5; GAME-INFRA-005.3-S1, 005.4-S1, 009.4-S1, 017.4-S1 |
| GAME-BE-019.5 | GAME-BE-010.1-S1, GAME-BE-010.1-S2 | `next_card` also gets the opponent's health and returns the card with its target |
| GAME-FE-019.1 | GAME-FE-004.1-S1 to S3, GAME-FE-013.2-S3, GAME-FE-013.2-S4, GAME-FE-013.4-S2, GAME-FE-013.5-S2, GAME-FE-013.5-S4, GAME-FE-013.5-S6, GAME-STORY-013-S2, GAME-STORY-013-S4, GAME-FE-014.1-S1, GAME-FE-014.3-S1, GAME-FE-014.3-S5, GAME-FE-014.3-S6, GAME-STORY-014-S1, GAME-FE-017.2-S4, GAME-STORY-018-S3 | After the click on `Play card, N mana` the test also clicks `Attack for N`. Where the request body is checked (GAME-FE-004.1-S1, GAME-FE-013.2-S4, GAME-STORY-018-S3) it also has `"target": "opponent"` |
| GAME-FE-019.4 | GAME-FE-016.2-S2 to S6, GAME-STORY-016-S4 | Changed sentences of the guide |

## Acceptance Criteria (end-to-end)

### SCENARIO 1: A player heals with a card (API)

**Scenario ID**: GAME-STORY-019-S1

**GIVEN**
* it is alice's turn in a PvP match with bob; alice has 20 health, 5 mana and a 4-mana card at index 0; bob has 30 health

**WHEN**
* alice submits `POST /matches/{id}/cards` with `{ "card_index": 0, "target": "self" }`

**THEN**
* the response status is `200 OK`, alice has 24 health and 1 mana, and bob still has 30 health

---

### SCENARIO 2: The computer may start the rematch (API)

**Scenario ID**: GAME-STORY-019-S2

**GIVEN**
* the app runs with `choose_starter=itemgetter(1)` and `shuffle=lambda deck: None`
* alice's PvC match `m-1` is `FINISHED`

**WHEN**
* alice submits `POST /matches/m-1/rematch`

**THEN**
* the response status is `201 Created`, alice is the active player in `PLAY` phase and has 29 health (the computer has already played its 1-mana card)

---

### SCENARIO 3: A player heals with a card on the board

**Scenario ID**: GAME-STORY-019-S3

**GIVEN**
* alice is on the match `m-1` with 20 health and a 3-mana card; it is her turn
* `POST /api/matches/m-1/cards` returns alice with 23 health and the events `CardPlayed` and `PlayerHealed` (alice, amount 3, health 23)

**WHEN**
* alice clicks `Play card, 3 mana` and then `Heal for 3`

**THEN**
* the `Your health` meter has the value 23 and shows the healing indicator `+3`

---

## INFRA Stories

### GAME-INFRA-019.1: Deployment — not applicable

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers

No new container, route or environment variable.

---

### GAME-INFRA-019.2: Data store — not applicable

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/09-architecture-decisions.md` — ADR-010

No new stored field and no migration. A stored match continues with the new rules from its next turn.

---

### GAME-INFRA-019.3: Domain events — covered by GAME-BE-019.2

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

`PlayerHealed` is raised by `TurnEngine` and returned in the response like the other events.

---

### GAME-INFRA-019.4: Monitoring — not applicable

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

No new log message. The messages and their order stay the same when the first seat starts (GAME-INFRA-017.4-S1).

---

### GAME-INFRA-019.5: Docker build and test execution — shared with GAME-INFRA-004.5 and IDENTITY-INFRA-004.5

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

No new Python or npm dependency. The `spa` image build keeps running the Vitest suite.

#### SCENARIO 1: The backend tests pass inside the kata-tests container

**Scenario ID**: GAME-INFRA-019.5-S1

**GIVEN**
* the `kata-tests` image has been built with the GAME-STORY-019 backend tests

**WHEN**
* `docker run --rm kata-tests` is executed

**THEN**
* the container exits with code 0 and the output lists these tests and every earlier backend test as passed

---

## BE Stories

### GAME-BE-019.1: `TurnEngine.begin_turn` — 3 mana per turn

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Turn execution flow, Phase 1); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C13

After the new mana slot the active player gains 3 mana, capped at the number of slots. Unspent mana is kept.

#### SCENARIO 1: Unspent mana is kept

**Scenario ID**: GAME-BE-019.1-S1

**GIVEN**
* the active player has `mana_slots=5` and `mana=2`

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `mana_slots=6` and `mana=5`

#### SCENARIO 2: Mana never exceeds the slots

**Scenario ID**: GAME-BE-019.1-S2

**GIVEN**
* the active player has `mana_slots=10` and `mana=8`

**WHEN**
* `TurnEngine.begin_turn(match)` is called

**THEN**
* the active player has `mana_slots=10` and `mana=10`

---

### GAME-BE-019.2: `TurnEngine.play_card` — attack or heal

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (TurnEngine, Domain events raised by TurnEngine); `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C14

`play_card(match, card, target="opponent")` attacks as before. With `target="self"` it heals the active player by the mana cost, up to 30 health, and raises the new event `PlayerHealed(player_id, amount, health)` instead of `PlayerDamaged`. A card that restores nothing (a Dud, or a player with 30 health) raises only `CardPlayed`. `CardPlayed` carries the `target`, so the board knows the pile of every card, also of a Dud.

#### SCENARIO 1: A card heals the active player

**Scenario ID**: GAME-BE-019.2-S1

**GIVEN**
* the active player has 20 health and 4 mana; the opponent has 30 health

**WHEN**
* `TurnEngine.play_card(match, Card(4), "self")` is called

**THEN**
* the active player has 24 health and 0 mana, the opponent still has 30 health, and the events are `CardPlayed` and `PlayerHealed` with `amount=4` and `health=24`

#### SCENARIO 2: Healing stops at 30 health

**Scenario ID**: GAME-BE-019.2-S2

**GIVEN**
* the active player has 28 health and 5 mana

**WHEN**
* `TurnEngine.play_card(match, Card(5), "self")` is called

**THEN**
* the active player has 30 health and `PlayerHealed` has `amount=2`

#### SCENARIO 3: A card that restores nothing raises no `PlayerHealed`

**Scenario ID**: GAME-BE-019.2-S3

**GIVEN**
* the active player has 20 health and 0 mana

**WHEN**
* `TurnEngine.play_card(match, Card(0), "self")` is called

**THEN**
* the active player still has 20 health and the only event is `CardPlayed` with `target="self"`

---

### GAME-BE-019.3: The target in `MatchService` and the Match Blueprint

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Turn execution flow, Phase 2); `docs/architecture/08-crosscutting-concepts.md` — §8.4 Input Validation

`POST /matches/{id}/cards` reads `target` (`"opponent"` or `"self"`, default `"opponent"`) and passes it to `MatchService.play_card(match_id, player_id, card_index, target="opponent")`, which passes it to `TurnEngine`.

#### SCENARIO 1: The service applies the target

**Scenario ID**: GAME-BE-019.3-S1

**GIVEN**
* a saved match where it is alice's turn; alice has 20 health, 3 mana and a 3-mana card at index 0

**WHEN**
* `MatchService.play_card(match_id, alice_id, 0, "self")` is called

**THEN**
* the saved match has alice with 23 health

#### SCENARIO 2: An unknown target is rejected

**Scenario ID**: GAME-BE-019.3-S2

**GIVEN**
* the Flask test client holds a valid JWT for alice

**WHEN**
* `POST /matches/m-1/cards` is called with `{ "card_index": 0, "target": "both" }`

**THEN**
* the response status is `400 Bad Request` with code `INVALID_FIELD` and field `target`, and the service is not called

---

### GAME-BE-019.4: `MatchService` — random starting player

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (Starting player, Join flow, Rematch flow); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-C15

`MatchService(repository, shuffle=..., choose_starter=...)` chooses the active player when both seats are taken: in `create_match` for PvC, in `join_match` and in `rematch`. The default is `random.SystemRandom().choice`. If the computer is chosen, its whole turn runs at once and then the human's start of turn.

#### SCENARIO 1: The joining player can start

**Scenario ID**: GAME-BE-019.4-S1

**GIVEN**
* alice created a PvP match; the service has `choose_starter=itemgetter(1)`

**WHEN**
* `MatchService.join_match(match_id, bob_id)` is called

**THEN**
* bob is the active player in `PLAY` phase with 1 mana, and alice has 0 mana

#### SCENARIO 2: The computer can start

**Scenario ID**: GAME-BE-019.4-S2

**GIVEN**
* a service with `choose_starter=itemgetter(1)` and `shuffle=lambda deck: None`

**WHEN**
* `MatchService.create_match(alice_id, "PvC")` is called

**THEN**
* alice is the active player in `PLAY` phase with 29 health, and the computer has 1 card left in hand

#### SCENARIO 3: The opponent can start the rematch

**Scenario ID**: GAME-BE-019.4-S3

**GIVEN**
* a saved `FINISHED` PvP match of alice and bob; the service has `choose_starter=itemgetter(1)`

**WHEN**
* `MatchService.rematch(match_id, alice_id)` is called

**THEN**
* bob is the active player of the new match in `PLAY` phase

#### SCENARIO 4: The default choice uses the operating system's random source

**Scenario ID**: GAME-BE-019.4-S4

**GIVEN**
* alice created a PvP match with a service without an injected choice; `random.SystemRandom.getrandbits` is patched to return 1

**WHEN**
* `MatchService.join_match(match_id, bob_id)` is called

**THEN**
* bob (the second seat) is the active player

---

### GAME-BE-019.5: `ComputerAI` — use the most mana, attack or heal

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.3 Level 2 — Game Bounded Context (White-Box) (ComputerAI, Computer strategy); `docs/architecture/09-architecture-decisions.md` — ADR-010

`ComputerAI.next_card(player_state, opponent_health)` returns `(card, target)` or `None`. It takes the affordable combination of cards with the highest total cost (on a tie, the one with the most cards) and returns its most expensive card. The target is `"opponent"` if the combination wins now, otherwise `"self"` at 6 health or lower, otherwise `"opponent"`. At 6 health no card can heal above 30, so no extra check is needed. The loop in `MatchService` stays and passes the target on.

#### SCENARIO 1: The computer uses the most mana

**Scenario ID**: GAME-BE-019.5-S1

**GIVEN**
* the computer has 7 health, 5 mana and the hand `[4, 3, 2]`; the opponent has 30 health

**WHEN**
* `ComputerAI.next_card(computer, 30)` is called

**THEN**
* it returns the 3-mana card with the target `"opponent"` (3 + 2 uses more mana than 4)

#### SCENARIO 2: Duds are played too

**Scenario ID**: GAME-BE-019.5-S2

**GIVEN**
* the computer has 30 health, 0 mana and the hand `[0, 2]`

**WHEN**
* `ComputerAI.next_card(computer, 30)` is called

**THEN**
* it returns the 0-mana card

#### SCENARIO 3: The computer heals at low health

**Scenario ID**: GAME-BE-019.5-S3

**GIVEN**
* the computer has 6 health, 3 mana and the hand `[3]`; the opponent has 30 health

**WHEN**
* `ComputerAI.next_card(computer, 30)` is called

**THEN**
* it returns the 3-mana card with the target `"self"`

#### SCENARIO 4: The computer attacks if it can win now

**Scenario ID**: GAME-BE-019.5-S4

**GIVEN**
* the computer has 6 health, 5 mana and the hand `[3, 2]`; the opponent has 5 health

**WHEN**
* `ComputerAI.next_card(computer, 5)` is called

**THEN**
* it returns the 3-mana card with the target `"opponent"`

#### SCENARIO 5: The computer's turn applies the healing

**Scenario ID**: GAME-BE-019.5-S5

**GIVEN**
* a saved PvC match where it is alice's turn; the computer has 5 health and can afford a 3-mana card only

**WHEN**
* `MatchService.end_turn(match_id, alice_id)` is called

**THEN**
* the computer has 8 health and alice's health is unchanged

---

## FE Stories

### GAME-FE-019.1: Select a card, then choose a pile

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage, PlayerHand, GameBoard); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Playing a card); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U13

The centre of the board has two card piles, always visible during a match: the groups `Attack pile` and `Heal pile`. A click on a card tile no longer plays it but selects it (`aria-pressed="true"`; the name `Play card, N mana` stays). While a card is selected, both piles are highlighted: `Attack pile` shows the button `Attack for N` and `Heal pile` the button `Heal for N` (N = mana cost). A click on one of them sends `POST /matches/{id}/cards` with `card_index` and `target` and clears the selection. The buttons must not move the rest of the board.

#### SCENARIO 1: A click selects the card

**Scenario ID**: GAME-FE-019.1-S1

**GIVEN**
* alice is on the match `m-1`, it is her turn and her hand is `[1, 3, 0]`; both piles are shown without a button

**WHEN**
* alice clicks `Play card, 3 mana`

**THEN**
* `Attack pile` contains the button `Attack for 3`, `Heal pile` contains the button `Heal for 3`, and no `POST` was sent

#### SCENARIO 2: The Heal button plays the card on the player

**Scenario ID**: GAME-FE-019.1-S2

**GIVEN**
* alice is on the match `m-1`, it is her turn and her hand is `[1, 3, 0]`

**WHEN**
* alice clicks `Play card, 3 mana` and then `Heal for 3`

**THEN**
* exactly one `POST /api/matches/m-1/cards` with `{ "card_index": 1, "target": "self" }` was sent

#### SCENARIO 3: A second click cancels

**Scenario ID**: GAME-FE-019.1-S3

**GIVEN**
* alice is on the match `m-1`, it is her turn and her hand is `[1, 3, 0]`; `Play card, 3 mana` is selected

**WHEN**
* alice clicks `Play card, 3 mana` again

**THEN**
* `Attack for 3` and `Heal for 3` are not shown and no `POST` was sent

#### SCENARIO 4: Escape cancels

**Scenario ID**: GAME-FE-019.1-S4

**GIVEN**
* alice is on the match `m-1`, it is her turn and her hand is `[1, 3, 0]`; `Play card, 3 mana` is selected

**WHEN**
* alice presses Escape

**THEN**
* `Attack for 3` and `Heal for 3` are not shown and no `POST` was sent

---

### GAME-FE-019.2: Throw a card onto a pile

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (GameBoard, PlayerHand); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Playing a card); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U13

An enabled card tile can be dragged with the mouse or a finger. Starting a drag selects the card, so the same highlight and buttons appear; the two piles are the only drop targets. A card released anywhere else was not played and stays in the hand. Dragging uses Pointer Events, without an npm dependency, because the browser's own drag and drop does not start on buttons in every browser. The cards played in the latest response lie on the pile they were played to; `CardPlayed` carries the `target`.

#### SCENARIO 1: Dropping on the Attack pile attacks

**Scenario ID**: GAME-FE-019.2-S1

**GIVEN**
* alice is on the match `m-1`, it is her turn and her hand is `[1, 3, 0]`

**WHEN**
* alice drags `Play card, 3 mana` and releases it on `Attack pile`

**THEN**
* exactly one `POST /api/matches/m-1/cards` with `{ "card_index": 1, "target": "opponent" }` was sent, and `Played card, 3 mana` lies on `Attack pile`

#### SCENARIO 2: Dropping on the Heal pile heals

**Scenario ID**: GAME-FE-019.2-S2

**GIVEN**
* alice is on the match `m-1`, it is her turn and her hand is `[1, 3, 0]`

**WHEN**
* alice drags `Play card, 3 mana` and releases it on `Heal pile`

**THEN**
* exactly one `POST /api/matches/m-1/cards` with `{ "card_index": 1, "target": "self" }` was sent, and `Played card, 3 mana` lies on `Heal pile`

#### SCENARIO 3: A card released elsewhere is not played

**Scenario ID**: GAME-FE-019.2-S3

**GIVEN**
* alice is on the match `m-1`, it is her turn and her hand is `[1, 3, 0]`; she has started to drag `Play card, 3 mana` and sees `Attack for 3`

**WHEN**
* she releases the card on `Your area`

**THEN**
* `Attack for 3` is not shown and no `POST` was sent

---

### GAME-FE-019.3: Healing indicator

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (HealthBar); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Game board and animations)

`HealthBar` shows `+N` (class `heal-indicator`) next to the bar of a player with `PlayerHealed` events in the latest response, in the same way as the damage indicator. Like it, `+N` stays visible without movement under `prefers-reduced-motion`.

#### SCENARIO 1: The computer's healing is visible

**Scenario ID**: GAME-FE-019.3-S1

**GIVEN**
* alice is on a PvC match and it is her turn; the end-turn response has the events `CardPlayed` (computer, 4, target `self`) and `PlayerHealed` (computer, amount 4)

**WHEN**
* alice clicks `End Turn`

**THEN**
* the `Opponent health` bar shows the healing indicator `+4`, and `Computer played card, 4 mana` lies on `Heal pile`

---

### GAME-FE-019.4: The guide explains the new rules

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (GuidePage); `docs/architecture/09-architecture-decisions.md` — ADR-010

These sentences of `GuidePage` change; all other texts and illustrations stay:

| Section | New text |
|---|---|
| `Your deck` | `A card's mana cost is also the damage it deals or the health it restores.` |
| `The start` | added: `A random player takes the first turn.` |
| `Each turn` | second sentence: `You gain 3 mana, but never more than your number of mana slots. Unspent mana is kept.` |
| `Playing cards` | first sentence: `Pay a card's mana cost to attack your opponent for that much damage or to heal yourself by that much, up to 30 health.` Added after it: `Throw the card onto the Attack pile or the Heal pile, or click the card and then a pile.` |
| `Dud` | `A 0-mana card costs nothing and does nothing.` |
| `Player vs Computer and Player vs Player` | `Player vs Computer: the computer takes its turn right after you end yours and uses as much mana as it can. It heals itself only when it has 6 health or less and cannot win at once.` |

#### SCENARIO 1: The guide shows the new rules

**Scenario ID**: GAME-FE-019.4-S1

**GIVEN**
* `<App>` is rendered at `/guide`

**WHEN**
* the sections of the table above are read

**THEN**
* each section contains its new text

---

### GAME-FE-019.5: The piles keep the thrown cards

**Parent**: GAME-STORY-019
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (MatchPage, CardPile); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Playing a card)

The cards of both players stay on the two piles for the whole match and form an untidy heap. The last card lies readable on top; the cards below it stick out with their own small rotation and offset, which never changes, and show no mana cost. Only the top card is exposed to assistive technology. A pile renders its last 8 cards. A new match starts with empty piles, and so does a page reload. In PvP the opponent's cards are not shown, because a polling `GET` returns no events.

#### SCENARIO 1: The last card lies on top

**Scenario ID**: GAME-FE-019.5-S1

**GIVEN**
* alice is on a PvC match and it is her turn; in the end-turn response the computer plays a 4-mana card and then a 3-mana card on itself

**WHEN**
* alice clicks `End Turn`

**THEN**
* `Heal pile` shows `Computer played card, 3 mana` on top; the 4-mana card lies below it with a different rotation and is hidden from assistive technology

#### SCENARIO 2: The cards stay on the pile

**Scenario ID**: GAME-FE-019.5-S2

**GIVEN**
* alice has thrown a 3-mana card onto `Attack pile`

**WHEN**
* she throws a 1-mana card onto `Attack pile` and then ends her turn; the end-turn response has no card

**THEN**
* `Played card, 1 mana` is still on top and the 3-mana card lies below it, with the same rotation and offset as before

#### SCENARIO 3: The heap has a limit

**Scenario ID**: GAME-FE-019.5-S3

**GIVEN**
* alice is on a PvC match and it is her turn; in the end-turn response the computer attacks with 10 cards

**WHEN**
* alice clicks `End Turn`

**THEN**
* `Attack pile` renders the last 8 of them

#### SCENARIO 4: A rematch starts with empty piles

**Scenario ID**: GAME-FE-019.5-S4

**GIVEN**
* alice has won the match `m-1` with a card that lies on `Attack pile`

**WHEN**
* she clicks `Rematch` and the new match `m-2` is shown

**THEN**
* both piles are empty
