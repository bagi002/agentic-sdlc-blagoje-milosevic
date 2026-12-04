# Chapter 12: Glossary

Terms are listed alphabetically. Domain terms reflect the kata's ubiquitous language; architectural terms reflect the design decisions in this document.

---

| Term | Definition |
|---|---|
| **Active Player** | The player whose turn it is. At any point in a match exactly one player is active. |
| **Aggregate** | A DDD pattern: a cluster of domain objects treated as a single unit with one root entity. `Match` is the aggregate root of the Game bounded context. |
| **API Client** | The shared frontend module (`frontend/src/api.js`) that sends every SPA request to `/api/*`, adds the `Bearer` token, and maps HTTP error responses to user-readable messages (§8.6). |
| **App Header** | The bar shown on authenticated SPA pages with a Main menu link, the logged-in player's name and a Logout button. |
| **Bcrypt** | A password-hashing algorithm used to store player passwords. Adaptive: its work factor can be increased without invalidating stored hashes. |
| **Bleeding Out** | Special rule: if the active player's deck is empty when they would draw a card at the start of their turn, they take 1 damage instead of drawing. |
| **Bounded Context** | A DDD boundary within which a particular domain model and language apply. This system has two: Identity and Game. |
| **Card** | The fundamental game object. Each card has a mana cost. Playing a card deals damage to the opponent or heals its player by its mana cost (see also: Target, Dud). |
| **Card Back** | The face-down card shown in the opponent's hand on the game board; one per card of the opponent's `hand_size`, without any card value. |
| **Card Tile** | The visual representation of a card in the SPA: a small face-up tile showing the card's mana cost and damage; dragging or clicking a tile in the hand starts playing the card (see also: Target). |
| **ComputerAI** | The module that decides which card the computer opponent plays next. It uses a greedy strategy: it spends as much mana as possible and chooses between attacking and healing. `MatchService` plays the card and asks again until no card is affordable. |
| **Deck** | The 20-card draw pile each player starts with, shuffled per player when the match is created (§5.3 Deck shuffle). Cards are drawn from the deck at the start of each turn. The fixed deck composition (mana costs: 0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8) is defined by the kata. |
| **Domain Event** | Something that happened in the domain, named in the past tense (e.g. `CardPlayed`, `TurnEnded`). Events are raised by `TurnEngine`, accumulated on the `Match` aggregate, and included in the API response. They are in-process and not persisted. |
| **Dud** | Special rule: a card with a mana cost of 0 deals no damage and restores no health when played. The mana cost (0) is still deducted. |
| **Event Log** | *Dropped.* A once-planned part of the match view that would have listed the domain events as readable lines; removed on the user's decision. Domain events now feed only the board animations, the damage indicator and the play area (§8.6). |
| **Flask Blueprint** | A Flask mechanism for grouping related routes. The system uses two: `Auth Blueprint` (Identity context) and `Match Blueprint` (Game context). |
| **Game (Bounded Context)** | The bounded context responsible for match lifecycle, turn engine, rule enforcement, and computer AI. Its aggregate root is `Match`. |
| **Game Board** | The layout of the match view: opponent hand (card backs) at the top, play area with the Attack pile and the Heal pile in the centre, the player's hand (card tiles), health and mana bars at the bottom. |
| **Game-Over Banner** | The message in the match view shown when `Match.status` is `FINISHED` ("You won" / "You lost"); all match controls are disabled. The Rematch and Main menu buttons are under it. |
| **GameWon** | Domain event raised when a player's health reaches 0 or below. Can be raised by `TurnEngine.play_card` (after damage) or `TurnEngine.begin_turn` (after Bleeding Out). Causes `Match.status` to be set to `FINISHED` and `Match.winner_id` to be stored (the event itself is not persisted). |
| **Greedy Strategy** | The ComputerAI's decision rule: always play the affordable cards that use the most mana. See ComputerAI and §5.3 Computer strategy. |
| **Guide** | The public SPA page `/guide` that explains the game rules visually (goal, deck, start, turn, card play, Bleeding Out, Overload, Dud, winning, PvC vs PvP) with card tiles. Static content: no API call, no session needed. |
| **Hand** | The cards a player holds and can play on their turn. Maximum 5 cards. Cards that would exceed this limit are discarded (see: Overload). |
| **Health** | A player's hit points. Each player starts with 30 HP. Health decreases when the opponent attacks or when Bleeding Out fires, and increases when the player heals, up to 30. A player whose health reaches 0 or below loses. |
| **Identity (Bounded Context)** | The bounded context responsible for player registration, login, and JWT token lifecycle. Its key entity is `Player`. |
| **JWT (JSON Web Token)** | A signed, stateless token issued by `TokenService` on successful login. Encodes `player_id` and an expiry claim. Presented as a `Bearer` token on every protected request. |
| **Join (a match)** | Taking the empty second seat of a PvP match with `POST /matches/{id}/join`. A player who already sits in the match cannot join it (`409 CANNOT_JOIN_OWN_MATCH`). |
| **Logout** | Clearing the in-memory session in the SPA and returning to `/login`. The JWT itself is not revoked (see R-02). |
| **Main Menu** | The guarded SPA page `/menu`, the landing page after login and the target of `/` with a session. Entries: Play vs Computer, Play vs Player, Guide, Log out; the App Header links to it. |
| **Mana** | The resource spent to play cards. At the start of each turn, a player gains 3 mana, but never holds more than their number of mana slots. Unspent mana is kept. Playing a card costs mana equal to the card's mana cost. |
| **Mana Slot** | A permanent mana capacity unit. Each player starts with 0 mana slots. One slot is gained at the start of each turn, up to a maximum of 10. The slots limit how much mana the player can hold. |
| **Match** | A single game between two players (PvP or PvC). The `Match` aggregate root tracks all game state: both players' health, mana, deck and hand, the active player, the match phase and status, and, once the match is finished, the `winner_id` and the `rematch_id` of a rematch. |
| **Match Blueprint** | The Flask Blueprint that exposes the Game context's REST endpoints: `GET /matches/{id}`, `POST /matches`, `POST /matches/{id}/join`, `POST /matches/{id}/cards`, `POST /matches/{id}/end-turn`, and `POST /matches/{id}/rematch`. |
| **Opening Hand** | The 3 random cards (the first 3 of the shuffled deck) dealt to each player before the first turn begins. |
| **Overload** | Special rule: if a player's hand already holds 5 cards when a card would be drawn, the new card is discarded. The hand stays at 5. |
| **Phase** | The current state within an active turn. `AWAITING_START`: the active player's `begin_turn` has not yet run (used at match creation and briefly between turns). `PLAY`: `begin_turn` has completed and the active player may play cards. When `Match.status` is `FINISHED`, phase is irrelevant. |
| **Player** | A registered human user. Identified by a `player_id` (UUID). Participates in matches as either the active player or the opponent. |
| **PlayerState** | A value object within the `Match` aggregate that holds the state of one participant: player ID, health, mana slots, current mana, deck, and hand. |
| **Polling** | The mechanism by which the SPA discovers a turn change, a joined opponent or a PvP rematch: it periodically calls `GET /matches/{id}` while the player cannot act (§8.6). No push mechanism is implemented (see TD-01). |
| **PvC (Player vs Computer)** | A game mode in which one human player faces the computer opponent. The computer's turn runs synchronously inside the human's end-turn request. |
| **PvP (Player vs Player)** | A game mode in which two human players take turns. Each player uses their own browser session. |
| **Reduced Motion** | The `prefers-reduced-motion` user setting. When it is `reduce`, the SPA switches off its CSS animations while showing the same state. |
| **Rematch** | A new match started from a finished one with `POST /matches/{id}/rematch` (ADR-009): same mode, same two players already seated, random starting player. Its ID is stored as `rematch_id` on the finished match; asking again returns the same match, so both PvP players meet in it. |
| **rematch_id** | Field of the `Match` aggregate and of the match view: the `match_id` of the rematch started from this finished match, otherwise `null`. Stored in the JSON state; missing in older rows means `null` (ADR-009). |
| **Repository** | An infrastructure-layer class that abstracts database access. `PlayerRepository` and `MatchRepository` are the two repositories; apart from the migrations, they are the only code that executes SQL. |
| **Route Guard** | A wrapper route in the SPA that redirects to `/login` when no session token is held. Wraps `/menu`, `/matches` and `/matches/:id`; `/guide` stays public. A navigation aid, not an authorisation control. |
| **Session Module** | `frontend/src/auth.js`: holds the JWT and the username in module variables — in memory only, lost on page reload. |
| **SPA (Single-Page Application)** | The React 18 frontend: one HTML page whose screens are switched client-side by React Router. Served by nginx in the `spa` container. |
| **Starting Player** | The player who takes the first turn of a match. Chosen at random when both seats are taken (§5.3 Starting player). |
| **Target** | What a played card affects: `opponent` (attack) or `self` (heal). |
| **Turn** | One player's complete action cycle: start of turn (mana slot gain, 3 mana, card draw) followed by zero or more card plays, followed by end of turn. |
| **TurnEngine** | The domain module that implements all game rules as pure functions: `begin_turn`, `play_card`, and `end_turn`. It has no I/O imports and can be tested entirely in memory. |
| **Waiting for an Opponent** | The state of a PvP match whose second seat is still empty. Cards cannot be played and the turn cannot be ended until an opponent joins (`409 WAITING_FOR_OPPONENT`). Not a stored status: it follows from the empty seat. |
| **winner_id** | Field of the `Match` aggregate and of the match view: the `player_id` of the winner once `status` is `FINISHED`, otherwise `null`. Persisted, so the winner is known after a reload (ADR-008). |
| **Win Condition** | A player wins when their opponent's health reaches 0 or below. Checked after every `play_card` call and after every `begin_turn` call (to catch Bleeding Out deaths at the start of a turn). |
