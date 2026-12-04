import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

// The requests sent so far as "METHOD /url".
function sentRequests() {
  return global.fetch.mock.calls.map(([url, { method }]) => `${method} ${url}`)
}

function countRequests(request) {
  return sentRequests().filter((sent) => sent === request).length
}

const REMATCH_REQUEST = 'POST /api/matches/m-1/rematch'

// ---------------------------------------------------------------------------
// GAME-FE-017.2-S3
// Given: the viewer is on the finished PvC match m-1; POST
//        /api/matches/m-1/rematch stays pending until it is resolved with 201
//        and match_id m-2; GET /api/matches/m-2 returns an ACTIVE match on
//        the viewer's turn
// When:  the viewer clicks Rematch twice, then the request is resolved
// Then:  exactly one POST with the Bearer token was sent and the button was
//        disabled while it was pending; the current route is /matches/m-2,
//        GET /api/matches/m-2 was sent and "Your turn" is shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_2_s3_given_pending_rematch_request_when_click_twice_and_resolved_then_one_request_and_new_match_open',
  async () => {
    // GIVEN
    let resolveRematch
    const rematch = matchView({ id: 'm-2' })
    stubApi({
      'GET /api/matches/m-1': jsonResponse(200, finishedMatch()),
      [REMATCH_REQUEST]: () => new Promise((resolve) => (resolveRematch = resolve)),
      'GET /api/matches/m-2': jsonResponse(200, rematch),
    })
    renderApp('/matches/m-1')
    const button = await screen.findByRole('button', { name: 'Rematch' })

    // WHEN
    await userEvent.click(button)
    await userEvent.click(button)
    expect(button).toBeDisabled()
    resolveRematch(jsonResponse(201, rematch))

    // THEN
    expect(await screen.findByText('Your turn')).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-2')
    expect(countRequests(REMATCH_REQUEST)).toBe(1)
    expect(countRequests('GET /api/matches/m-2')).toBe(1)
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/matches/m-1/rematch',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${TOKEN}` }),
      })
    )
  }
)
