import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, getToken, getUsername, setSession } from './auth.js'

// IDENTITY-STORY-004 acceptance scenarios, verified as App-level integration
// tests: <App> in a MemoryRouter, fetch stubbed with API-shaped responses.

function jsonResponse(status, body) {
  return { ok: status < 400, status, json: async () => body }
}

const PENDING = new Promise(() => {})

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

async function logInAsAlice() {
  await userEvent.type(screen.getByLabelText(/username/i), 'alice')
  await userEvent.type(screen.getByLabelText(/password/i), 'Secret123')
  await userEvent.click(screen.getByRole('button', { name: 'Login' }))
}

beforeEach(() => {
  clearSession()
})

afterEach(() => {
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// IDENTITY-STORY-004-S1
// Given: the SPA holds no session token
// When:  the player opens /matches/m-1 and logs in as alice (login returns 200)
// Then:  the login page is shown first and no /api/matches/... request is sent
//        before the login; after the login the browser is on /matches/m-1
// ---------------------------------------------------------------------------
test(
  'test_identity_story_004_s1_given_no_session_when_open_match_m1_and_log_in_then_login_first_and_back_on_match_m1',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { token: 'header.payload.signature' }))
      .mockReturnValue(PENDING)

    // WHEN
    renderApp('/matches/m-1')
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
    await logInAsAlice()

    // THEN
    expect(global.fetch.mock.calls[0][0]).toBe('/api/auth/login')
    await waitFor(() =>
      expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-1')
    )
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-STORY-004-S2
// Given: alice has logged in and is on /matches
// When:  she reads the header and clicks Logout
// Then:  before the click the header shows "Signed in as alice"; after it the
//        session holds no token and no username, the login page is shown and
//        opening /matches again redirects to /login
// ---------------------------------------------------------------------------
test(
  'test_identity_story_004_s2_given_alice_logged_in_on_matches_when_logout_then_session_empty_and_matches_redirects_to_login',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { token: 'header.payload.signature' }))
    renderApp('/login')
    await logInAsAlice()
    // After the login alice lands on /menu (GAME-FE-015.1-S3); she then opens
    // /matches with the session kept in memory.
    await waitFor(() =>
      expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    )
    cleanup()
    renderApp('/matches')
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches')

    // WHEN
    const banner = screen.getByRole('banner')
    expect(banner).toHaveTextContent('Signed in as alice')
    await userEvent.click(within(banner).getByRole('button', { name: 'Logout' }))

    // THEN
    expect(getToken()).toBeNull()
    expect(getUsername()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
    cleanup()
    renderApp('/matches')
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login')
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-STORY-004-S3
// Given: alice is signed in and opens /matches/m-1; the API answers
//        GET /api/matches/m-1 with 401 Unauthorized (token expired)
// When:  the response is received
// Then:  the session holds no token, the login page is shown and no further
//        request is sent for m-1 (no retry loop, QS-S4)
// ---------------------------------------------------------------------------
test(
  'test_identity_story_004_s3_given_alice_on_match_m1_when_get_returns_401_then_session_ended_login_shown_no_retry',
  async () => {
    // GIVEN
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setSession('header.payload.signature', 'alice')
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Token expired.' } })
    )

    // WHEN
    renderApp('/matches/m-1')

    // THEN
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(getToken()).toBeNull()
    await vi.advanceTimersByTimeAsync(5000)
    expect(global.fetch).toHaveBeenCalledTimes(1)
    expect(global.fetch).toHaveBeenCalledWith('/api/matches/m-1', expect.any(Object))
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-STORY-004-S4
// Given: a visitor is on /login
// When:  the visitor follows the link Register, then on the registration page
//        follows the link Log in
// Then:  the registration form is shown after the first click and the login
//        form after the second click
// ---------------------------------------------------------------------------
test(
  'test_identity_story_004_s4_given_visitor_on_login_when_follow_register_then_log_in_links_then_both_forms_shown',
  async () => {
    // GIVEN
    renderApp('/login')

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Register' }))

    // THEN
    expect(screen.getByRole('heading', { name: 'Register' })).toBeInTheDocument()

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Log in' }))

    // THEN
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
  }
)
