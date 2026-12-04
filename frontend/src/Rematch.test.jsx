import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, getToken, setSession } from './auth.js'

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

function errorResponse(status, code) {
  return jsonResponse(status, { error: { code, message: 'raw API message' } })
}

// ---------------------------------------------------------------------------
// GAME-FE-017.2-S6
// Given: the viewer is on the finished match m-1; POST
//        /api/matches/m-1/rematch returns 409 with code MATCH_NOT_FINISHED
// When:  the viewer clicks Rematch
// Then:  the alert shows "This match is not finished yet." and 409 is not
//        shown; the current route is still /matches/m-1 and Rematch is enabled
//        again; with a 500 the alert shows the generic message
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_2_s6_given_rematch_rejected_when_click_rematch_then_readable_alert_and_button_enabled_again',
  async () => {
    // GIVEN
    const answers = [errorResponse(409, 'MATCH_NOT_FINISHED'), errorResponse(500, 'INTERNAL')]
    stubApi({
      'GET /api/matches/m-1': jsonResponse(200, finishedMatch()),
      [REMATCH_REQUEST]: () => answers.shift(),
    })
    renderApp('/matches/m-1')
    const button = await screen.findByRole('button', { name: 'Rematch' })

    // WHEN
    await userEvent.click(button)

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent('This match is not finished yet.')
    expect(screen.queryByText(/409/)).not.toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-1')
    expect(button).toBeEnabled()

    // WHEN (the next request fails with 500)
    await userEvent.click(button)

    // THEN
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong. Please try again.')
    expect(button).toBeEnabled()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.2-S4
// Given: the viewer won m-1 with a card that is still in the play area, and an
//        alert of a failed rematch request is shown; the second request
//        navigates to /matches/m-2, whose GET returns an ACTIVE match with a
//        larger hand and no events
// When:  the GET /api/matches/m-2 response is received
// Then:  no banner "You won", no group "Game over actions", no alert, no
//        played card and no tile with the class card--drawn are shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_2_s4_given_finished_match_with_card_and_alert_when_rematch_loaded_then_nothing_of_finished_match_shown',
  async () => {
    // GIVEN
    const rematch = matchView({ id: 'm-2', handCosts: [0, 2, 4, 6] })
    const answers = [errorResponse(500, 'INTERNAL'), jsonResponse(201, rematch)]
    stubApi({
      'GET /api/matches/m-1': jsonResponse(200, matchView()),
      'POST /api/matches/m-1/cards': jsonResponse(
        200,
        finishedMatch({
          handCosts: [1],
          events: [{ type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3 }],
        })
      ),
      [REMATCH_REQUEST]: () => answers.shift(),
      'GET /api/matches/m-2': jsonResponse(200, rematch),
    })
    const { container } = renderApp('/matches/m-1')
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))
    expect(await screen.findByText('You won')).toBeInTheDocument()
    expect(screen.getByLabelText('Played card, 3 mana')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Rematch' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Rematch' }))
    expect(await screen.findByText('Your turn')).toBeInTheDocument()

    // THEN
    expect(screen.queryByText('You won')).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Game over actions' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Played card/)).not.toBeInTheDocument()
    expect(container.querySelector('.card--drawn')).toBeNull()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.2-S5
// Given: the viewer is on the finished PvC match m-1, which already has
//        rematch_id m-2; POST /api/matches/m-1/rematch returns 200 with m-2
// When:  the viewer clicks Rematch
// Then:  the current route is /matches/m-2
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_2_s5_given_pvc_match_with_existing_rematch_when_click_rematch_then_existing_rematch_open',
  async () => {
    // GIVEN
    const rematch = matchView({ id: 'm-2' })
    stubApi({
      'GET /api/matches/m-1': jsonResponse(200, finishedMatch({ rematch_id: 'm-2' })),
      [REMATCH_REQUEST]: jsonResponse(200, rematch),
      'GET /api/matches/m-2': jsonResponse(200, rematch),
    })
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Rematch' }))

    // THEN
    expect(await screen.findByText('Your turn')).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-2')
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.2-S7
// Given: the viewer is on the finished match m-1
// When:  the viewer clicks the button Main menu
// Then:  the current route is /menu and the heading "Main menu" is shown;
//        fetch was not called by the click
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_2_s7_given_finished_match_when_click_main_menu_then_menu_open_without_request',
  async () => {
    // GIVEN
    stubApi({ 'GET /api/matches/m-1': jsonResponse(200, finishedMatch()) })
    renderApp('/matches/m-1')
    const button = await screen.findByRole('button', { name: 'Main menu' })
    global.fetch.mockClear()

    // WHEN
    await userEvent.click(button)

    // THEN
    expect(await screen.findByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    expect(global.fetch).not.toHaveBeenCalled()
  }
)

// Lets fake time pass and applies the responses received meanwhile.
function elapse(milliseconds) {
  return act(() => vi.advanceTimersByTimeAsync(milliseconds))
}

const POLL_REQUEST = 'GET /api/matches/m-1'
const THREE_INTERVALS = 3 * 5000

// ---------------------------------------------------------------------------
// GAME-FE-017.3-S1
// Given: fake timers; GET /api/matches/m-1 returns a FINISHED PvP match with
//        rematch_id null on load and on every poll
// When:  the viewer opens /matches/m-1 and 4.9 s, 0.1 s and 5 s elapse
// Then:  no poll within 4.9 s, exactly one at 5 s and a second one at 10 s;
//        the button Rematch stays shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_3_s1_given_finished_pvp_match_without_rematch_when_10_s_elapse_then_polled_every_5_s',
  async () => {
    // GIVEN
    vi.useFakeTimers()
    stubApi({ [POLL_REQUEST]: jsonResponse(200, finishedMatch({ mode: 'PvP' })) })

    // WHEN
    renderApp('/matches/m-1')
    await elapse(0)
    const requestCounts = [countRequests(POLL_REQUEST)]
    for (const milliseconds of [4900, 100, 5000]) {
      await elapse(milliseconds)
      requestCounts.push(countRequests(POLL_REQUEST))
    }

    // THEN
    expect(requestCounts).toEqual([1, 1, 2, 3])
    expect(screen.getByRole('button', { name: 'Rematch' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.3-S2
// Given: fake timers; GET /api/matches/m-1 returns a FINISHED PvC match with
//        rematch_id null
// When:  the viewer opens /matches/m-1 and three intervals of 5 s elapse
// Then:  fetch was called only once (the initial load)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_3_s2_given_finished_pvc_match_when_three_intervals_elapse_then_no_poll',
  async () => {
    // GIVEN
    vi.useFakeTimers()
    stubApi({ [POLL_REQUEST]: jsonResponse(200, finishedMatch()) })

    // WHEN
    renderApp('/matches/m-1')
    await elapse(0)
    await elapse(THREE_INTERVALS)

    // THEN
    expect(screen.getByText('You won')).toBeInTheDocument()
    expect(global.fetch).toHaveBeenCalledTimes(1)
  }
)

function expectJoinRematchOffered() {
  expect(screen.getByText('Your opponent wants a rematch')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Join rematch' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Rematch' })).not.toBeInTheDocument()
}

// ---------------------------------------------------------------------------
// GAME-FE-017.3-S3
// Given: fake timers; the viewer is on the finished PvP match m-1 with
//        rematch_id null; the next poll returns it with rematch_id m-2
// When:  5 s elapse, then three more intervals of 5 s
// Then:  after the first poll "Your opponent wants a rematch" (announced
//        politely) and the button Join rematch are shown, and no button
//        Rematch; the banner is unchanged; no further poll is sent
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_3_s3_given_poll_reports_rematch_when_received_then_join_rematch_shown_and_polling_stopped',
  async () => {
    // GIVEN
    vi.useFakeTimers()
    const finished = finishedMatch({ mode: 'PvP' })
    const answers = [finished, { ...finished, rematch_id: 'm-2' }]
    stubApi({ [POLL_REQUEST]: () => jsonResponse(200, answers.shift()) })
    renderApp('/matches/m-1')
    await elapse(0)

    // WHEN
    await elapse(5000)

    // THEN
    expectJoinRematchOffered()
    expect(screen.getByText('Your opponent wants a rematch')).toHaveAttribute(
      'aria-live',
      'polite'
    )
    expect(screen.getByRole('status').textContent).toBe('You won')

    // WHEN
    await elapse(THREE_INTERVALS)

    // THEN
    expect(countRequests(POLL_REQUEST)).toBe(2)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.3-S4
// Given: fake timers; GET /api/matches/m-1 returns a FINISHED PvP match with
//        rematch_id m-2
// When:  the viewer opens /matches/m-1 and three intervals of 5 s elapse
// Then:  Join rematch is offered on the first render of the match; fetch was
//        called only once (the initial load)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_3_s4_given_match_loaded_with_rematch_when_open_match_then_join_rematch_at_once_and_no_poll',
  async () => {
    // GIVEN
    vi.useFakeTimers()
    stubApi({
      [POLL_REQUEST]: jsonResponse(200, finishedMatch({ mode: 'PvP', rematch_id: 'm-2' })),
    })

    // WHEN
    renderApp('/matches/m-1')
    await elapse(0)

    // THEN
    expectJoinRematchOffered()

    // WHEN
    await elapse(THREE_INTERVALS)

    // THEN
    expect(global.fetch).toHaveBeenCalledTimes(1)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.3-S5
// Given: the viewer is on the finished PvP match m-1 showing Join rematch;
//        POST /api/matches/m-1/rematch returns 200 with match_id m-2, where
//        the opponent is active
// When:  the viewer clicks Join rematch
// Then:  exactly one POST was sent; the current route is /matches/m-2 and
//        "Opponent's turn" is shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_3_s5_given_join_rematch_shown_when_click_then_shared_match_open_on_opponents_turn',
  async () => {
    // GIVEN
    const rematch = matchView({ id: 'm-2', mode: 'PvP', active_player_id: BOB_ID })
    stubApi({
      [POLL_REQUEST]: jsonResponse(200, finishedMatch({ mode: 'PvP', rematch_id: 'm-2' })),
      [REMATCH_REQUEST]: jsonResponse(200, rematch),
      'GET /api/matches/m-2': jsonResponse(200, rematch),
    })
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Join rematch' }))

    // THEN
    expect(await screen.findByText("Opponent's turn")).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-2')
    expect(countRequests(REMATCH_REQUEST)).toBe(1)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.3-S6
// Given: fake timers; the viewer is on the finished PvP match m-1 with
//        rematch_id null, so the view polls every 5 s
// When:  the viewer clicks Main menu, then three intervals of 5 s elapse
// Then:  no GET /api/matches/m-1 is sent after the click
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_3_s6_given_rematch_polling_when_click_main_menu_then_no_further_poll',
  async () => {
    // GIVEN
    vi.useFakeTimers()
    stubApi({ [POLL_REQUEST]: jsonResponse(200, finishedMatch({ mode: 'PvP' })) })
    renderApp('/matches/m-1')
    await elapse(0)
    await elapse(5000)
    expect(countRequests(POLL_REQUEST)).toBe(2)

    // WHEN
    fireEvent.click(screen.getByRole('button', { name: 'Main menu' }))
    await elapse(THREE_INTERVALS)

    // THEN
    expect(countRequests(POLL_REQUEST)).toBe(2)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-017.3-S7
// Given: fake timers; the viewer is on the finished PvP match m-1 with
//        rematch_id null; the next poll returns 401 with code UNAUTHORIZED
// When:  5 s elapse, then three more intervals of 5 s
// Then:  getToken() returns null and the login form is shown; no further
//        GET /api/matches/m-1 is sent (QS-S4)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_017_3_s7_given_rematch_poll_returns_401_when_received_then_session_ended_and_no_retry',
  async () => {
    // GIVEN
    vi.useFakeTimers()
    const answers = [
      jsonResponse(200, finishedMatch({ mode: 'PvP' })),
      errorResponse(401, 'UNAUTHORIZED'),
    ]
    stubApi({ [POLL_REQUEST]: () => answers.shift() })
    renderApp('/matches/m-1')
    await elapse(0)

    // WHEN
    await elapse(5000)
    await elapse(THREE_INTERVALS)

    // THEN
    expect(getToken()).toBeNull()
    expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument()
    expect(countRequests(POLL_REQUEST)).toBe(2)
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-017-S5
// Given: alice is on /matches/m-1, a PvC match she has won; POST
//        /api/matches/m-1/rematch returns 201 with m-2, where alice is active
//        with health 30; GET /api/matches/m-2 returns the same state
// When:  alice clicks Rematch
// Then:  exactly one POST was sent; the current route is /matches/m-2 with
//        "Your turn" and "Health: 30", without "You won" and Rematch
// ---------------------------------------------------------------------------
test(
  'test_game_story_017_s5_given_alice_won_pvc_match_when_click_rematch_then_new_game_open',
  async () => {
    // GIVEN
    const rematch = matchView({ id: 'm-2' })
    stubApi({
      'GET /api/matches/m-1': jsonResponse(200, finishedMatch()),
      [REMATCH_REQUEST]: jsonResponse(201, rematch),
      'GET /api/matches/m-2': jsonResponse(200, rematch),
    })
    renderApp('/matches/m-1')
    expect(await screen.findByText('You won')).toBeInTheDocument()

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Rematch' }))

    // THEN
    expect(await screen.findByText('Your turn')).toBeInTheDocument()
    expect(screen.getByText('Health: 30')).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-2')
    expect(screen.queryByText('You won')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rematch' })).not.toBeInTheDocument()
    expect(countRequests(REMATCH_REQUEST)).toBe(1)
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-017-S6
// Given: bob is on /matches/m-1, a PvP match won by alice, with rematch_id
//        null; alice has requested the rematch m-2, so the next GET returns
//        rematch_id m-2; POST /api/matches/m-1/rematch returns 200 with m-2,
//        where alice is active
// When:  the 5-second poll interval elapses and bob clicks Join rematch
// Then:  after the poll the rematch is offered and no further poll is sent
//        (QS-U11); after the click /matches/m-2 shows "Opponent's turn"
// ---------------------------------------------------------------------------
test(
  'test_game_story_017_s6_given_alice_requested_rematch_when_bob_polls_and_joins_then_bob_in_shared_match',
  async () => {
    // GIVEN
    vi.useFakeTimers()
    setSession(TOKEN, 'bob')
    const bobsView = { mode: 'PvP', viewerId: BOB_ID, opponentId: ALICE_ID }
    const rematch = matchView({ ...bobsView, id: 'm-2', active_player_id: ALICE_ID })
    const polls = [finishedMatch(bobsView), finishedMatch({ ...bobsView, rematch_id: 'm-2' })]
    stubApi({
      [POLL_REQUEST]: () => jsonResponse(200, polls.shift()),
      [REMATCH_REQUEST]: jsonResponse(200, rematch),
      'GET /api/matches/m-2': jsonResponse(200, rematch),
    })
    renderApp('/matches/m-1')
    await elapse(0)
    expect(screen.getByRole('status').textContent).toBe('You lost')

    // WHEN
    await elapse(5000)

    // THEN
    expectJoinRematchOffered()
    await elapse(THREE_INTERVALS)
    expect(countRequests(POLL_REQUEST)).toBe(2)

    // WHEN
    fireEvent.click(screen.getByRole('button', { name: 'Join rematch' }))
    await elapse(0)

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-2')
    expect(screen.getByText("Opponent's turn")).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-017-S7
// Given: alice is on /matches/m-1, a finished PvP match with rematch_id null,
//        so the view polls every 5 s
// When:  alice clicks the button Main menu under the banner
// Then:  the current route is /menu with the heading "Main menu"; no request
//        was sent by the click or after further 5-second intervals
// ---------------------------------------------------------------------------
test(
  'test_game_story_017_s7_given_finished_pvp_match_when_click_main_menu_then_menu_open_and_polling_stopped',
  async () => {
    // GIVEN
    vi.useFakeTimers()
    stubApi({ [POLL_REQUEST]: jsonResponse(200, finishedMatch({ mode: 'PvP' })) })
    renderApp('/matches/m-1')
    await elapse(0)
    global.fetch.mockClear()

    // WHEN
    fireEvent.click(screen.getByRole('button', { name: 'Main menu' }))
    await elapse(THREE_INTERVALS)

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    expect(screen.getByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  }
)
