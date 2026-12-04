# Chapter 4: Solution Strategy

## 4.1 Overview

The table below maps each top-priority quality goal to the architectural decision that addresses it.

| Quality Goal | Architectural Approach |
|---|---|
| **Correctness** | Pure-function domain layer; all game rules implemented as side-effect-free Python; every rule covered by pytest tests derived from the Gherkin scenarios of the user stories |
| **Testability** | Strict layered architecture — domain layer has zero imports from Flask or SQLite; exercised entirely in memory |
| **Maintainability** | Domain-Driven Design: one bounded context per concern; ubiquitous language in code matches the kata terminology |
| **Security** | Internal auth service issues session tokens (bcrypt + signed token); all match endpoints verify token and player identity before acting |
| **Usability** | React SPA handles all turn sequencing; players never interact with raw API responses |

## 4.2 Architectural Style: Layered + Domain-Driven

The system uses a **four-layer architecture** within a single deployable Flask application:

```
┌──────────────────────────────────┐
│         Presentation Layer       │  React 18 SPA (browser)
├──────────────────────────────────┤
│           API Layer              │  Flask routes + request/response serialisation
├──────────────────────────────────┤
│          Domain Layer            │  Pure Python — game rules, entities, domain events
├──────────────────────────────────┤
│       Infrastructure Layer       │  SQLite repositories
└──────────────────────────────────┘
```

The domain layer is the centrepiece. It knows nothing about HTTP, databases, or tokens. Flask and SQLite are infrastructure details that plug in around it.

## 4.3 Domain-Driven Design: Bounded Contexts

The domain is split into two bounded contexts. Each has its own model, its own database tables, and its own Flask blueprint.

| Bounded Context | Responsibility | Key Entities |
|---|---|---|
| **Identity** | Player registration, login, session token lifecycle | `Player` |
| **Game** | Match lifecycle, turn engine, rule enforcement, computer AI | `Match`, `PlayerState`, `Card` |

The two contexts communicate in one direction only: the Game context reads the authenticated player identity (player ID) from the session token validated by the Identity context. No direct object references cross the boundary.

## 4.4 Technology Choices

| Concern | Choice | Reason |
|---|---|---|
| Backend language | Python 3.12 | TC-01 |
| REST framework | Flask | TC-02; minimal overhead for a small API surface |
| Frontend | React 18 SPA | TC-03 |
| Database | SQLite | TC-04; single file, zero server, sufficient for the low number of concurrent matches expected at kata scale |
| Password hashing | bcrypt | Industry-standard adaptive hash; resists brute-force as hardware improves |
| Session tokens | Signed JWT (HS256, `PyJWT`) | Stateless verification on every request; no server-side session store needed |
| Testing | pytest | TC-05; the tests are plain pytest functions named after the Gherkin scenarios of the user stories (pytest-bdd is not used yet, TD-10) |
| Containerisation | Docker + Docker Compose | TC-06; one command starts the full stack locally |
| Computer opponent | Greedy AI (spend as much mana as possible; heal only at low health) | Simple, deterministic, correct; no external dependency |
| Frontend routing | React Router 6 (`BrowserRouter`) | Client-side routes for the six screens; nginx falls back to `index.html` for deep links (ADR-007) |
| Frontend build and tests | Vite 6 + Vitest + React Testing Library (jsdom) | Fast build; component tests run inside the frontend Docker build stage |
| Frontend styling | One global stylesheet with CSS variables, no UI framework | Small UI surface; no extra dependency (ADR-007) |

## 4.5 Key Architectural Decisions (summary)

Full ADRs are in Chapter 9. The decisions with the widest impact are:

| Decision | Choice |
|---|---|
| Authentication mechanism | Internal bcrypt + JWT; no external IdP |
| Domain isolation | Domain layer is a pure Python package with no I/O imports |
| Persistence strategy | Repository pattern wrapping SQLite; domain objects never touch SQL directly |
| Computer opponent | Stateless greedy function; plug-in via the same `PlayerState` interface as a human |
| API design | REST; one blueprint per bounded context (`/auth`, `/matches`) |
| Frontend architecture | Thin React SPA: router + page components + in-memory session module; no global state library; JWT in memory only (ADR-007) |

## 4.6 Frontend Strategy

The React SPA is a **thin client**: every game rule is decided by the Flask API and the SPA only renders the state it receives (see §5.4).

- **Server is the source of truth.** Each page fetches the match state from the API and renders it; the SPA never recomputes mana, damage, healing or win conditions. The hand on screen is always the hand returned by the API.
- **Page-level state.** Each page keeps its own state with React hooks (`useState`, `useEffect`). There is no global store (Redux, Zustand, Context); the only shared state is the session (token and username) in `auth.js`.
- **Same-origin API.** The SPA calls relative `/api/*` URLs. nginx in the `spa` container proxies them to the Flask API, so there is no CORS configuration.
- **Polling instead of push.** The match view polls `GET /matches/{id}` while the player cannot act: on the opponent's turn and while a PvP match waits for an opponent. A finished PvP match is polled for a rematch (TD-01, §8.6).
- **Shared building blocks.** A route guard for the authenticated pages, one API client with error mapping (§8.6) and one global stylesheet are used by all pages.
- **Game board.** The match view shows the player's hand as card tiles at the bottom and the opponent's hand as face-down card backs at the top, with plain-CSS animations that respect `prefers-reduced-motion`. There is no event log (dropped on the user's decision).
