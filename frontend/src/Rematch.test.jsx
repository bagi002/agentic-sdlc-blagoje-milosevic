import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

// GAME-STORY-017 (Rematch), verified as App-level integration tests: <App> in
// a MemoryRouter, fetch stubbed per route with responses of the _match_view
// shape including winner_id and rematch_id.

const TOKEN = 'header.payload.signature'
const ALICE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const BOB_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

// Shows the current route so tests can assert where the router is.
function CurrentPath() {
  return <span data-testid="current-path">{useLocation().pathname}</span>
}

function renderApp(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <CurrentPath />
    </MemoryRouter>
  )
}

function jsonResponse(status, body) {
  return { ok: status < 400, status, json: async () => body }
}

// Answers each "METHOD /url" with its response; a function is called for
// every request, so a test can change or delay the answer.
function stubApi(routes) {
  global.fetch = vi.fn(async (url, { method }) => {
    const route = routes[`${method} ${url}`]
    return typeof route === 'function' ? route() : route
  })
}

// The viewer's match against the computer (PvC) or the other player (PvP).
function matchView({
  id = 'm-1',
  mode = 'PvC',
  viewerId = ALICE_ID,
  opponentId = mode === 'PvC' ? 'computer' : BOB_ID,
  handCosts = [3, 1],
  ...changes
} = {}) {
  return {
    match_id: id,
    mode,
    status: 'ACTIVE',
    phase: 'PLAY',
    active_player_id: viewerId,
    winner_id: null,
    rematch_id: null,
    players: [
      {
        player_id: viewerId,
        health: 30,
        mana_slots: 3,
        mana: 3,
        hand_size: handCosts.length,
        deck_size: 16,
        hand: handCosts.map((cost) => ({ mana_cost: cost })),
      },
      { player_id: opponentId, health: 30, mana_slots: 0, mana: 0, hand_size: 3, deck_size: 17 },
    ],
    events: [],
    ...changes,
  }
}

function finishedMatch(options = {}) {
  return matchView({ status: 'FINISHED', winner_id: ALICE_ID, ...options })
}

beforeEach(() => {
  setSession(TOKEN, 'alice')
})

afterEach(() => {
  clearSession()
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// GAME-FE-017.2-S1
// Given: GET /api/matches/m-1 returns a FINISHED match with rematch_id null,
//        once as PvC won by the viewer and once as PvP won by the opponent
// When:  the viewer opens /matches/m-1 in each case
// Then:  the group "Game over actions" contains the enabled buttons Rematch
//        and Main menu; the status element shows exactly "You won" and
//        "You lost"; "Your opponent wants a rematch" is not shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_2_s1_given_finished_pvc_and_pvp_match_when_open_match_then_banner_with_rematch_and_main_menu',
  async () => {
    // GIVEN
    const cases = [
      { match: finishedMatch(), banner: 'You won' },
      { match: finishedMatch({ mode: 'PvP', winner_id: BOB_ID }), banner: 'You lost' },
    ]
    for (const { match, banner } of cases) {
      stubApi({ 'GET /api/matches/m-1': jsonResponse(200, match) })

      // WHEN
      const { unmount } = renderApp('/matches/m-1')

      // THEN
      const actions = within(await screen.findByRole('group', { name: 'Game over actions' }))
      expect(actions.getByRole('button', { name: 'Rematch' })).toBeEnabled()
      expect(actions.getByRole('button', { name: 'Main menu' })).toBeEnabled()
      expect(screen.getByRole('status').textContent).toBe(banner)
      expect(screen.queryByText('Your opponent wants a rematch')).not.toBeInTheDocument()
      unmount()
    }
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.2-S2
// Given: GET /api/matches/m-1 returns an ACTIVE match on the viewer's turn
// When:  the viewer opens /matches/m-1
// Then:  no group "Game over actions" and no buttons Rematch or Main menu are
//        shown; the header link Main menu is still present
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_2_s2_given_active_match_when_open_match_then_no_game_over_actions',
  async () => {
    // GIVEN
    stubApi({ 'GET /api/matches/m-1': jsonResponse(200, matchView()) })

    // WHEN
    renderApp('/matches/m-1')

    // THEN
    expect(await screen.findByText('Your turn')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Game over actions' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rematch' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Main menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Main menu' })).toBeInTheDocument()
  }
)
