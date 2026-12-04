import { vi } from 'vitest'
import { ApiError, request } from './api.js'
import { clearSession, setSession } from './auth.js'

function jsonResponse(status, body) {
  return { ok: status < 400, status, json: async () => body }
}

beforeEach(() => {
  clearSession()
})

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.5-S1
// Given: the session holds the token <jwt>
// When:  the client sends POST /matches with body { "mode": "PvC" }
// Then:  fetch is called with URL /api/matches, Content-Type: application/json,
//        Authorization: Bearer <jwt> and the JSON body
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_5_s1_given_token_when_post_matches_then_fetch_gets_api_url_json_header_bearer_and_body',
  async () => {
    // GIVEN
    setSession('header.payload.signature', 'alice')
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(201, { match_id: 'm-1' }))

    // WHEN
    await request('POST', '/matches', { mode: 'PvC' })

    // THEN
    expect(global.fetch).toHaveBeenCalledWith('/api/matches', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer header.payload.signature',
      },
      body: JSON.stringify({ mode: 'PvC' }),
    })
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.5-S2
// Given: the session holds no token
// When:  the client sends POST /auth/register
// Then:  fetch is called with URL /api/auth/register and without an
//        Authorization header
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_5_s2_given_no_token_when_post_register_then_fetch_without_authorization_header',
  async () => {
    // GIVEN
    clearSession()
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(201, {}))

    // WHEN
    await request('POST', '/auth/register', { username: 'alice', password: 'Secret123' }) // pragma: allowlist secret

    // THEN
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/register', expect.any(Object))
    const [, options] = global.fetch.mock.calls[0]
    expect(options.headers).not.toHaveProperty('Authorization')
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.5-S4
// Given: a request returns 404 with { error: { code: MATCH_NOT_FOUND, ... } };
//        another request returns 500 with a non-JSON body
// When:  each response is handled by the client
// Then:  the first yields "Match not found. Check the match ID.", the second
//        "Something went wrong. Please try again."; neither contains the
//        status code or raw JSON (QS-U6)
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_5_s4_given_404_match_not_found_and_500_non_json_when_handled_then_readable_messages',
  async () => {
    // GIVEN
    setSession('header.payload.signature', 'alice')
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(404, {
          error: { code: 'MATCH_NOT_FOUND', message: 'No match exists with this id.' },
        })
      )
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON at position 0')
        },
      })

    // WHEN
    const notFound = await request('GET', '/matches/m-404').catch((error) => error)
    const serverError = await request('GET', '/matches/m-1').catch((error) => error)

    // THEN
    expect(notFound.message).toBe('Match not found. Check the match ID.')
    expect(serverError.message).toBe('Something went wrong. Please try again.')
    for (const message of [notFound.message, serverError.message]) {
      expect(message).not.toMatch(/404|500|[{}]/)
    }
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.5-S6
// Given: RegisterPage, LoginPage, MatchesPage and MatchPage call the API
//        client instead of fetch directly
// When:  npm test runs
// Then:  the existing scenario tests of the pages pass unchanged (their own
//        test files) and no source file under src/pages/ calls fetch directly
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_5_s6_given_pages_migrated_to_client_when_npm_test_then_no_page_calls_fetch_directly',
  () => {
    // GIVEN
    const pageSources = import.meta.glob('./pages/*Page.jsx', {
      query: '?raw',
      import: 'default',
      eager: true,
    })

    // WHEN
    const pagesCallingFetch = Object.keys(pageSources).filter((file) =>
      /\bfetch\(/.test(pageSources[file])
    )

    // THEN
    expect(Object.keys(pageSources)).toEqual(
      expect.arrayContaining([
        './pages/RegisterPage.jsx',
        './pages/LoginPage.jsx',
        './pages/MatchesPage.jsx',
        './pages/MatchPage.jsx',
      ])
    )
    expect(pagesCallingFetch).toEqual([])
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-018.1-S1
// Given: fetch returns 409 with error code WAITING_FOR_OPPONENT
// When:  request('POST', '/matches/m-1/end-turn') is called
// Then:  it rejects with an ApiError whose message is
//        "Your opponent has not joined yet."
// ---------------------------------------------------------------------------
test(
  'test_game_fe_018_1_s1_given_409_waiting_for_opponent_when_post_end_turn_then_readable_message',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(409, { error: { code: 'WAITING_FOR_OPPONENT', message: '...' } })
      )

    // WHEN
    const error = await request('POST', '/matches/m-1/end-turn').catch((caught) => caught)

    // THEN
    expect(error).toBeInstanceOf(ApiError)
    expect(error.message).toBe('Your opponent has not joined yet.')
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.1-S1
// Given: fetch returns 409 with error code MATCH_NOT_FINISHED
// When:  request('POST', '/matches/m-1/rematch') is called
// Then:  it rejects with an ApiError whose status is 409 and whose message is
//        "This match is not finished yet."
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_1_s1_given_409_match_not_finished_when_post_rematch_then_readable_message',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(409, { error: { code: 'MATCH_NOT_FINISHED', message: '...' } })
      )

    // WHEN
    const error = await request('POST', '/matches/m-1/rematch').catch((caught) => caught)

    // THEN
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(409)
    expect(error.message).toBe('This match is not finished yet.')
  }
)
