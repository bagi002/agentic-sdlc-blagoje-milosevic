import { vi } from 'vitest'
import { request } from './api.js'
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
