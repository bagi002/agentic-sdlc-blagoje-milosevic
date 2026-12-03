import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, getToken, getUsername } from './auth.js'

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
    await waitFor(() =>
      expect(screen.getByTestId('current-path')).toHaveTextContent('/matches')
    )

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
