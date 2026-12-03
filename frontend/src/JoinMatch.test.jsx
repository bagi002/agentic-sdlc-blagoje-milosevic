import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

// GAME-STORY-012 acceptance scenarios S1-S3, verified as App-level
// integration tests: <App> in a MemoryRouter, fetch stubbed with the
// responses of GAME-BE-002.2 and GAME-BE-012.1.

const ALICE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const BOB_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

function jsonResponse(status, body) {
  return { ok: status < 400, status, json: async () => body }
}

function errorResponse(status, code) {
  return jsonResponse(status, { error: { code, message: 'raw API message' } })
}

// Shows the current route so tests can assert where the router is.
function CurrentPath() {
  return <output data-testid="current-path">{useLocation().pathname}</output>
}

function renderApp(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <CurrentPath />
    </MemoryRouter>
  )
}

async function joinFromMatchesPage(matchId) {
  await userEvent.type(screen.getByLabelText('Match ID'), matchId)
  await userEvent.click(screen.getByRole('button', { name: 'Join' }))
}

// Match state for bob after joining m-1; alice is the active player.
const BOB_VIEW_OF_M1 = {
  match_id: 'm-1',
  mode: 'PvP',
  status: 'ACTIVE',
  phase: 'PLAY',
  active_player_id: ALICE_ID,
  players: [
    { player_id: ALICE_ID, health: 30, mana_slots: 1, mana: 1, hand_size: 4, deck_size: 16 },
    {
      player_id: BOB_ID,
      health: 30,
      mana_slots: 0,
      mana: 0,
      hand_size: 3,
      deck_size: 17,
      hand: [{ mana_cost: 1 }, { mana_cost: 2 }, { mana_cost: 3 }],
    },
  ],
  events: [],
}

afterEach(() => {
  clearSession()
})

// ---------------------------------------------------------------------------
// GAME-STORY-012-S1
// Given: bob is signed in and on /matches; alice created the PvP match m-1;
//        POST /api/matches/m-1/join returns 200 with bob's view (alice active)
//        and GET /api/matches/m-1 returns the same state
// When:  bob enters m-1 into Match ID and clicks Join
// Then:  the browser is on /matches/m-1 and the match view shows
//        "Opponent's turn"
// ---------------------------------------------------------------------------
test(
  'test_game_story_012_s1_given_bob_on_matches_and_open_pvp_match_m1_when_join_m1_then_on_match_view_with_opponents_turn',
  async () => {
    // GIVEN
    setSession('header.payload.signature', 'bob')
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, BOB_VIEW_OF_M1))
      .mockResolvedValue(jsonResponse(200, BOB_VIEW_OF_M1))
    renderApp('/matches')

    // WHEN
    await joinFromMatchesPage('m-1')

    // THEN
    await waitFor(() =>
      expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-1')
    )
    expect(await screen.findByText("Opponent's turn")).toBeInTheDocument()
    expect(global.fetch.mock.calls[0][0]).toBe('/api/matches/m-1/join')
    expect(global.fetch.mock.calls[1][0]).toBe('/api/matches/m-1')
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-012-S2
// Given: bob is signed in and on /matches;
//        POST /api/matches/unknown-id/join returns 404 MATCH_NOT_FOUND
// When:  bob enters unknown-id and clicks Join
// Then:  the alert "Match not found. Check the match ID." is shown and bob
//        stays on /matches
// ---------------------------------------------------------------------------
test(
  'test_game_story_012_s2_given_bob_on_matches_and_join_returns_404_when_join_unknown_id_then_match_not_found_alert_and_stays_on_matches',
  async () => {
    // GIVEN
    setSession('header.payload.signature', 'bob')
    global.fetch = vi.fn().mockResolvedValueOnce(errorResponse(404, 'MATCH_NOT_FOUND'))
    renderApp('/matches')

    // WHEN
    await joinFromMatchesPage('unknown-id')

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Match not found. Check the match ID.'
    )
    expect(screen.getByTestId('current-path')).toHaveTextContent(/^\/matches$/)
    expect(global.fetch.mock.calls[0][0]).toBe('/api/matches/unknown-id/join')
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-012-S3
// Given: charlie is signed in and on /matches;
//        POST /api/matches/m-1/join returns 409 MATCH_FULL
// When:  charlie enters m-1 and clicks Join
// Then:  the alert "This match already has two players." is shown and
//        charlie stays on /matches
// ---------------------------------------------------------------------------
test(
  'test_game_story_012_s3_given_charlie_on_matches_and_join_returns_409_match_full_when_join_m1_then_two_players_alert_and_stays_on_matches',
  async () => {
    // GIVEN
    setSession('header.payload.signature', 'charlie')
    global.fetch = vi.fn().mockResolvedValueOnce(errorResponse(409, 'MATCH_FULL'))
    renderApp('/matches')

    // WHEN
    await joinFromMatchesPage('m-1')

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This match already has two players.'
    )
    expect(screen.getByTestId('current-path')).toHaveTextContent(/^\/matches$/)
    expect(global.fetch.mock.calls[0][0]).toBe('/api/matches/m-1/join')
  }
)
