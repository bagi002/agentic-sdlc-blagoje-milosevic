import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { vi } from 'vitest'
import MatchesPage from './MatchesPage.jsx'
import { setToken } from '../auth.js'

function renderMatchesPage() {
  return render(
    <MemoryRouter initialEntries={['/matches']}>
      <Routes>
        <Route path="/matches" element={<MatchesPage />} />
        <Route path="/matches/m-1" element={<div data-testid="match-view">Match View</div>} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  setToken('header.payload.signature')
})

// ---------------------------------------------------------------------------
// GAME-FE-001.1-S1
// Given: the logged-in player is on the create/join page
// When:  the player selects "Player vs Computer" and clicks Create
// Then:  POST /api/matches with body { "mode": "PvC" } and Bearer token header
// ---------------------------------------------------------------------------
test(
  'test_game_fe_001_1_s1_given_logged_in_on_matches_page_when_select_pvc_and_create_then_post_mode_with_bearer_token',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ match_id: 'm-1', mode: 'PvC', status: 'ACTIVE' }),
    })

    renderMatchesPage()

    // WHEN
    await userEvent.click(screen.getByLabelText('Player vs Computer'))
    await userEvent.click(screen.getByRole('button', { name: /create/i }))

    // THEN
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/matches',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            Authorization: 'Bearer header.payload.signature',
          }),
          body: JSON.stringify({ mode: 'PvC' }),
        })
      )
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-001.1-S2
// Given: the API returns 201 Created with { "match_id": "m-1", ... }
// When:  the response is received
// Then:  the browser navigates to /matches/m-1
// ---------------------------------------------------------------------------
test(
  'test_game_fe_001_1_s2_given_api_201_with_match_id_when_response_received_then_navigate_to_match_view',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ match_id: 'm-1', mode: 'PvC', status: 'ACTIVE' }),
    })

    renderMatchesPage()

    // WHEN
    await userEvent.click(screen.getByLabelText('Player vs Computer'))
    await userEvent.click(screen.getByRole('button', { name: /create/i }))

    // THEN
    await waitFor(() =>
      expect(screen.getByTestId('match-view')).toBeInTheDocument()
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-012.1-S1
// Given: the signed-in player is on /matches
// When:  the player types " m-1 " into Match ID and clicks Join
// Then:  POST /api/matches/m-1/join with header Authorization: Bearer <token>
// ---------------------------------------------------------------------------
test(
  'test_game_fe_012_1_s1_given_signed_in_on_matches_when_type_padded_match_id_and_join_then_post_join_with_bearer_token',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ match_id: 'm-1', mode: 'PvP', status: 'ACTIVE' }),
    })
    renderMatchesPage()

    // WHEN
    await userEvent.type(screen.getByLabelText('Match ID'), ' m-1 ')
    await userEvent.click(screen.getByRole('button', { name: 'Join' }))

    // THEN
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/matches/m-1/join',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer header.payload.signature',
          }),
        })
      )
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-012.1-S2
// Given: POST /api/matches/m-1/join returns 200 OK with the match state
// When:  the response is received
// Then:  the browser navigates to /matches/m-1
// ---------------------------------------------------------------------------
test(
  'test_game_fe_012_1_s2_given_join_returns_200_with_match_state_when_response_received_then_navigate_to_match_view',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ match_id: 'm-1', mode: 'PvP', status: 'ACTIVE' }),
    })
    renderMatchesPage()

    // WHEN
    await userEvent.type(screen.getByLabelText('Match ID'), 'm-1')
    await userEvent.click(screen.getByRole('button', { name: 'Join' }))

    // THEN
    expect(await screen.findByTestId('match-view')).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-012.1-S3
// Given: the signed-in player is on /matches and the field Match ID is empty
// When:  the player clicks Join
// Then:  the message "Match ID is required" is shown; fetch was not called
// ---------------------------------------------------------------------------
test(
  'test_game_fe_012_1_s3_given_empty_match_id_when_click_join_then_required_message_and_no_fetch',
  async () => {
    // GIVEN
    global.fetch = vi.fn()
    renderMatchesPage()

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Join' }))

    // THEN
    expect(await screen.findByText('Match ID is required')).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  }
)

function joinErrorResponse(status, code) {
  return {
    ok: false,
    status,
    json: async () => ({ error: { code, message: 'raw API message' } }),
  }
}

async function submitJoin(matchId) {
  await userEvent.type(screen.getByLabelText('Match ID'), matchId)
  await userEvent.click(screen.getByRole('button', { name: 'Join' }))
}

// ---------------------------------------------------------------------------
// GAME-FE-012.2-S1
// Given: POST /api/matches/unknown-id/join returns 404 MATCH_NOT_FOUND
// When:  the player submits the join form with unknown-id
// Then:  the alert shows "Match not found. Check the match ID."; the route is
//        still /matches and the field Match ID still contains unknown-id
// ---------------------------------------------------------------------------
test(
  'test_game_fe_012_2_s1_given_join_returns_404_match_not_found_when_submit_unknown_id_then_alert_and_stays_with_id_in_field',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(joinErrorResponse(404, 'MATCH_NOT_FOUND'))
    renderMatchesPage()

    // WHEN
    await submitJoin('unknown-id')

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Match not found. Check the match ID.'
    )
    expect(screen.getByRole('heading', { name: 'Join a match' })).toBeInTheDocument()
    expect(screen.getByLabelText('Match ID')).toHaveValue('unknown-id')
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-012.2-S2
// Given: POST /api/matches/m-1/join returns 409 MATCH_FULL
// When:  the player submits the join form with m-1
// Then:  the alert shows "This match already has two players."; the text
//        409 is not shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_012_2_s2_given_join_returns_409_match_full_when_submit_m_1_then_alert_already_two_players_and_no_409',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(joinErrorResponse(409, 'MATCH_FULL'))
    renderMatchesPage()

    // WHEN
    await submitJoin('m-1')

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This match already has two players.'
    )
    expect(screen.queryByText(/409/)).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-012.2-S3
// Given: POST /api/matches/m-1/join returns 500 (or the network request fails)
// When:  the player submits the join form with m-1
// Then:  the alert shows "Something went wrong. Please try again."
// ---------------------------------------------------------------------------
test.each([
  ['500', () => Promise.resolve({ ok: false, status: 500, json: async () => ({}) })],
  ['network_failure', () => Promise.reject(new TypeError('Failed to fetch'))],
])(
  'test_game_fe_012_2_s3_given_join_fails_with_%s_when_submit_m_1_then_alert_generic_message',
  async (_failure, failingFetch) => {
    // GIVEN
    global.fetch = vi.fn().mockImplementationOnce(failingFetch)
    renderMatchesPage()

    // WHEN
    await submitJoin('m-1')

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.'
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-012.2-S4
// Given: POST /api/matches/m-1/join returns 409 CANNOT_JOIN_OWN_MATCH
// When:  the player submits the join form with m-1
// Then:  the alert tells the player to share the match ID; the route is
//        still /matches and the text 409 is not shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_012_2_s4_given_join_returns_409_cannot_join_own_match_when_submit_m_1_then_alert_share_match_id_and_stays',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(joinErrorResponse(409, 'CANNOT_JOIN_OWN_MATCH'))
    renderMatchesPage()

    // WHEN
    await submitJoin('m-1')

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You cannot join your own match — share the match ID with your opponent.'
    )
    expect(screen.getByRole('heading', { name: 'Join a match' })).toBeInTheDocument()
    expect(screen.queryByTestId('match-view')).not.toBeInTheDocument()
    expect(screen.queryByText(/409/)).not.toBeInTheDocument()
  }
)
