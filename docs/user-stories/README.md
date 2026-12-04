# Trading Card Game — User Story Inventory

## Bounded Contexts (Domains)

| Domain | Prefix | Source |
|--------|--------|--------|
| Identity | `IDENTITY` | `docs/architecture/05-building-block-view.md` §5.2 |
| Game | `GAME` | `docs/architecture/05-building-block-view.md` §5.3 |

---

## Pareto Analysis

> **20% of stories = 80% of system value.**
> 22 stories total → 20% = 4 stories. The core set stays at **3 stories (14% of the inventory)**: no fourth story meets the criteria, so none is promoted just to fill the quota. The four frontend stories added from the React SPA architecture (§5.4, §8.6) the three stories for the main menu, the rules guide and rematch (§5.3 Rematch flow, §5.4, §6.6, ADR-009), the story for random cards and waiting for the opponent (§5.3 Deck shuffle, Waiting for an opponent) and the story for attacking or healing with a card (ADR-010) are Supporting: they correct or improve existing features or make them easier to reach or replay, but none is needed for the MVP or blocks a core story. With 22 stories the core set is therefore slightly below the 20% guideline; it still delivers the MVP (an account, a token and a playable card) on which every Supporting story builds.
> Core is selected by applying all four criteria: (1) needed for MVP, (2) blocks other stories, (3) delivers the most user value, (4) exercises the most architecture components.

### Core Stories (~20% → ~80% value)

| ID | Title | Domain | Criteria met |
|----|-------|--------|--------------|
| IDENTITY-STORY-001 | Player Registration | Identity | MVP · blocks IDENTITY-002 + all GAME · no account = nothing works · Auth Blueprint + AuthService + PlayerRepository + bcrypt + SQLite |
| IDENTITY-STORY-002 | Player Login & JWT Issuance | Identity | MVP · blocks all GAME · no token = no match actions · TokenService + JWT |
| GAME-STORY-004 | Play a Card (mana deduction + damage) | Game | MVP · blocks GAME-005/006–009 · highest gameplay value · TurnEngine.play_card + MatchService + MatchRepository + CardPlayed + PlayerDamaged events |

### Supporting Stories (~80% → ~20% incremental value)

| ID | Title | Domain |
|----|-------|--------|
| GAME-STORY-001 | Create a Match | Game |
| GAME-STORY-002 | Join a Match | Game |
| GAME-STORY-003 | Start-of-Turn Phase (mana gain, refill, card draw) | Game |
| GAME-STORY-005 | End a Turn & Advance Active Player | Game |
| GAME-STORY-006 | Bleeding Out (draw from empty deck → 1 damage) | Game |
| GAME-STORY-007 | Overload (5-card hand → drawn card discarded) | Game |
| GAME-STORY-008 | Dud (0-mana card → no damage) | Game |
| GAME-STORY-009 | Win Condition (health ≤ 0 → match FINISHED) | Game |
| GAME-STORY-010 | Computer Opponent Turn (PvC greedy loop) | Game |
| GAME-STORY-011 | View Match State (hand, mana, health) | Game |
| IDENTITY-STORY-004 | Session & Navigation (route guard, header, logout, API client) | Identity |
| GAME-STORY-012 | Join a PvP Match from the UI | Game |
| GAME-STORY-013 | Game Board (card tiles, card backs, bars, CSS animations) | Game |
| GAME-STORY-014 | Match Outcome & Error Messages (game-over banner, error messages) | Game |
| GAME-STORY-015 | Main Menu (landing page after login, Play vs Computer, header link) | Game |
| GAME-STORY-016 | Rules Guide (public, illustrated rules page) | Game |
| GAME-STORY-017 | Rematch (new linked match in PvC and PvP, game-over actions) | Game |
| GAME-STORY-018 | Random Cards and Waiting for the Opponent (shuffled decks, no turn actions before the opponent joins) | Game |
| GAME-STORY-019 | Attack or Heal (card target, 3 mana per turn, random starting player, stronger computer) | Game |

---

## Story Bundles

Listed in implementation (dependency) order.

| ID | File | Bundle | Implementation |
|----|------|--------|----------------|
| **IDENTITY-STORY-001** | [identity.md](identity.md) | ✅ Done | ✅ Implemented (TDD, issue #11, PR #12) |
| **IDENTITY-STORY-002** | [identity.md](identity.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-001 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-002 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-003 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| **GAME-STORY-004** | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-005 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-006 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-007 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-008 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-009 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-010 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-011 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| IDENTITY-STORY-004 | [identity.md](identity.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-012 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-014 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-013 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-015 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-016 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-018 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-017 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #13) |
| GAME-STORY-019 | [game.md](game.md) | ✅ Done | ✅ Implemented (TDD, issue #15) |

**Implementation progress:** 22/22 stories implemented end to end with TDD (INFRA, BE, FE and E2E scenarios, one commit per scenario).

The frontend stories follow their dependency order: IDENTITY-STORY-004 provides the route guard, session module and shared API client with the error-message table that the others use; GAME-STORY-012 (join) only extends the Matches page; GAME-STORY-014 fixes the functional gaps of the match view (finished matches, events, errors, TD-07) before GAME-STORY-013 restyles the same view as a game board, whose tests rely on the labels and roles that are already in place (QS-T4). GAME-STORY-015 (main menu) comes next because the guide's back link and the game-over action **Main menu** lead to `/menu`; GAME-STORY-016 (guide) only needs the menu and the shared card tiles; GAME-STORY-018 (random cards and waiting) comes before GAME-STORY-017 because it fixes defects in the match factory and the match page that rematch reuses; GAME-STORY-017 (rematch) comes last because it needs the persisted `winner_id` and banner of GAME-STORY-014 and the menu of GAME-STORY-015.

---

## Scope decisions

- **IDENTITY-STORY-003 (Authenticated Request Rejection) is not a separate story.** Rejecting requests with a missing, malformed or expired JWT is a cross-cutting concern, not a user-facing feature: every match endpoint requires a valid JWT (`docs/architecture/08-crosscutting-concepts.md` — §8.1 Request authentication). It is implemented as the `require_auth` decorator inside GAME-STORY-001 (GAME-BE-001.1, `401 Unauthorized` for missing, expired or invalid tokens) and is reused by every later match endpoint. The ID stays reserved; the SPA session story added later is therefore IDENTITY-STORY-004.
- **Frontend stories (IDENTITY-STORY-004, GAME-STORY-012 to GAME-STORY-014)** cover every building block marked *Planned* in `docs/architecture/05-building-block-view.md` — §5.4 and §8.6 (TD-07). The backend endpoints already exist, so IDENTITY-STORY-004 and GAME-STORY-013 have no BE sub-stories. Two backend changes decided in the architecture are part of the stories that need them: GAME-BE-012.1 rejects joining a match you already sit in (`409 CANNOT_JOIN_OWN_MATCH`, §5.3 Join flow, QS-S6), and GAME-BE-014.1 persists `winner_id` on the `Match` aggregate and returns it in every match view (ADR-008, QS-C7), each with an API-level pytest E2E scenario. The INFRA sub-stories reuse the `spa` container and its Vitest build stage (IDENTITY-INFRA-004.5) and, for the backend tests, the `kata-tests` image (GAME-INFRA-004.5). The inventory now has 17 stories.
- **Main menu, rules guide and rematch (GAME-STORY-015 to GAME-STORY-017)** come from the architecture change a08d513 (§5.3 Rematch flow, §5.4 MenuPage / GuidePage / game-over actions, §6.6, ADR-009, QS-C8 to QS-C10, QS-S7, QS-U9 to QS-U11). GAME-STORY-015 and GAME-STORY-016 are frontend-only (the menu reuses `POST /matches`, the guide calls no endpoint). GAME-STORY-017 adds the backend of ADR-009 (`rematch_id` on the `Match` aggregate without a data migration, `MatchService.rematch`, a conditional link in one transaction, `POST /matches/{id}/rematch` with `409 MATCH_NOT_FINISHED`) with API-level pytest E2E scenarios, and the game-over actions with PvP rematch polling in the SPA. GAME-STORY-015 changes the landing page after login from `/matches` to `/menu`; the affected scenarios IDENTITY-FE-002.1-S1, IDENTITY-STORY-004-S2 and the description of IDENTITY-FE-004.3 carry a change note in [identity.md](identity.md). The inventory now has 20 stories.
- **Random cards and waiting for the opponent (GAME-STORY-018)** comes from an audit against the original kata, which found that the decks were never shuffled, that a PvP match could be locked before the opponent joined, and that the creator's match page did not notice the join. One story covers all three because each fix is small. The guide sentences of GAME-STORY-016 that change carry a change note in [game.md](game.md). The inventory now has 21 stories.
- **Attack or heal (GAME-STORY-019)** changes the rules of the kata on purpose (ADR-010): a player gains 3 mana per turn instead of a full refill, a card attacks the opponent or heals its player, and the starting player is random. With the kata rules the starting player won most matches and the player had no real decision to make. The new rules replace the old ones in every match; there is no classic mode. Existing scenarios whose expectations or test setup change are listed in the story and carry a change note in [game.md](game.md). The inventory now has 22 stories.
- **The event log (GAME-FE-014.2) was removed from the match view** at the user's request after GAME-STORY-014 was implemented. Its code and tests were removed in ee00406; GAME-FE-014.2 and its scenarios GAME-FE-014.2-S1 to S4 are marked *Withdrawn* in [game.md](game.md), and GAME-STORY-014-S1/S2 and GAME-FE-014.1-S3 now check that no event log is shown. GAME-STORY-014 stays implemented. Domain events still drive the board of GAME-STORY-013 (play area, damage indicator); the architecture marks QS-U5 as withdrawn.

---

## Pareto Progress

📊 **Pareto Progress**: 3/3 core stories written (100% of core stories)
🎯 **Core functionality coverage**: ~80% of 80% target  _(formula: 3/3 × 80%)_

Supporting stories: 19/19 written, 19/19 implemented. The 4 frontend stories, the 3 stories for the main menu, the guide and rematch, GAME-STORY-018 and GAME-STORY-019 are Supporting and add no core story, so the core coverage stays at 3/3.
