# IDENTITY-STORY-001: Player Registration

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (White-Box); `docs/architecture/06-runtime-view.md` — §6.1 Player Registration
**Pareto**: Core

```
AS A new player
I WANT to register an account with a username and password
SO THAT I can log in and participate in matches
```

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Successful registration

**Scenario ID**: IDENTITY-STORY-001-S1

**GIVEN**
* the system is running
* no account with username `alice` exists

**WHEN**
* the player submits `POST /auth/register` with `{ "username": "alice", "password": "Secret123" }` <!-- pragma: allowlist secret -->

**THEN**
* the response status is `201 Created`
* a `Player` row exists in the `players` table for username `alice`
* the stored password is a bcrypt hash, not the plain-text value
* no JWT token is returned in the response

---

### SCENARIO 2: Duplicate username rejected

**Scenario ID**: IDENTITY-STORY-001-S2

**GIVEN**
* an account with username `alice` already exists

**WHEN**
* a second `POST /auth/register` is submitted with the same username `alice`

**THEN**
* the response status is `409 Conflict`
* the response body contains `{ "error": { "code": "USERNAME_TAKEN", ... } }`
* the `players` table still has exactly one row for `alice`

---

### SCENARIO 3: Missing field rejected

**Scenario ID**: IDENTITY-STORY-001-S3

**GIVEN**
* the system is running

**WHEN**
* `POST /auth/register` is submitted with `{ "username": "alice" }` (no `password` field)

**THEN**
* the response status is `400 Bad Request`
* the response body names the missing `password` field

---

## INFRA Stories

### IDENTITY-INFRA-001.1: Deploy the Identity service container

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers; §7.3 Docker Compose Structure

Deploy the `api` container (Python 3.12-slim + Gunicorn) and the `spa` container (nginx:alpine) via Docker Compose so that `POST /api/auth/register` is reachable from the host through the Nginx reverse proxy on port 80.

#### SCENARIO 1: Both containers start and the register endpoint is reachable

**Scenario ID**: IDENTITY-INFRA-001.1-S1

**GIVEN**
* `docker-compose.yml` defines the `spa` service (nginx:alpine, port 80, `depends_on: api`) and the `api` service (python:3.12-slim, Gunicorn, `JWT_SECRET` environment variable, `tcg_data` volume mounted at `/data`, internal port 5000)
* the `spa` Nginx configuration reverse-proxies all `/api/*` requests to the `api` container on port 5000

**WHEN**
* `docker compose up --build` is executed

**THEN**
* both the `spa` and `api` containers are running
* `POST http://localhost:80/api/auth/register` with a valid JSON body returns a response (any HTTP status from the application, confirming the full proxy path is live)

---

### IDENTITY-INFRA-001.2: Create the `players` table with an explicit migration

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context; `docs/architecture/02-constraints.md` — CV-05 Explicit migrations

Create the `players` SQLite table via an explicit migration script that runs at container startup. The schema must include `player_id` (UUID, primary key), `username` (text, unique, not null), and `hashed_password` (text, not null).

#### SCENARIO 1: Migration creates the table on a fresh database

**Scenario ID**: IDENTITY-INFRA-001.2-S1

**GIVEN**
* the `tcg_data` volume contains no `tcg.db` file (first run)

**WHEN**
* the `api` container starts and executes the migration script

**THEN**
* `tcg.db` exists on the volume
* `PRAGMA table_info(players)` returns columns `player_id`, `username`, `hashed_password`
* a `UNIQUE` constraint exists on `username`

#### SCENARIO 2: Migration is idempotent on restart

**Scenario ID**: IDENTITY-INFRA-001.2-S2

**GIVEN**
* `tcg.db` already contains the `players` table with one row

**WHEN**
* the `api` container is restarted and the migration script runs again

**THEN**
* the existing row is still present
* no error is raised (`CREATE TABLE IF NOT EXISTS` semantics)

---

### IDENTITY-INFRA-001.3: Domain events — not applicable for registration

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; `docs/architecture/09-architecture-decisions.md` — ADR-004

The registration flow does not raise any domain events. Domain events are defined for the Game bounded context only (`CardPlayed`, `TurnEnded`, `GameWon`, etc.). No event infrastructure is required for this story.

---

### IDENTITY-INFRA-001.4: Structured logging for registration requests

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

Configure Python's `logging` module at `api` startup to write `INFO`-level entries for each registration request and `ERROR`-level entries with stack traces for unexpected failures. In production (`FLASK_ENV=production`) log lines are JSON objects on stdout; in development they are human-readable.

#### SCENARIO 1: Successful registration emits an INFO log

**Scenario ID**: IDENTITY-INFRA-001.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a successful `POST /auth/register` request is processed

**THEN**
* stdout contains a JSON log line at level `INFO` that includes the event name (e.g. `player_registered`) and does **not** include the plain-text password or any hash

#### SCENARIO 2: Passwords are never logged

**Scenario ID**: IDENTITY-INFRA-001.4-S2

**GIVEN**
* the `api` container is running

**WHEN**
* any registration request (successful or failed) is processed

**THEN**
* no log line at any level contains the plain-text password or the bcrypt hash

---

### IDENTITY-INFRA-001.5: Docker build and test-suite execution pipeline

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview; §7.4 Local Development

Verify the Module 4 build-and-test process for the Identity domain: `docker build -t kata-tests .` produces a valid image and `docker run --rm kata-tests` runs the pytest suite inside the container. Covers: the Dockerfile builds; `requirements.txt` lists the needed packages; the `src/` and `tests/` structure supports pytest discovery; the container exits with code 0 when all tests pass.

#### SCENARIO 1: Dockerfile builds successfully

**Scenario ID**: IDENTITY-INFRA-001.5-S1

**GIVEN**
* the workspace contains a `Dockerfile`, `requirements.txt`, `src/`, and `tests/` at the project root

**WHEN**
* `docker build -t kata-tests .` is executed

**THEN**
* the image `kata-tests` is created with exit code 0
* all layers complete without error, including `pip install --no-cache-dir -r requirements.txt`

#### SCENARIO 2: Dependencies install correctly from requirements.txt

**Scenario ID**: IDENTITY-INFRA-001.5-S2

**GIVEN**
* `requirements.txt` exists at the project root and lists `pytest`, `flask`, and `bcrypt`

**WHEN**
* the Docker image build executes the `pip install` layer

**THEN**
* all packages listed in `requirements.txt` install without version conflicts or missing-dependency errors

#### SCENARIO 3: Project structure supports pytest discovery

**Scenario ID**: IDENTITY-INFRA-001.5-S3

**GIVEN**
* the image contains `src/` and `tests/`
* `tests/` contains at least one Identity domain test file

**WHEN**
* pytest runs with `pytest tests/ -v --tb=short` inside the container

**THEN**
* pytest discovers the Identity domain tests under `tests/` without `ModuleNotFoundError` for modules under `src/`

#### SCENARIO 4: Test suite runs and exits zero inside the container

**Scenario ID**: IDENTITY-INFRA-001.5-S4

**GIVEN**
* the `kata-tests` image has been built successfully

**WHEN**
* `docker run --rm kata-tests` is executed (default `CMD ["pytest", "tests/", "-v", "--tb=short"]`)

**THEN**
* the container exits with code 0
* pytest output shows the Identity domain tests passed

---

## BE Stories

### IDENTITY-BE-001.1: `PlayerRepository` — save and unique-check

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (PlayerRepository component)

Implement `PlayerRepository.save(player: Player) -> None` and `PlayerRepository.exists_by_username(username: str) -> bool`. `save` inserts a new row into `players`; `exists_by_username` queries for an existing row. All SQL is confined to this class (CV-04).

#### SCENARIO 1: Save a new player

**Scenario ID**: IDENTITY-BE-001.1-S1

**GIVEN**
* an in-memory SQLite database with the `players` table created
* a `Player` entity with `player_id=UUID("...")`, `username="alice"`, `hashed_password="$2b$..."`

**WHEN**
* `PlayerRepository.save(player)` is called

**THEN**
* a row exists in `players` with the correct `player_id`, `username`, and `hashed_password`

#### SCENARIO 2: Exists check returns True for a known username

**Scenario ID**: IDENTITY-BE-001.1-S2

**GIVEN**
* the `players` table contains a row for `alice`

**WHEN**
* `PlayerRepository.exists_by_username("alice")` is called

**THEN**
* the return value is `True`

#### SCENARIO 3: Exists check returns False for an unknown username

**Scenario ID**: IDENTITY-BE-001.1-S3

**GIVEN**
* the `players` table is empty

**WHEN**
* `PlayerRepository.exists_by_username("alice")` is called

**THEN**
* the return value is `False`

---

### IDENTITY-BE-001.2: `AuthService.register` — orchestration, hashing, uniqueness

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (AuthService component); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Registration and password storage

Implement `AuthService.register(username: str, password: str) -> None`. It calls `PlayerRepository.exists_by_username`; raises `UsernameTakenError` if taken; otherwise hashes the password with bcrypt and calls `PlayerRepository.save`. The domain layer never constructs HTTP responses.

#### SCENARIO 1: Register a new player

**Scenario ID**: IDENTITY-BE-001.2-S1

**GIVEN**
* `PlayerRepository.exists_by_username("alice")` returns `False`

**WHEN**
* `AuthService.register("alice", "Secret123")` is called

**THEN**
* `PlayerRepository.save` is called once with a `Player` whose `hashed_password` satisfies `bcrypt.checkpw("Secret123", hashed_password)`
* no exception is raised

#### SCENARIO 2: Duplicate username raises `UsernameTakenError`

**Scenario ID**: IDENTITY-BE-001.2-S2

**GIVEN**
* `PlayerRepository.exists_by_username("alice")` returns `True`

**WHEN**
* `AuthService.register("alice", "Secret123")` is called

**THEN**
* `UsernameTakenError` is raised
* `PlayerRepository.save` is **not** called

---

### IDENTITY-BE-001.3: `Auth Blueprint` — `POST /auth/register` endpoint

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (Auth Blueprint component); `docs/architecture/08-crosscutting-concepts.md` — §8.2 Error Handling; §8.4 Input Validation

Implement the Flask route `POST /auth/register`. It validates the request body (username: 3–32 chars, password: non-empty), calls `AuthService.register`, and maps `UsernameTakenError` → `409` and validation errors → `400`. All responses use the standard JSON envelope.

#### SCENARIO 1: Valid request returns 201

**Scenario ID**: IDENTITY-BE-001.3-S1

**GIVEN**
* the Flask test client is initialised
* `AuthService.register` is configured to succeed (no duplicate)

**WHEN**
* `POST /auth/register` is called with `{ "username": "alice", "password": "Secret123" }` <!-- pragma: allowlist secret -->

**THEN**
* response status is `201 Created`
* response body is `{}`

#### SCENARIO 2: Duplicate username returns 409

**Scenario ID**: IDENTITY-BE-001.3-S2

**GIVEN**
* `AuthService.register` raises `UsernameTakenError`

**WHEN**
* `POST /auth/register` is called with the duplicate username

**THEN**
* response status is `409 Conflict`
* response body matches `{ "error": { "code": "USERNAME_TAKEN", ... } }`

#### SCENARIO 3: Missing password field returns 400

**Scenario ID**: IDENTITY-BE-001.3-S3

**GIVEN**
* the Flask test client is initialised

**WHEN**
* `POST /auth/register` is called with `{ "username": "alice" }` (no `password`)

**THEN**
* response status is `400 Bad Request`
* response body names the `password` field as missing

---

## FE Stories

### IDENTITY-FE-001.1: Registration form

**Parent**: IDENTITY-STORY-001
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.2 Error Handling (HTTP status code mapping); `docs/architecture/01-introduction-and-goals.md` — §1.3 Quality Goals (Usability, priority 5)

Implement a React registration form with `username` and `password` fields and a submit button. On success (`201`) it navigates the user to the login page. On `409` it displays "Username already taken." On `400` it displays the field-level error returned by the API. The raw HTTP status code is never shown to the player.

#### SCENARIO 1: Successful registration navigates to login

**Scenario ID**: IDENTITY-FE-001.1-S1

**GIVEN**
* the user is on the `/register` page
* the API will return `201`

**WHEN**
* the user enters username `alice`, password `Secret123`, and clicks Submit

**THEN**
* the form makes `POST /api/auth/register` with the correct body
* the browser navigates to `/login`

#### SCENARIO 2: Duplicate username shows inline error

**Scenario ID**: IDENTITY-FE-001.1-S2

**GIVEN**
* the user is on the `/register` page
* the API will return `409`

**WHEN**
* the user submits the form

**THEN**
* the message "Username already taken." appears on the page
* the user remains on `/register`
* the HTTP status `409` is not visible in the UI

#### SCENARIO 3: Empty username prevents submission

**Scenario ID**: IDENTITY-FE-001.1-S3

**GIVEN**
* the user is on the `/register` page

**WHEN**
* the user leaves the username field blank and clicks Submit

**THEN**
* no API request is made
* a client-side validation message appears near the username field

---

# IDENTITY-STORY-002: Player Login & JWT Issuance

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (White-Box); `docs/architecture/06-runtime-view.md` — §6.2 Player Login; `docs/architecture/09-architecture-decisions.md` — ADR-003
**Pareto**: Core

```
AS A registered player
I WANT to log in with my username and password
SO THAT I receive a JWT that lets me create and participate in matches
```

## Acceptance Criteria (end-to-end)

### SCENARIO 1: Successful login returns a signed JWT

**Scenario ID**: IDENTITY-STORY-002-S1

**GIVEN**
* a player account for `alice` exists in the `players` table

**WHEN**
* `POST /auth/login` is submitted with `{ "username": "alice", "password": "Secret123" }` <!-- pragma: allowlist secret -->

**THEN**
* the response status is `200 OK`
* the response body is `{ "token": "<jwt>" }` where `<jwt>` is a valid HS256-signed JWT
* the JWT payload contains claim `sub` equal to alice's `player_id` (UUID)
* the JWT payload contains claim `exp` set to approximately 24 hours from the issue time
* no plain-text password appears anywhere in the response

---

### SCENARIO 2: Wrong password rejected without username enumeration

**Scenario ID**: IDENTITY-STORY-002-S2

**GIVEN**
* a player account for `alice` exists

**WHEN**
* `POST /auth/login` is submitted with `{ "username": "alice", "password": "WrongPass" }` <!-- pragma: allowlist secret -->

**THEN**
* the response status is `401 Unauthorized`
* the response body matches `{ "error": { "code": "INVALID_CREDENTIALS", ... } }`
* no token is returned

---

### SCENARIO 3: Unknown username rejected with the same response as a wrong password

**Scenario ID**: IDENTITY-STORY-002-S3

**GIVEN**
* no account for `unknown_user` exists

**WHEN**
* `POST /auth/login` is submitted with `{ "username": "unknown_user", "password": "anything" }` <!-- pragma: allowlist secret -->

**THEN**
* the response status is `401 Unauthorized`
* the response body is identical in structure to SCENARIO 2 (no enumeration of valid usernames)

---

### SCENARIO 4: Missing field rejected

**Scenario ID**: IDENTITY-STORY-002-S4

**GIVEN**
* the system is running

**WHEN**
* `POST /auth/login` is submitted with `{ "username": "alice" }` (no `password` field)

**THEN**
* the response status is `400 Bad Request`
* the response body names the missing `password` field

---

## INFRA Stories

### IDENTITY-INFRA-002.1: Deployment — shared with IDENTITY-STORY-001

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers; §7.3 Docker Compose Structure

The `api` and `spa` containers required for login are the same containers deployed in IDENTITY-INFRA-001.1. No additional deployment work is needed; `POST /api/auth/login` is served through the same Nginx proxy on port 80.

#### SCENARIO 1: Login endpoint is reachable through the proxy

**Scenario ID**: IDENTITY-INFRA-002.1-S1

**GIVEN**
* both containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `POST http://localhost:80/api/auth/login` is submitted with a valid JSON body

**THEN**
* a response is returned (any HTTP status from the application, confirming the proxy path is live)

---

### IDENTITY-INFRA-002.2: Data store — `players` table already created by IDENTITY-INFRA-001.2

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context; `docs/architecture/02-constraints.md` — CV-05

Login reads from the `players` table created in IDENTITY-INFRA-001.2. No additional schema migration is required for this story.

#### SCENARIO 1: Login query resolves against the existing players table

**Scenario ID**: IDENTITY-INFRA-002.2-S1

**GIVEN**
* the `players` table exists and contains a row for `alice` (created via registration)

**WHEN**
* `PlayerRepository.find_by_username("alice")` is called during login

**THEN**
* the matching `Player` entity is returned without a schema error

---

### IDENTITY-INFRA-002.3: Domain events — not applicable for login

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events; `docs/architecture/09-architecture-decisions.md` — ADR-004

The login flow does not raise any domain events. Domain events are defined for the Game bounded context only. No event infrastructure is required for this story.

---

### IDENTITY-INFRA-002.4: Structured logging for login requests

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

Login requests must emit `INFO` log entries for successful logins and `ERROR` entries with stack traces for unexpected failures. JWT tokens and passwords must never appear in any log line.

#### SCENARIO 1: Successful login emits an INFO log

**Scenario ID**: IDENTITY-INFRA-002.4-S1

**GIVEN**
* the `api` container is running with `FLASK_ENV=production`

**WHEN**
* a successful `POST /auth/login` request is processed

**THEN**
* stdout contains a JSON log line at level `INFO` that includes an event name (e.g. `player_logged_in`) and the `player_id`
* the log line does not contain the plain-text password, the bcrypt hash, or the issued JWT token

#### SCENARIO 2: Tokens and passwords are never logged

**Scenario ID**: IDENTITY-INFRA-002.4-S2

**GIVEN**
* the `api` container is running

**WHEN**
* any login request (successful or failed) is processed

**THEN**
* no log line at any level contains the plain-text password, the bcrypt hash, or the JWT token string

---

### IDENTITY-INFRA-002.5: Docker build and test-suite execution pipeline

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.1 Overview; §7.4 Local Development

Verify that the same `docker build` / `docker run` process from IDENTITY-INFRA-001.5 also installs the login dependencies and runs the login tests (`TokenService`, `AuthService.login`) inside the same `kata-tests` container. No additional Dockerfile or image is needed.

#### SCENARIO 1: Dockerfile builds successfully

**Scenario ID**: IDENTITY-INFRA-002.5-S1

**GIVEN**
* the same `Dockerfile` and `requirements.txt` used in IDENTITY-INFRA-001.5

**WHEN**
* `docker build -t kata-tests .` is executed

**THEN**
* the image `kata-tests` is created with exit code 0
* all layers complete without error, including `pip install --no-cache-dir -r requirements.txt`

#### SCENARIO 2: Dependencies install correctly from requirements.txt

**Scenario ID**: IDENTITY-INFRA-002.5-S2

**GIVEN**
* `requirements.txt` lists `PyJWT` and `bcrypt`

**WHEN**
* the Docker image build executes the `pip install` layer

**THEN**
* `PyJWT` and `bcrypt` install without errors

#### SCENARIO 3: Project structure supports pytest discovery

**Scenario ID**: IDENTITY-INFRA-002.5-S3

**GIVEN**
* `tests/` contains at least one login test file

**WHEN**
* pytest runs with `pytest tests/ -v --tb=short` inside the container

**THEN**
* pytest discovers the login tests without `ModuleNotFoundError` for `TokenService` or related modules

#### SCENARIO 4: Test suite runs and exits zero inside the container

**Scenario ID**: IDENTITY-INFRA-002.5-S4

**GIVEN**
* the `kata-tests` image has been built successfully

**WHEN**
* `docker run --rm kata-tests` is executed (default `CMD ["pytest", "tests/", "-v", "--tb=short"]`)

**THEN**
* the container exits with code 0
* pytest output shows the login tests passed

---

## BE Stories

### IDENTITY-BE-002.1: `PlayerRepository.find_by_username` — load a player by username

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (PlayerRepository component)

Implement `PlayerRepository.find_by_username(username: str) -> Player | None`. It queries the `players` table by username and returns the `Player` entity if found, or `None` if not.

#### SCENARIO 1: Returns the Player entity for a known username

**Scenario ID**: IDENTITY-BE-002.1-S1

**GIVEN**
* the `players` table contains a row with `username="alice"`, `player_id=<uuid>`, `hashed_password="$2b$..."`

**WHEN**
* `PlayerRepository.find_by_username("alice")` is called

**THEN**
* a `Player` dataclass is returned with the matching `player_id`, `username`, and `hashed_password`

#### SCENARIO 2: Returns None for an unknown username

**Scenario ID**: IDENTITY-BE-002.1-S2

**GIVEN**
* the `players` table contains no row for `"unknown_user"`

**WHEN**
* `PlayerRepository.find_by_username("unknown_user")` is called

**THEN**
* `None` is returned

---

### IDENTITY-BE-002.2: `TokenService.issue_token` — issue a signed HS256 JWT

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (TokenService component); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Session tokens; `docs/architecture/09-architecture-decisions.md` — ADR-003

Implement `TokenService.issue_token(player_id: UUID) -> str`. It creates a JWT with claims `sub` (player_id as string), `iat` (now), and `exp` (now + 24 hours), signed with HS256 using `JWT_SECRET`, and returns the encoded token string.

#### SCENARIO 1: Issued token carries the correct claims

**Scenario ID**: IDENTITY-BE-002.2-S1

**GIVEN**
* `JWT_SECRET` is set to a non-empty string
* `player_id` is a known UUID

**WHEN**
* `TokenService.issue_token(player_id)` is called

**THEN**
* the returned string is a valid HS256 JWT decodable with the same `JWT_SECRET`
* the decoded payload contains `sub` equal to `str(player_id)`
* the decoded payload contains `exp` approximately 24 hours after `iat`

#### SCENARIO 2: Token issued with a different secret is rejected on decode

**Scenario ID**: IDENTITY-BE-002.2-S2

**GIVEN**
* a token was issued with `JWT_SECRET="correct-secret"` <!-- pragma: allowlist secret -->

**WHEN**
* the token is decoded with `JWT_SECRET="wrong-secret"` <!-- pragma: allowlist secret -->

**THEN**
* `PyJWT` raises a signature verification error

---

### IDENTITY-BE-002.3: `AuthService.login` — credential verification and token issuance

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (AuthService component); `docs/architecture/06-runtime-view.md` — §6.2 Player Login

Implement `AuthService.login(username: str, password: str) -> str`. It loads the `Player` via `PlayerRepository.find_by_username`; raises `InvalidCredentialsError` if the player is not found or if `bcrypt.checkpw` fails; on success calls `TokenService.issue_token` and returns the token string.

#### SCENARIO 1: Correct credentials return a token string

**Scenario ID**: IDENTITY-BE-002.3-S1

**GIVEN**
* `PlayerRepository.find_by_username("alice")` returns a `Player` whose `hashed_password` matches `"Secret123"`

**WHEN**
* `AuthService.login("alice", "Secret123")` is called

**THEN**
* a non-empty JWT string is returned
* `TokenService.issue_token` was called with alice's `player_id`

#### SCENARIO 2: Wrong password raises InvalidCredentialsError

**Scenario ID**: IDENTITY-BE-002.3-S2

**GIVEN**
* `PlayerRepository.find_by_username("alice")` returns a valid `Player`
* `bcrypt.checkpw("WrongPass", hashed_password)` returns `False`

**WHEN**
* `AuthService.login("alice", "WrongPass")` is called

**THEN**
* `InvalidCredentialsError` is raised
* `TokenService.issue_token` is **not** called

#### SCENARIO 3: Unknown username raises InvalidCredentialsError

**Scenario ID**: IDENTITY-BE-002.3-S3

**GIVEN**
* `PlayerRepository.find_by_username("unknown_user")` returns `None`

**WHEN**
* `AuthService.login("unknown_user", "anything")` is called

**THEN**
* `InvalidCredentialsError` is raised
* the error message does not distinguish "user not found" from "wrong password"

---

### IDENTITY-BE-002.4: `Auth Blueprint` — `POST /auth/login` endpoint

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.2 Level 2 — Identity Bounded Context (Auth Blueprint component); `docs/architecture/08-crosscutting-concepts.md` — §8.2 Error Handling; §8.4 Input Validation

Implement the Flask route `POST /auth/login`. It validates the request body (username and password present and non-empty), calls `AuthService.login`, and maps `InvalidCredentialsError` → `401` and validation errors → `400`. All responses use the standard JSON envelope.

#### SCENARIO 1: Valid credentials return 200 with token

**Scenario ID**: IDENTITY-BE-002.4-S1

**GIVEN**
* the Flask test client is initialised
* `AuthService.login` is configured to return a token string

**WHEN**
* `POST /auth/login` is called with `{ "username": "alice", "password": "Secret123" }` <!-- pragma: allowlist secret -->

**THEN**
* response status is `200 OK`
* response body is `{ "token": "<jwt_string>" }`

#### SCENARIO 2: Invalid credentials return 401

**Scenario ID**: IDENTITY-BE-002.4-S2

**GIVEN**
* `AuthService.login` raises `InvalidCredentialsError`

**WHEN**
* `POST /auth/login` is called with wrong credentials

**THEN**
* response status is `401 Unauthorized`
* response body matches `{ "error": { "code": "INVALID_CREDENTIALS", ... } }`

#### SCENARIO 3: Missing password field returns 400

**Scenario ID**: IDENTITY-BE-002.4-S3

**GIVEN**
* the Flask test client is initialised

**WHEN**
* `POST /auth/login` is called with `{ "username": "alice" }` (no `password`)

**THEN**
* response status is `400 Bad Request`
* response body names the `password` field as missing

---

## FE Stories

### IDENTITY-FE-002.1: Login form

**Parent**: IDENTITY-STORY-002
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.1 Level 1 — System (White-Box) (React SPA container); `docs/architecture/08-crosscutting-concepts.md` — §8.1 Session tokens; `docs/architecture/01-introduction-and-goals.md` — §1.3 Quality Goals (Usability, priority 5)

Implement a React login form with `username` and `password` fields and a submit button. On success (`200`) the SPA stores the returned JWT in memory and navigates to the page where the player can create or join a match (GAME-STORY-001 / GAME-STORY-002). On `401` it displays "Invalid username or password." without indicating which field was wrong. The raw HTTP status is never shown to the player.

#### SCENARIO 1: Successful login stores the token and navigates to the create/join page

**Scenario ID**: IDENTITY-FE-002.1-S1

**GIVEN**
* the user is on the `/login` page
* the API will return `200 OK` with `{ "token": "<jwt>" }`

**WHEN**
* the user enters username `alice`, password `Secret123`, and clicks Login

**THEN**
* the SPA makes `POST /api/auth/login` with `{ "username": "alice", "password": "Secret123" }` <!-- pragma: allowlist secret -->
* the returned token is stored in memory (not in localStorage or a cookie)
* the browser navigates to the page where the player can create or join a match (GAME-STORY-001 / GAME-STORY-002)

> **Change (GAME-STORY-015, GAME-FE-015.1-S3):** when GAME-STORY-015 is implemented, the last THEN line reads "the browser navigates to `/menu`" (the main menu, whose entry `Play vs Player` leads to the create/join page). The test of this scenario is updated in the same commit.

#### SCENARIO 2: Invalid credentials show an inline error

**Scenario ID**: IDENTITY-FE-002.1-S2

**GIVEN**
* the user is on the `/login` page
* the API will return `401 Unauthorized`

**WHEN**
* the user submits the form

**THEN**
* the message "Invalid username or password." appears on the page
* the user remains on `/login`
* the response does not indicate whether the username or the password was wrong

#### SCENARIO 3: Empty password field prevents submission

**Scenario ID**: IDENTITY-FE-002.1-S3

**GIVEN**
* the user is on the `/login` page

**WHEN**
* the user leaves the password field blank and clicks Login

**THEN**
* no API request is made
* a client-side validation message appears near the password field

---

# IDENTITY-STORY-004: Session & Navigation

**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Route guard, App Header, Session module, API client, RegisterPage, LoginPage); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), steps 2, 3 and 9; `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Routing and route guard, Session token in memory, API client and error mapping); `docs/architecture/09-architecture-decisions.md` — ADR-007; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U3, QS-U6, QS-S4, QS-S5; `docs/architecture/11-risks-and-technical-debts.md` — R-06, TD-06, TD-07
**Pareto**: Supporting

```
AS A registered player
I WANT the app to remember that I am signed in while the tab is open, show who I am, let me log out, and send me to the login page whenever my session is missing or expired
SO THAT I never see broken match pages and always know which account I am playing with
```

> **Scope note:** IDENTITY-STORY-003 stays reserved by the scope decision in `README.md` (request rejection is GAME-BE-001.1). This story is the SPA side of the session: today `/matches` and `/matches/:id` render without a token, there is no logout, no link between Login and Register, every page calls `fetch` itself and a `401` is silently ignored (TD-07).
>
> **Test note:** the end-to-end scenarios of this story are verified as App-level integration tests (Vitest + React Testing Library rendering `<App>` in a `MemoryRouter`, `fetch` stubbed with responses of the shapes of §5.3 and the error envelope of §8.2). The architecture defines no browser E2E tool; the API side of every call is already covered by the pytest E2E suites of IDENTITY-STORY-001/002 and GAME-STORY-001.

## Acceptance Criteria (end-to-end)

### SCENARIO 1: A deep link without a session goes to login and back after login

**Scenario ID**: IDENTITY-STORY-004-S1

**GIVEN**
* the SPA holds no session token (first visit or after a page reload, R-06)

**WHEN**
* the player opens `/matches/m-1`
* logs in as `alice` with valid credentials (`POST /api/auth/login` returns `200 OK` with a token)

**THEN**
* the login page is shown first and no `/api/matches/...` request is sent before the login
* after the login the browser is on `/matches/m-1` (the originally requested route, TD-06 short-term remediation)

---

### SCENARIO 2: The signed-in player sees their name and can log out

**Scenario ID**: IDENTITY-STORY-004-S2

**GIVEN**
* alice has logged in and is on `/matches`

**WHEN**
* she reads the header and clicks **Logout**

**THEN**
* before the click the header shows `Signed in as alice`
* after the click the session module holds no token and no username
* the login page is shown, and opening `/matches` again redirects to `/login`

> **Change (GAME-STORY-015):** after the login alice lands on `/menu`, not on `/matches`; the test therefore opens `/matches` first (e.g. through the menu entry `Play vs Player`). The expectations about the header and Logout are unchanged.

---

### SCENARIO 3: An expired token during a match ends the session

**Scenario ID**: IDENTITY-STORY-004-S3

**GIVEN**
* alice is signed in and opens `/matches/m-1`
* the API answers `GET /api/matches/m-1` with `401 Unauthorized` (token expired)

**WHEN**
* the response is received

**THEN**
* the session module holds no token
* the login page is shown
* no further request is sent for `m-1` (no retry loop, QS-S4)

---

### SCENARIO 4: Login and registration pages link to each other

**Scenario ID**: IDENTITY-STORY-004-S4

**GIVEN**
* a visitor is on `/login`

**WHEN**
* the visitor follows the link **Register**, then on the registration page follows the link **Log in**

**THEN**
* the registration form is shown after the first click
* the login form is shown after the second click

---

## INFRA Stories

### IDENTITY-INFRA-004.1: Deployment — shared with IDENTITY-INFRA-001.1

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/07-deployment-view.md` — §7.2 Containers; `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery)

No new container. The `spa` container (nginx) from IDENTITY-INFRA-001.1 serves the new modules inside the same bundle. The route guard relies on the existing nginx fallback (`try_files ... /index.html`), so a reload of a guarded deep link loads the SPA, which then redirects to `/login`.

#### SCENARIO 1: A guarded deep link is served by the SPA

**Scenario ID**: IDENTITY-INFRA-004.1-S1

**GIVEN**
* both containers are running (per IDENTITY-INFRA-001.1)

**WHEN**
* `GET http://localhost:80/matches/m-1` is requested directly (as on a browser reload)

**THEN**
* the response status is `200 OK` and the body is the SPA's `index.html`, not an nginx `404`

---

### IDENTITY-INFRA-004.2: Data store — not applicable

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Session token in memory); `docs/architecture/09-architecture-decisions.md` — ADR-007

The session (JWT and username) lives in a module variable of `auth.js` only. No database table, browser storage or cookie is introduced (QS-S5); the `players` table of IDENTITY-INFRA-001.2 is used unchanged by the existing login endpoint.

---

### IDENTITY-INFRA-004.3: Domain events — not applicable

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.5 Domain Events

Session handling raises no domain events; domain events exist only in the Game bounded context.

---

### IDENTITY-INFRA-004.4: Monitoring — not applicable in the SPA

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/08-crosscutting-concepts.md` — §8.3 Logging

§8.3 defines logging for the API only. Rejected requests (`401`) are already logged by the API (IDENTITY-INFRA-002.4, GAME-INFRA-001.4). The SPA adds no logging and never writes the token to the browser console.

---

### IDENTITY-INFRA-004.5: Docker build and frontend test execution

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Build and delivery); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-T3

The frontend tests run inside the `build` stage of `frontend/Dockerfile` (`npm ci` from `package-lock.json`, `npm test`, `npm run build`). This story adds no npm dependency (ADR-007: React Router is already installed). The backend `kata-tests` image (IDENTITY-INFRA-001.5) is unchanged. GAME-STORY-012, 013 and 014 reuse this sub-story.

#### SCENARIO 1: The spa image builds and runs the new tests

**Scenario ID**: IDENTITY-INFRA-004.5-S1

**GIVEN**
* `frontend/` contains `package.json`, `package-lock.json`, the new session, guard, header and API client modules and their tests

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* `npm ci` installs the dependencies without errors
* `npm test` discovers and passes the IDENTITY-STORY-004 tests
* the image is created with exit code 0

#### SCENARIO 2: A failing frontend test fails the image build

**Scenario ID**: IDENTITY-INFRA-004.5-S2

**GIVEN**
* one Vitest test of this story fails

**WHEN**
* `docker build -t tcg-spa ./frontend` is executed

**THEN**
* the build stops at the `npm test` step with a non-zero exit code and no image is produced (QS-T3)

---

## BE Stories

None — the existing endpoints `POST /auth/register` (IDENTITY-BE-001.3), `POST /auth/login` (IDENTITY-BE-002.4) and the `require_auth` decorator on every match endpoint (GAME-BE-001.1) are used unchanged. The JWT carries only `sub`, so the username for the header is the one typed into the login form (§8.6); no API change is needed.

---

## FE Stories

### IDENTITY-FE-004.1: Session module — username and `clearSession()`

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Session module); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Session token in memory); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-S5

Extend `src/auth.js`: next to `getToken()` / `setToken()` it keeps the username entered at login (`setSession(token, username)`, `getUsername()`) and offers `clearSession()`, which resets both to `null`. Everything stays in module variables.

#### SCENARIO 1: The session keeps the token and the username

**Scenario ID**: IDENTITY-FE-004.1-S1

**GIVEN**
* the session module is empty

**WHEN**
* `setSession('<jwt>', 'alice')` is called

**THEN**
* `getToken()` returns `'<jwt>'`
* `getUsername()` returns `'alice'`

#### SCENARIO 2: `clearSession()` empties the session

**Scenario ID**: IDENTITY-FE-004.1-S2

**GIVEN**
* the session holds a token and the username `alice`

**WHEN**
* `clearSession()` is called

**THEN**
* `getToken()` and `getUsername()` both return `null`

#### SCENARIO 3: Nothing is written to browser storage

**Scenario ID**: IDENTITY-FE-004.1-S3

**GIVEN**
* `localStorage`, `sessionStorage` and `document.cookie` are empty

**WHEN**
* `setSession('<jwt>', 'alice')` is called

**THEN**
* `localStorage` and `sessionStorage` have length `0` and `document.cookie` is still empty (QS-S5)

---

### IDENTITY-FE-004.2: Login ⇄ Register links and username kept at login

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (RegisterPage, LoginPage); `docs/architecture/06-runtime-view.md` — §6.5 Frontend: From Login to Game Over (React SPA), step 2

`LoginPage` shows a link **Register** to `/register`; `RegisterPage` shows a link **Log in** to `/login` (React Router `<Link>`, real `<a>` elements). On `200` the login page stores the token together with the username typed in the form (`setSession`). The existing scenarios of IDENTITY-FE-001.1 and IDENTITY-FE-002.1 keep passing.

#### SCENARIO 1: Login page links to registration

**Scenario ID**: IDENTITY-FE-004.2-S1

**GIVEN**
* the visitor is on `/login`

**WHEN**
* the visitor clicks the link named `Register`

**THEN**
* the registration form (heading `Register`) is shown

#### SCENARIO 2: Registration page links to login

**Scenario ID**: IDENTITY-FE-004.2-S2

**GIVEN**
* the visitor is on `/register`

**WHEN**
* the visitor clicks the link named `Log in`

**THEN**
* the login form (heading `Login`) is shown

#### SCENARIO 3: Successful login keeps the username in the session

**Scenario ID**: IDENTITY-FE-004.2-S3

**GIVEN**
* the visitor is on `/login`
* the API returns `200 OK` with `{ "token": "<jwt>" }` for `POST /api/auth/login`

**WHEN**
* the visitor enters username `alice` and a password and clicks Login

**THEN**
* `getToken()` returns `'<jwt>'` and `getUsername()` returns `'alice'`

---

### IDENTITY-FE-004.3: Route guard for `/matches` and `/matches/:id`

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (Route guard); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Routing and route guard); `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U3; `docs/architecture/11-risks-and-technical-debts.md` — R-06, TD-06

One wrapper route in `App.jsx` encloses `/matches` and `/matches/:id`. If `getToken()` is `null` it renders `<Navigate to="/login" replace />` and passes the requested location in the navigation state; otherwise it renders the page (inside the App Header, IDENTITY-FE-004.4). After a successful login, `LoginPage` navigates to that requested location, or to `/matches` when there is none. The guard is a navigation aid; the API still rejects unauthenticated requests (§8.1).

> **Change (GAME-STORY-015, GAME-FE-015.1):** the guard also wraps `/menu`, and without a requested location `LoginPage` navigates to `/menu` instead of `/matches`. IDENTITY-FE-004.3-S1 to S4 keep their expectations.

#### SCENARIO 1: `/matches` without a token redirects to login

**Scenario ID**: IDENTITY-FE-004.3-S1

**GIVEN**
* the session holds no token

**WHEN**
* `<App>` is rendered at `/matches`

**THEN**
* the login form is shown on the first render
* `fetch` was not called

#### SCENARIO 2: `/matches/:id` without a token redirects to login

**Scenario ID**: IDENTITY-FE-004.3-S2

**GIVEN**
* the session holds no token

**WHEN**
* `<App>` is rendered at `/matches/m-1`

**THEN**
* the login form is shown
* `fetch` was not called (no `GET /api/matches/m-1`)

#### SCENARIO 3: With a token the guarded page is rendered

**Scenario ID**: IDENTITY-FE-004.3-S3

**GIVEN**
* the session holds a token for `alice`

**WHEN**
* `<App>` is rendered at `/matches`

**THEN**
* the create-match form (button `Create`) is shown, not the login form

#### SCENARIO 4: Login returns to the originally requested route

**Scenario ID**: IDENTITY-FE-004.3-S4

**GIVEN**
* the session holds no token and `<App>` was rendered at `/matches/m-1`, so the login form is shown
* `POST /api/auth/login` returns `200 OK` with a token

**WHEN**
* the player submits valid credentials

**THEN**
* the current route is `/matches/m-1` (not `/matches`)

---

### IDENTITY-FE-004.4: App Header with username and Logout

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (App Header); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (Session token in memory, Accessibility and testability); `docs/architecture/12-glossary.md` — App Header, Logout

A shared `AppHeader` component is rendered by the route guard above every authenticated page. It is a `<header>` (landmark role `banner`) with the text `Signed in as <username>` and a `<button>` **Logout**. Logout calls `clearSession()` and navigates to `/login` with `replace`. The JWT is not revoked on the server (R-02). `/login` and `/register` show no header.

#### SCENARIO 1: The header shows the signed-in username on authenticated pages

**Scenario ID**: IDENTITY-FE-004.4-S1

**GIVEN**
* the session holds a token and the username `alice`

**WHEN**
* `<App>` is rendered at `/matches`, and separately at `/matches/m-1`

**THEN**
* the `banner` landmark contains `Signed in as alice` and a button named `Logout` on both pages

#### SCENARIO 2: Logout clears the session and shows the login page

**Scenario ID**: IDENTITY-FE-004.4-S2

**GIVEN**
* alice is on `/matches` with a session

**WHEN**
* she clicks `Logout`

**THEN**
* `getToken()` and `getUsername()` return `null`
* the login form is shown and no `banner` with `Signed in as` is present

#### SCENARIO 3: Public pages show no header

**Scenario ID**: IDENTITY-FE-004.4-S3

**GIVEN**
* the session holds no token

**WHEN**
* `<App>` is rendered at `/login`, and separately at `/register`

**THEN**
* no button named `Logout` is present

---

### IDENTITY-FE-004.5: Shared API client with `401` handling and error mapping

**Parent**: IDENTITY-STORY-004
**Architecture References**: `docs/architecture/05-building-block-view.md` — §5.4 Level 2 — React SPA (White-Box) (API client, Dependency rules); `docs/architecture/08-crosscutting-concepts.md` — §8.6 Frontend Concepts (React SPA) (API client and error mapping); §8.2 Error Handling; `docs/architecture/10-quality-requirements.md` — §10.2 Quality Scenarios QS-U6, QS-S4; `docs/architecture/11-risks-and-technical-debts.md` — TD-07

Create one API client module (e.g. `src/api.js`) used by all pages instead of direct `fetch` calls. It prefixes the relative `/api` base URL, sends `Content-Type: application/json` and `Authorization: Bearer <token>` when a token exists, parses the §8.2 error envelope (`error.code`, `error.field`, `error.message`) and maps it to the user-readable message of the §8.6 table. A `401` on any request except `POST /auth/login` calls `clearSession()` and sends the player to `/login` (e.g. through a handler the router registers); it is never retried. `RegisterPage`, `LoginPage`, `MatchesPage` and `MatchPage` are migrated to the client without changing their visible behaviour. The `422` message keeps using the mana values on screen (GAME-FE-004.1-S3).

Message table (from §8.6), used by this and later stories:

| Status | `error.code` | Message |
|---|---|---|
| `400` | `INVALID_FIELD`, `MISSING_FIELD` | `Please check <field>.` |
| `403` | `NOT_YOUR_TURN` | `It is not your turn.` |
| `403` | `NOT_PARTICIPANT` | `You are not a player in this match.` |
| `404` | `MATCH_NOT_FOUND` | `Match not found. Check the match ID.` |
| `409` | `MATCH_FULL` | `This match already has two players.` |
| `409` | `MATCH_FINISHED` | `This match is already finished.` |
| `409` | `CANNOT_JOIN_OWN_MATCH` | `You cannot join your own match — share the match ID with your opponent.` |
| `409` | `USERNAME_TAKEN` | `Username already taken.` |
| other / network | — | `Something went wrong. Please try again.` |

#### SCENARIO 1: Requests carry the base URL, JSON header and Bearer token

**Scenario ID**: IDENTITY-FE-004.5-S1

**GIVEN**
* the session holds the token `<jwt>`

**WHEN**
* the client sends `POST /matches` with body `{ "mode": "PvC" }`

**THEN**
* `fetch` is called with URL `/api/matches`, header `Content-Type: application/json`, header `Authorization: Bearer <jwt>` and the JSON body

#### SCENARIO 2: Without a token no Authorization header is sent

**Scenario ID**: IDENTITY-FE-004.5-S2

**GIVEN**
* the session holds no token

**WHEN**
* the client sends `POST /auth/register`

**THEN**
* `fetch` is called with URL `/api/auth/register` and without an `Authorization` header

#### SCENARIO 3: A `401` clears the session and shows the login page once

**Scenario ID**: IDENTITY-FE-004.5-S3

**GIVEN**
* the session holds a token and `<App>` is rendered at `/matches/m-1`
* `GET /api/matches/m-1` returns `401` with `{ "error": { "code": "UNAUTHORIZED", ... } }`

**WHEN**
* the response is received

**THEN**
* `getToken()` returns `null`
* the login form is shown
* `fetch` was called exactly once (no retry, QS-S4)

#### SCENARIO 4: Error envelopes are mapped to readable messages

**Scenario ID**: IDENTITY-FE-004.5-S4

**GIVEN**
* a request returns `404` with `{ "error": { "code": "MATCH_NOT_FOUND", "message": "No match exists with this id." } }`
* another request returns `500` with a non-JSON body

**WHEN**
* each response is handled by the client

**THEN**
* the first yields the message `Match not found. Check the match ID.`
* the second yields `Something went wrong. Please try again.`
* neither message contains the status code or raw JSON (QS-U6)

#### SCENARIO 5: A `401` from the login request stays on the login page

**Scenario ID**: IDENTITY-FE-004.5-S5

**GIVEN**
* the visitor is on `/login`
* `POST /api/auth/login` returns `401` with `INVALID_CREDENTIALS`

**WHEN**
* the visitor submits the form

**THEN**
* the message `Invalid username or password.` is shown (IDENTITY-FE-002.1-S2)
* no redirect happens and no session-clearing navigation is triggered

#### SCENARIO 6: Pages migrated to the client keep their behaviour

**Scenario ID**: IDENTITY-FE-004.5-S6

**GIVEN**
* `RegisterPage`, `LoginPage`, `MatchesPage` and `MatchPage` call the API client instead of `fetch` directly

**WHEN**
* `npm test` runs

**THEN**
* the existing scenario tests of IDENTITY-FE-001.1, IDENTITY-FE-002.1, GAME-FE-001.1, GAME-FE-004.1, GAME-FE-011.1 and GAME-FE-011.2 pass without changing their assertions
* no source file under `src/pages/` calls `fetch` directly
