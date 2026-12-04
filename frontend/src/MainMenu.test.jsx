import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, getToken, getUsername, setSession } from './auth.js'

// GAME-STORY-015 (Main Menu), verified as App-level integration tests:
// <App> in a MemoryRouter, fetch stubbed with API-shaped responses.

const TOKEN = 'header.payload.signature'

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

// alice's view of the PvC match m-1 (_match_view shape) while it is her turn.
const ALICE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const PVC_MATCH_M1 = {
  match_id: 'm-1',
  mode: 'PvC',
  status: 'ACTIVE',
  phase: 'PLAY',
  active_player_id: ALICE_ID,
  winner_id: null,
  players: [
    {
      player_id: ALICE_ID,
      health: 30,
      mana_slots: 1,
      mana: 1,
      hand_size: 4,
      deck_size: 16,
      hand: [0, 1, 2, 3].map((cost) => ({ mana_cost: cost })),
    },
    {
      player_id: 'computer',
      health: 30,
      mana_slots: 0,
      mana: 0,
      hand_size: 3,
      deck_size: 17,
    },
  ],
  events: [],
}

function jsonResponse(status, body) {
  return { ok: status < 400, status, json: async () => body }
}

async function logInAsAlice() {
  await userEvent.type(screen.getByLabelText(/username/i), 'alice')
  await userEvent.type(screen.getByLabelText(/password/i), 'Secret123')
  await userEvent.click(screen.getByRole('button', { name: 'Login' }))
}

function expectMenuEntriesInOrder() {
  const entries = [...screen.getByRole('main').querySelectorAll('a, button')]
  expect(entries.map((entry) => [entry.tagName, entry.textContent])).toEqual([
    ['BUTTON', 'Play vs Computer'],
    ['A', 'Play vs Player'],
    ['A', 'Guide'],
    ['BUTTON', 'Log out'],
  ])
}

beforeEach(() => {
  clearSession()
  global.fetch = vi.fn()
})

afterEach(() => {
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// GAME-FE-015.1-S1
// Given: the session holds a token for alice
// When:  <App> is rendered at /
// Then:  the current route is /menu and the heading "Main menu" is shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_1_s1_given_token_for_alice_when_render_root_then_route_is_menu_and_heading_shown',
  () => {
    // GIVEN
    setSession(TOKEN, 'alice')

    // WHEN
    renderApp('/')

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    expect(screen.getByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.1-S2
// Given: the session holds no token
// When:  <App> is rendered at /
// Then:  the current route is /login and the login form is shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_1_s2_given_no_token_when_render_root_then_route_is_login_and_login_form_shown',
  () => {
    // GIVEN
    clearSession()

    // WHEN
    renderApp('/')

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login')
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.1-S3
// Given: the visitor opened /login directly; POST /api/auth/login returns 200
//        with a token
// When:  the visitor submits valid credentials
// Then:  the current route is /menu (not /matches)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_1_s3_given_login_opened_directly_when_valid_credentials_submitted_then_route_is_menu',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(200, { token: TOKEN }))
    renderApp('/login')

    // WHEN
    await logInAsAlice()

    // THEN
    await waitFor(() =>
      expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    )
    expect(screen.getByTestId('current-path')).not.toHaveTextContent('/matches')
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.1-S4
// Given: no token, <App> rendered at /matches/m-1 so the login form is shown;
//        POST /api/auth/login returns 200 with a token
// When:  the player submits valid credentials
// Then:  the current route is /matches/m-1 (not /menu)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_1_s4_given_redirected_from_match_m1_when_valid_credentials_submitted_then_route_is_match_m1_not_menu',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { token: TOKEN }))
      .mockReturnValue(new Promise(() => {}))
    renderApp('/matches/m-1')
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()

    // WHEN
    await logInAsAlice()

    // THEN
    await waitFor(() =>
      expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-1')
    )
    expect(screen.getByTestId('current-path')).not.toHaveTextContent('/menu')
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.1-S5
// Given: the session holds no token
// When:  <App> is rendered at /menu, and the player then logs in with valid
//        credentials
// Then:  the login form is shown on the first render and fetch was not called
//        before the login; after the login the current route is /menu
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_1_s5_given_no_token_when_render_menu_and_log_in_then_login_first_and_back_on_menu',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(200, { token: TOKEN }))

    // WHEN
    renderApp('/menu')

    // THEN
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()

    // WHEN
    await logInAsAlice()

    // THEN
    await waitFor(() =>
      expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    )
    expect(screen.getByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.2-S1
// Given: the session holds a token for alice
// When:  <App> is rendered at /menu
// Then:  the heading "Main menu" is shown; the entries are, in this order, the
//        button "Play vs Computer", the link "Play vs Player" (href /matches),
//        the link "Guide" (href /guide) and the button "Log out"; fetch was
//        not called on render
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_2_s1_given_token_for_alice_when_render_menu_then_four_entries_in_order_and_no_fetch',
  () => {
    // GIVEN
    setSession(TOKEN, 'alice')

    // WHEN
    renderApp('/menu')

    // THEN
    expect(screen.getByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
    expectMenuEntriesInOrder()
    expect(screen.getByRole('link', { name: 'Play vs Player' })).toHaveAttribute('href', '/matches')
    expect(screen.getByRole('link', { name: 'Guide' })).toHaveAttribute('href', '/guide')
    expect(global.fetch).not.toHaveBeenCalled()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.2-S2
// Given: alice is on /menu; POST /api/matches stays pending until the test
//        resolves it
// When:  alice clicks "Play vs Computer" twice
// Then:  fetch was called exactly once, with POST /api/matches, the header
//        Authorization: Bearer <token> and the body { "mode": "PvC" }; while
//        the request is pending the button is disabled
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_2_s2_given_create_pending_when_click_play_vs_computer_twice_then_one_pvc_request_and_button_disabled',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    global.fetch = vi.fn().mockReturnValue(new Promise(() => {}))
    renderApp('/menu')
    const playVsComputer = screen.getByRole('button', { name: 'Play vs Computer' })

    // WHEN
    await userEvent.dblClick(playVsComputer)

    // THEN
    expect(global.fetch).toHaveBeenCalledTimes(1)
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/matches',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: `Bearer ${TOKEN}` }),
        body: JSON.stringify({ mode: 'PvC' }),
      })
    )
    expect(playVsComputer).toBeDisabled()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.2-S3
// Given: POST /api/matches returns 201 Created with match_id m-7
// When:  the response is received
// Then:  the current route is /matches/m-7
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_2_s3_given_create_returns_201_with_m7_when_response_received_then_route_is_match_m7',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(201, { match_id: 'm-7' }))
      .mockReturnValue(new Promise(() => {}))
    renderApp('/menu')

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Play vs Computer' }))

    // THEN
    await waitFor(() =>
      expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-7')
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.2-S4
// Given: POST /api/matches returns 500 (or the network request fails)
// When:  alice clicks "Play vs Computer"
// Then:  the alert shows "Something went wrong. Please try again."; the route
//        is still /menu, the button is enabled again and "500" is not shown
// ---------------------------------------------------------------------------
test.each([
  ['returns 500', () => Promise.resolve(jsonResponse(500, {}))],
  ['fails on the network', () => Promise.reject(new TypeError('Failed to fetch'))],
])(
  'test_game_fe_015_2_s4_given_create_fails_when_click_play_vs_computer_then_readable_alert_and_still_on_menu (%s)',
  async (_case, respond) => {
    // GIVEN
    setSession(TOKEN, 'alice')
    global.fetch = vi.fn().mockImplementation(respond)
    renderApp('/menu')

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Play vs Computer' }))

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.'
    )
    expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    expect(screen.getByRole('button', { name: 'Play vs Computer' })).toBeEnabled()
    expect(screen.queryByText(/500/)).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.2-S5
// Given: alice is on /menu
// When:  alice clicks the link "Play vs Player"
// Then:  the current route is /matches and the button "Create" and the field
//        "Match ID" are shown; fetch was not called
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_2_s5_given_alice_on_menu_when_click_play_vs_player_then_matches_page_shown_and_no_fetch',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    renderApp('/menu')

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Play vs Player' }))

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches')
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument()
    expect(screen.getByLabelText('Match ID')).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.2-S6
// Given: alice is on /menu with a session
// When:  alice clicks "Log out"
// Then:  getToken() and getUsername() return null; the current route is
//        /login and no banner with "Signed in as" is present
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_2_s6_given_alice_on_menu_when_click_log_out_then_session_cleared_and_route_is_login',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    renderApp('/menu')

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))

    // THEN
    expect(getToken()).toBeNull()
    expect(getUsername()).toBeNull()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login')
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(screen.queryByText(/Signed in as/)).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.3-S1
// Given: the session holds a token and the username alice
// When:  <App> is rendered at /menu, at /matches and at /matches/m-1 (each
//        separately)
// Then:  on each page the banner landmark contains a link "Main menu" with
//        href /menu, the text "Signed in as alice" and the button "Logout"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_3_s1_given_session_for_alice_when_render_each_guarded_page_then_banner_has_main_menu_link',
  () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    global.fetch = vi.fn().mockReturnValue(new Promise(() => {}))

    for (const path of ['/menu', '/matches', '/matches/m-1']) {
      // WHEN
      renderApp(path)

      // THEN
      const banner = screen.getByRole('banner')
      expect(within(banner).getByRole('link', { name: 'Main menu' })).toHaveAttribute(
        'href',
        '/menu'
      )
      expect(banner).toHaveTextContent('Signed in as alice')
      expect(within(banner).getByRole('button', { name: 'Logout' })).toBeInTheDocument()
      cleanup()
    }
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.3-S2
// Given: alice is on /matches
// When:  alice clicks the header link "Main menu"
// Then:  the current route is /menu and the heading "Main menu" is shown; the
//        session is unchanged (getToken() still returns the token)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_3_s2_given_alice_on_matches_when_click_main_menu_link_then_menu_shown_and_session_unchanged',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    renderApp('/matches')

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Main menu' }))

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    expect(screen.getByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
    expect(getToken()).toBe(TOKEN)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-015.3-S3
// Given: the session holds no token
// When:  <App> is rendered at /login, and separately at /register
// Then:  no link named "Main menu" and no button named "Logout" are present
// ---------------------------------------------------------------------------
test(
  'test_game_fe_015_3_s3_given_no_token_when_render_login_and_register_then_no_main_menu_link_and_no_logout',
  () => {
    // GIVEN
    clearSession()

    for (const path of ['/login', '/register']) {
      // WHEN
      renderApp(path)

      // THEN
      expect(screen.queryByRole('link', { name: 'Main menu' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument()
      cleanup()
    }
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-015-S1
// Given: no session and the player opens /login directly; POST /api/auth/login
//        returns 200 with a token
// When:  the player logs in as alice with a valid password
// Then:  the browser is on /menu; the heading "Main menu" and the four entries
//        are shown in order; the banner shows "Signed in as alice" and a link
//        "Main menu"
// ---------------------------------------------------------------------------
test(
  'test_game_story_015_s1_given_no_session_on_login_when_alice_logs_in_then_main_menu_with_entries_and_header_shown',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(200, { token: TOKEN }))
    renderApp('/login')

    // WHEN
    await logInAsAlice()

    // THEN
    expect(await screen.findByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    expectMenuEntriesInOrder()
    const banner = screen.getByRole('banner')
    expect(banner).toHaveTextContent('Signed in as alice')
    expect(within(banner).getByRole('link', { name: 'Main menu' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-015-S2
// Given: alice is signed in and on /menu; POST /api/matches returns 201 with
//        the PvC match view of m-1 (her turn, PLAY phase) and
//        GET /api/matches/m-1 returns the same state
// When:  alice clicks "Play vs Computer"
// Then:  exactly one POST /api/matches with body { "mode": "PvC" } was sent
//        (QS-U9); the browser is on /matches/m-1 and shows "Your turn"
// ---------------------------------------------------------------------------
test(
  'test_game_story_015_s2_given_alice_on_menu_when_click_play_vs_computer_then_one_pvc_create_and_match_view_shows_your_turn',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    global.fetch = vi.fn(async (_url, { method }) =>
      jsonResponse(method === 'POST' ? 201 : 200, PVC_MATCH_M1)
    )
    renderApp('/menu')

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Play vs Computer' }))

    // THEN
    expect(await screen.findByText('Your turn')).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-1')
    const posts = global.fetch.mock.calls.filter(([, options]) => options.method === 'POST')
    expect(posts.map(([url, options]) => [url, JSON.parse(options.body)])).toEqual([
      ['/api/matches', { mode: 'PvC' }],
    ])
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-015-S3
// Given: alice is signed in and on /menu
// When:  alice clicks "Play vs Player"
// Then:  the browser is on /matches and shows the create form (button
//        "Create") and the join form (field "Match ID"); no request was sent
//        by the click; back on /menu, the link "Guide" points to /guide
// ---------------------------------------------------------------------------
test(
  'test_game_story_015_s3_given_alice_on_menu_when_click_play_vs_player_then_matches_page_and_guide_link_back_on_menu',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    renderApp('/menu')

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Play vs Player' }))

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches')
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument()
    expect(screen.getByLabelText('Match ID')).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('link', { name: 'Main menu' }))
    expect(screen.getByRole('link', { name: 'Guide' })).toHaveAttribute('href', '/guide')
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-015-S4
// Given: alice is signed in and on /menu
// When:  alice clicks "Log out"
// Then:  getToken() and getUsername() return null; the login form is shown;
//        opening /menu again shows the login form (guarded route)
// ---------------------------------------------------------------------------
test(
  'test_game_story_015_s4_given_alice_on_menu_when_click_log_out_then_session_ended_and_menu_guarded',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    renderApp('/menu')

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))

    // THEN
    expect(getToken()).toBeNull()
    expect(getUsername()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
    cleanup()
    renderApp('/menu')
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-015-S5
// Given: the session holds a token for alice in the first case and no token in
//        the second case
// When:  <App> is rendered at /
// Then:  with a token the main menu is shown and the route is /menu; without a
//        token the login form is shown and the route is /login; in neither
//        case is fetch called
// ---------------------------------------------------------------------------
test.each([
  ['token for alice', TOKEN, '/menu', 'Main menu'],
  ['no token', null, '/login', 'Login'],
])(
  'test_game_story_015_s5_given_session_or_none_when_render_root_then_route_follows_session_and_no_fetch (%s)',
  (_case, token, expectedPath, expectedHeading) => {
    // GIVEN
    setSession(token, token && 'alice')

    // WHEN
    renderApp('/')

    // THEN
    expect(screen.getByRole('heading', { name: expectedHeading })).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent(expectedPath)
    expect(global.fetch).not.toHaveBeenCalled()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-015-S6
// Given: alice is signed in and on /matches/m-1, an ACTIVE match where it is
//        her turn
// When:  alice clicks the link "Main menu" in the header
// Then:  the browser is on /menu and the heading "Main menu" is shown; no
//        request to /api/matches/m-1 is sent after the click
// ---------------------------------------------------------------------------
test(
  'test_game_story_015_s6_given_alice_on_match_m1_when_click_header_main_menu_then_menu_shown_and_no_more_match_requests',
  async () => {
    // GIVEN
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setSession(TOKEN, 'alice')
    global.fetch = vi.fn().mockResolvedValue(jsonResponse(200, PVC_MATCH_M1))
    renderApp('/matches/m-1')
    expect(await screen.findByText('Your turn')).toBeInTheDocument()
    global.fetch.mockClear()

    // WHEN
    await userEvent.click(
      within(screen.getByRole('banner')).getByRole('link', { name: 'Main menu' })
    )

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    expect(screen.getByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
    await vi.advanceTimersByTimeAsync(10000)
    expect(global.fetch).not.toHaveBeenCalled()
  }
)
