# Trading Card Game

A web implementation of the [Trading Card Game kata](https://codingdojo.org/kata/TradingCardGame/),
built in the course **Agentic SDLC: Building a Software Factory** with a set
of AI agents that cover the whole software development lifecycle:
architecture (arc42 + C4), user stories (DDD + Pareto), CI/CD (Docker +
GitHub Actions) and strict TDD/BDD.

📖 **Documentation:** https://bagi002.github.io/agentic-sdlc-blagoje-milosevic/

## What the kata solves

Two players fight with cards. Each player starts with 30 health,
0 mana slots and a deck of 20 cards with mana costs
`0,0,1,1,2,2,2,3,3,3,3,4,4,4,5,5,6,6,7,8`, and draws 3 random starting cards.
A random player takes the first turn.

- At the start of a turn the active player gains one mana slot (max 10) and
  3 mana (never more than the slots), and draws one card.
- Playing a card costs its mana and either deals that much damage to the
  opponent or heals the player by that much, up to 30 health.
- **Bleeding Out:** drawing from an empty deck costs 1 health instead.
- **Overload:** a card drawn into a hand of 5 cards is discarded.
- **Dud:** a 0-mana card deals no damage and heals nothing.
- A player whose health drops to 0 or below loses.

### Changes to the kata rules

The direct game mechanics differ slightly from the original kata, to make the
game and its matches more dynamic:

- **Mana:** refilled completely every turn → 3 mana per turn, and unspent mana
  is kept.
- **Cards:** only damage the opponent → attack the opponent or heal yourself.
- **First turn:** starting player not specified → chosen at random in every
  match.

All other rules are those of the kata, which itself suggests healing cards as
an extra rule. The reasons are in ADR-010 of the
[architecture decisions](https://github.com/bagi002/agentic-sdlc-blagoje-milosevic/blob/main/docs/architecture/09-architecture-decisions.md).

## Features

- Registration and login (bcrypt passwords, HS256 JWT).
- Main menu and an illustrated guide to the rules.
- Create a match against another player (PvP) or against the computer (PvC);
  a second player joins a PvP match by its id.
- Rematch after a finished match; in PvP both players land in the same new match.
- Two-phase turns: the start of turn runs automatically, then the player plays
  cards one by one and ends the turn.
- Computer opponent: it uses as much mana as it can, heals itself when its
  health is low, and attacks if it can win at once. Its turn runs inside the
  human's end-turn request.
- Cards are played by throwing them onto the Attack pile or the Heal pile, or by
  selecting a card and then a pile.
- Game board with your hand as card tiles, the opponent's cards face down,
  health and mana bars, and CSS animations (off with reduced motion).

## Tech stack and architecture

| Layer | Technology |
|-------|------------|
| Frontend | React 18 SPA (Vite), served by Nginx |
| Backend | Python 3.12, Flask, Gunicorn |
| Data | SQLite on a Docker volume (explicit migrations) |
| Auth | bcrypt + PyJWT (HS256), `require_auth` decorator |
| Tests | pytest (unit, end-to-end, infra smoke), Vitest + React Testing Library |
| Delivery | Docker, Docker Compose, GitHub Actions |

The backend is a modular monolith with two DDD bounded contexts:

- **Identity** — `Player`, `PlayerRepository`, `AuthService`, `TokenService`,
  Auth Blueprint (`/auth/register`, `/auth/login`).
- **Game** — `Match` aggregate, pure `TurnEngine` (`begin_turn`, `play_card`,
  `end_turn`), `ComputerAI`, `MatchService`, `MatchRepository`, Match Blueprint
  (`/matches`, `/matches/{id}`, `/matches/{id}/join`, `/matches/{id}/cards`,
  `/matches/{id}/end-turn`, `/matches/{id}/rematch`). Domain events (`CardPlayed`, `PlayerDamaged`,
  `PlayerHealed`, `BleedingOut`, `CardDiscarded`, `TurnEnded`, `GameWon`) are returned in the
  API response.

Docker Compose runs two containers: `spa` (Nginx serving the React build and
proxying `/api/*`) and `api` (Gunicorn + Flask, SQLite on the `tcg_data`
volume). The full arc42 documentation with C4 and sequence diagrams is in
[`docs/architecture/`](https://github.com/bagi002/agentic-sdlc-blagoje-milosevic/tree/main/docs/architecture) and on the documentation site.

## Build and run locally

The only requirement is Docker with Docker Compose v2. On a computer without it,
`./start.sh` offers to install it (Linux), or run `./setup.sh` yourself.

```bash
./start.sh          # build and start the game, then open http://localhost
./start.sh stop     # stop it (match data stays on the tcg_data volume)
./start.sh logs     # follow the logs
```

`start.sh` generates a random `JWT_SECRET` for the run if none is set. To use
your own key, or to run Compose directly:

```bash
JWT_SECRET=<your-secret> docker compose up --build
```

The whole game also runs in a single container, with plain `docker build` and
`docker run`; open http://localhost:8080 (the data is gone when it stops):

```bash
docker build -f Dockerfile.game -t trading-card-game .
docker run --rm -p 8080:80 trading-card-game
```

## Run the tests

The root `Dockerfile` builds the kata and runs the whole Python test suite
(unit and end-to-end):

```bash
docker build -t kata-tests .
docker run --rm kata-tests
```

The infra smoke tests in `tests/infra/` start the real Docker Compose stack, so
they are skipped inside the `kata-tests` container and run in the
`infra-smoke` CI job (or on the host with `pytest tests/infra -v`).

Frontend tests (Vitest), in Docker:

```bash
docker run --rm --user $(id -u):$(id -g) -e HOME=/tmp \
  -v $(pwd)/frontend:/app -w /app node:20-alpine sh -c "npm ci && npm test"
```

Every push runs three CI jobs: `build-and-test` (pytest in Docker),
`fe-test` (Vitest) and `infra-smoke` (Docker Compose + Nginx). The
documentation site is rebuilt and deployed to GitHub Pages by
`docs-deploy.yml`.

## How it was built

Each user story was implemented with strict TDD: one test at a time, RED →
GREEN → REFACTOR, one commit per GREEN scenario with the Story/Scenario ID in
the commit message (for example
`#13 feat(game): implement GAME-STORY-004-S1 ...`). Tests are named after
their scenario and use GIVEN-WHEN-THEN comments. When a test was GREEN on the
first run, RED was proven by mutation and recorded in the commit body.

The agents live in [`.kiro/agents/`](https://github.com/bagi002/agentic-sdlc-blagoje-milosevic/tree/main/.kiro/agents):

| Agent | Role |
|-------|------|
| `git-agent` | Issues, branches, commits, pull requests |
| `architecture-agent` | arc42 documentation and C4 diagrams |
| `requirements-agent` | User stories with FE/BE/INFRA decomposition and Pareto prioritization |
| `cicd-agent` | Dockerfile and GitHub Actions pipeline |
| `tdd-bdd-agent` | Strict RED-GREEN-REFACTOR implementation |
| `story-orchestrator` | Runs the story loop: hands one story at a time to `tdd-bdd-agent`, verifies GREEN, updates the inventory ([run log](https://github.com/bagi002/agentic-sdlc-blagoje-milosevic/blob/main/docs/orchestrator/run-log.md)) |

Story inventory and progress: [`docs/user-stories/README.md`](https://github.com/bagi002/agentic-sdlc-blagoje-milosevic/blob/main/docs/user-stories/README.md).

## Project structure

```text
.
├── src/
│   ├── identity/          # Identity bounded context (players, auth, JWT)
│   ├── game/              # Game bounded context (match, turn engine, computer AI)
│   └── wsgi.py            # Gunicorn entry point: migrations + app wiring
├── tests/
│   ├── identity/  game/   # unit tests
│   ├── e2e/               # end-to-end tests against the real app and SQLite
│   └── infra/             # Docker Compose smoke tests
├── frontend/              # React 18 SPA (pages, tests, Nginx config, Dockerfile)
├── docs/
│   ├── architecture/      # arc42 chapters + PlantUML/SVG diagrams
│   ├── user-stories/      # story inventory and story bundles
│   ├── orchestrator/      # story orchestrator run log
│   └── conf.py, index.rst # Sphinx documentation site
├── .kiro/agents/          # AI agents
├── .github/workflows/     # ci.yml, docs-deploy.yml
├── Dockerfile             # build + run the test suite
├── Dockerfile.game        # the whole game in one container
├── docker-compose.yml     # spa + api
├── setup.sh               # install Docker if it is missing
└── start.sh               # run the game locally
```

## Course progress

- [x] Module 1: Git — workflow agent
- [x] Module 2: Software Architecture — arc42 design agent
- [x] Module 3: Software Requirements — user story derivation agent
- [x] Module 4: CI/CD — deployment pipeline agent
- [x] Module 5: TDD/BDD — multi-agent test system
- [x] Module 6: Final Project — individual kata using all agents

## Author

Blagoje Milošević — [@bagi002](https://github.com/bagi002)

## License

[MIT](https://github.com/bagi002/agentic-sdlc-blagoje-milosevic/blob/main/LICENSE)
