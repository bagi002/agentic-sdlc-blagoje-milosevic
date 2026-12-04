# Chapter 10: Quality Requirements

## 10.1 Quality Tree

The five quality goals from Chapter 1, ordered by priority, are decomposed into measurable sub-characteristics below.

```
Trading Card Game Quality Goals
│
├── 1. Correctness
│   ├── Rule fidelity          All game rules produce the right outcome every time
│   └── Edge-case coverage     Bleeding Out, Overload, Dud each handled correctly
│
├── 2. Testability
│   ├── Domain isolation       Domain layer exercisable without Flask or SQLite
│   └── BDD coverage           Every rule expressible as a Gherkin scenario
│
├── 3. Maintainability
│   ├── Bounded context clarity New rule confined to domain layer, one context
│   └── Ubiquitous language    Code names match kata terminology exactly
│
├── 4. Security
│   ├── Authentication         Only registered players can act in matches
│   └── Authorisation          A player cannot act on behalf of their opponent
│
└── 5. Usability
    ├── Turn guidance          SPA shows current hand, mana, and health at all times
    ├── Error feedback         Invalid actions produce clear, actionable messages
    ├── Navigation             Unauthenticated players always land on the login page;
    │                          logged-in players land on the main menu
    ├── Outcome visibility     Game over and opponent actions are visible without guessing
    ├── Play again             A rematch is one click away and both PvP players meet in it
    └── Rules at hand          The rules can be read in the game, with or without an account
```

---

## 10.2 Quality Scenarios

Each scenario follows the arc42 format: stimulus → environment → response → measure.

### Correctness

| ID | Stimulus | Environment | Response | Measure |
|---|---|---|---|---|
| QS-C1 | A player plays a card that costs exactly their remaining mana | Match in PLAY phase | Card is played; mana reaches 0; no error | pytest test passes; identical result on every run |
| QS-C2 | A player's deck is empty at the start of their turn | Match in AWAITING_START phase | Player takes 1 damage (Bleeding Out); no card drawn | pytest test passes; health decremented by exactly 1 |
| QS-C3 | A player holds 5 cards when a card would be drawn | Match in AWAITING_START phase | Drawn card is discarded; hand stays at exactly 5 | pytest test passes; hand size remains 5 |
| QS-C4 | A player plays a 0-mana card | Match in PLAY phase | Mana cost deducted (0); nobody's health changes, whatever the target (Dud) | pytest test passes; health of both players unchanged |
| QS-C5 | A played card reduces opponent health to exactly 0 | Match in PLAY phase | Match status set to FINISHED; GameWon event raised | pytest test passes; no further cards can be played |
| QS-C6 | A player has 1 health and an empty deck at the start of their turn | Match in AWAITING_START phase | Bleeding Out fires: player takes 1 damage, health reaches 0; GameWon raised in `begin_turn`; match status set to FINISHED | pytest test passes; match finishes inside begin_turn; no card play phase is entered |
| QS-C7 | A FINISHED match is loaded with `GET /matches/{id}` (poll or page reload) | Match finished in an earlier request; no domain events in this response | Response contains `status: FINISHED` and the winner's `winner_id` | API test passes; `winner_id` equals the player whose opponent reached ≤ 0 health; `null` for every ACTIVE match (ADR-008) |
| QS-C8 | A participant sends `POST /matches/{id}/rematch` for a FINISHED match without `rematch_id` (ADR-009) | Valid JWT; PvP or PvC match finished | A new ACTIVE match is created with the same `mode` and the same two players seated, the requester in the first seat, the first turn of a randomly chosen player already started; the finished match gets `rematch_id` | `201` with the new match view; finished match's `status`, players and `winner_id` unchanged; new match: both seats filled, `phase` `PLAY`, health 30, `rematch_id` `null` |
| QS-C9 | The other participant sends `POST /matches/{id}/rematch` for the same finished match afterwards, or both send it at the same moment (ADR-009) | Rematch already linked, or two concurrent requests | The linked match is returned; no second match is created | `200` with the same `match_id` as the first response; exactly one new row in `matches`; `rematch_id` never changes once set |
| QS-C10 | A participant sends `POST /matches/{id}/rematch` for an ACTIVE match | Valid JWT, match not finished | Request rejected; no match created, no link stored | `409 Conflict` with code `MATCH_NOT_FINISHED` |
| QS-C11 | A match is created in PvC or PvP | Match factory with its default shuffle, or with an injected one | Each player's deck is shuffled independently before the opening hand is dealt | With an injected shuffle the hands and decks are exactly the given order on every run; with the default shuffle hand plus deck of each player are exactly the 20 kata costs |
| QS-C12 | The creator of a PvP match plays a card or ends the turn before anybody joined | Valid JWT, second seat empty | Request rejected; the match is not changed | `409 Conflict` with code `WAITING_FOR_OPPONENT`; after an opponent joins, the chosen starting player can play |
| QS-C13 | A player with unspent mana starts their turn | Match in AWAITING_START phase | One more mana slot (max 10) and 3 more mana, capped at the number of slots | pytest test passes; 5 slots and 2 mana become 6 slots and 5 mana (ADR-010) |
| QS-C14 | A player plays a card with the target `self` | Match in PLAY phase | The player is healed by the mana cost, never above 30 health; the opponent is not damaged | pytest test passes; `PlayerHealed` carries the health really restored, no `PlayerDamaged` |
| QS-C15 | A match is started (PvC creation, PvP join, rematch) | Default random choice, or an injected one | The starting player is chosen at random; if it is the computer, its first turn is already played | With an injected choice the starting player is the same on every run; in PvC the response always shows the human's turn |

### Testability

| ID | Stimulus | Environment | Response | Measure |
|---|---|---|---|---|
| QS-T1 | Developer runs `pytest` against the domain package | No Flask server, no SQLite file on disk | All domain tests pass | 100% of TurnEngine and ComputerAI tests execute in under 2 seconds with no I/O |
| QS-T2 | Developer adds a new Gherkin scenario for a game rule | pytest-bdd configured (not implemented yet, TD-10) | Scenario is auto-discovered and runs without framework changes | Zero new pytest configuration required. As long as pytest-bdd is not used, the scenario needs its own pytest function, which is auto-discovered |

### Maintainability

| ID | Stimulus | Environment | Response | Measure |
|---|---|---|---|---|
| QS-M1 | A developer unfamiliar with the codebase adds a new special rule | Existing domain layer | Rule implemented in `TurnEngine`, covered by a new pytest test; no Flask or SQLite files touched | Change contained to domain layer; completed within one working day |
| QS-M2 | A developer adds a third game mode | Existing bounded contexts | New mode added to the Game context without modifying the Identity context | Zero changes required in the Identity bounded context |

### Security

| ID | Stimulus | Environment | Response | Measure |
|---|---|---|---|---|
| QS-S1 | A request arrives at any match endpoint without an `Authorization` header | Running Flask API | Request rejected before any domain code executes | `401 Unauthorized` returned; no match state read or modified |
| QS-S2 | A player sends `POST /matches/{id}/cards` when it is the opponent's turn | Valid JWT, running Flask API | Request rejected by `MatchService` after authentication | `403 Forbidden` returned; match state unchanged |
| QS-S3 | A player registers with a username already in use | Running Flask API | Request rejected; no duplicate row created | `409 Conflict` returned; `players` table has exactly one row for that username |
| QS-S6 | The creator of a PvP match sends `POST /matches/{id}/join` for their own match | Valid JWT, match waiting for a second player | Request rejected; the creator is not seated twice | `409 Conflict` with code `CANNOT_JOIN_OWN_MATCH`; second seat still empty |
| QS-S7 | A player who is not a participant sends `POST /matches/{id}/rematch` | Valid JWT, match finished or active | Request rejected before the status check | `403 Forbidden` with code `NOT_PARTICIPANT`; no match created; the response does not reveal whether the match is finished |

### Usability

| ID | Stimulus | Environment | Response | Measure |
|---|---|---|---|---|
| QS-U1 | A player receives a `422` response for insufficient mana | React SPA | SPA displays what the card costs and how much mana the player has | Error message names the card's cost and the player's mana; no raw HTTP status shown to the player |
| QS-U2 | A player opens the match view | React SPA, match in PLAY phase | SPA shows the player's hand, current mana, mana slots, and opponent health without any additional action | All four values visible on initial render; no extra click required |
| QS-U3 | A player opens `/matches` or `/matches/{id}` without a session token (first visit, after reload, after logout) | React SPA, route guard | SPA redirects to `/login`; no match request is sent | Redirect happens on first render; component test asserts the login page is shown and `fetch` was not called |
| QS-U4 | The match ends (`status` = `FINISHED`) after a card play, an end-turn or a poll | React SPA, match view | Banner shows the winner ("You won" / "You lost"); card buttons and End Turn are disabled; turn polling stops | Banner visible in the same render as the `FINISHED` state, also after a page reload (banner uses `winner_id` from the match view); no further card or end-turn `POST` possible from the UI |
| QS-U5 | *Withdrawn.* Was: a PvC player ends their turn and an event log lists what the computer did | — | — | Withdrawn on the user's decision: the event log was dropped from the match view. The computer's turn is shown on the board instead (QS-U7, QS-U8, §8.6); the ID is kept so references stay valid |
| QS-U6 | Any API call returns `400`, `403`, `404`, `409` or `422` | React SPA, shared API client | A user-readable message is shown in an alert region | No raw status code or JSON shown; message comes from the mapping table in §8.6. Exception: create errors on MatchesPage are not shown (TD-07) |
| QS-U7 | A player opens a match in the PLAY phase | React SPA, game board | Own hand shown at the bottom as face-up card tiles with mana cost / damage; opponent hand shown at the top as face-down card backs | Number of card backs equals the opponent's `hand_size`; no opponent card value present in the DOM |
| QS-U8 | A player who has enabled reduced motion in the operating system plays a card, takes damage or ends a PvC turn | React SPA, CSS animations | State updates are shown without movement (no flying cards, sliding draws or floating damage) | Under `prefers-reduced-motion: reduce` no transition or keyframe animation runs; the same component tests pass with and without animations because state is checked through text, labels and roles |
| QS-U9 | A player logs in, or opens `/` with a session | React SPA, route guard | The main menu (`/menu`) is shown with Play vs Computer, Play vs Player, Guide and Log out; every guarded page's header has a Main menu link | Component test: after a `200` login the menu is shown; Play vs Computer sends exactly one `POST /matches {mode: "PvC"}` and opens `/matches/{match_id}`; `/menu` without a token redirects to `/login` |
| QS-U10 | A visitor without an account opens `/guide` | React SPA, no session | The rules page is shown with goal, deck, start, turn, card play, Bleeding Out, Overload, Dud, winning and PvC vs PvP, illustrated with card tiles | No redirect to `/login`; `fetch` is not called; the deck section shows 20 card tiles with the kata's mana costs |
| QS-U11 | A PvP match ends and one player clicks **Rematch** | React SPA, both players on the finished match view | The clicking player opens the new match at once; within one 5-second poll the opponent sees "Your opponent wants a rematch" and **Join rematch**, which opens the same match | Both players end up in the same `match_id`; the finished view stops polling once `rematch_id` is set; in PvC one click on **Rematch** opens a new match against the computer; **Main menu** opens `/menu` |
| QS-U12 | A player creates a PvP match and an opponent joins later | React SPA, creator on the match view | The view shows "Waiting for an opponent" and the match ID to share, then shows whose turn it is without a reload | Cards and End Turn disabled while waiting; within one 2-second poll after the join "Your turn" (with the drawn card and 1 mana) or "Opponent's turn" is shown; without clipboard access the match ID is still selectable text |
| QS-U13 | A player wants to attack or heal with a card, by mouse, touch or keyboard | React SPA, the player's turn | Throwing the card onto the Attack or the Heal pile, or selecting it and choosing **Attack for N** / **Heal for N**, plays it on that target | Exactly one request with the chosen `target`; no request before a target is chosen; both ways work without an extra dependency; the healed player's bar shows "+N" |

### Frontend Security

| ID | Stimulus | Environment | Response | Measure |
|---|---|---|---|---|
| QS-S4 | The API answers `401` to a request from an authenticated page (token expired or invalid) | React SPA, shared API client | Session is cleared and the player is sent to `/login` | Token is `null` afterwards; login page shown; no retry loop |
| QS-S5 | A script inspects browser storage after login | React SPA in a browser | No JWT is found in `localStorage`, `sessionStorage` or cookies | Token exists only in the `auth.js` module variable (ADR-007) |

### Frontend Testability

| ID | Stimulus | Environment | Response | Measure |
|---|---|---|---|---|
| QS-T3 | Developer builds the `spa` Docker image | `frontend/Dockerfile` build stage | Vitest suite runs before `vite build`; a failing test fails the build | No image is produced with a failing frontend test |
| QS-T4 | A developer renames a CSS class or restructures markup | Component tests use labels and roles | Tests still pass as long as visible labels and roles are unchanged | Tests query by `getByLabelText` / `getByRole`; CSS classes are checked only for decoration without an accessible name (§8.6) |
