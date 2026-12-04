import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, getToken, getUsername, setSession } from './auth.js'

beforeEach(() => {
  clearSession()
})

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

// ---------------------------------------------------------------------------
// Entry point of the SPA (http://localhost/)
// Given: the player opens the root URL
// When:  the app renders
// Then:  the player lands on the login page instead of an empty screen
// ---------------------------------------------------------------------------
test('test_app_given_root_url_when_opened_then_login_page_is_shown', () => {
  // GIVEN
  const initialEntries = ['/']

  // WHEN
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <App />
    </MemoryRouter>
  )

  // THEN
  expect(screen.getByLabelText(/username/i)).toBeInTheDocument()
  expect(screen.getByLabelText(/password/i)).toBeInTheDocument()
})

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.2-S1
// Given: the visitor is on /login
// When:  the visitor clicks the link named "Register"
// Then:  the registration form (heading "Register") is shown
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_2_s1_given_login_page_when_click_register_link_then_registration_form_shown',
  async () => {
    // GIVEN
    renderApp('/login')

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Register' }))

    // THEN
    expect(screen.getByRole('heading', { name: 'Register' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.2-S2
// Given: the visitor is on /register
// When:  the visitor clicks the link named "Log in"
// Then:  the login form (heading "Login") is shown
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_2_s2_given_register_page_when_click_log_in_link_then_login_form_shown',
  async () => {
    // GIVEN
    renderApp('/register')

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Log in' }))

    // THEN
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.3-S1
// Given: the session holds no token
// When:  <App> is rendered at /matches
// Then:  the login form is shown on the first render and fetch was not called
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_3_s1_given_no_token_when_render_matches_then_login_form_and_no_fetch',
  () => {
    // GIVEN
    global.fetch = vi.fn()

    // WHEN
    renderApp('/matches')

    // THEN
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.3-S2
// Given: the session holds no token
// When:  <App> is rendered at /matches/m-1
// Then:  the login form is shown and fetch was not called (no GET /api/matches/m-1)
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_3_s2_given_no_token_when_render_match_m1_then_login_form_and_no_fetch',
  () => {
    // GIVEN
    global.fetch = vi.fn()

    // WHEN
    renderApp('/matches/m-1')

    // THEN
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.3-S3
// Given: the session holds a token for alice
// When:  <App> is rendered at /matches
// Then:  the create-match form (button "Create") is shown, not the login form
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_3_s3_given_token_for_alice_when_render_matches_then_create_form_shown',
  () => {
    // GIVEN
    setSession('header.payload.signature', 'alice')

    // WHEN
    renderApp('/matches')

    // THEN
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Login' })).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.3-S4
// Given: no token, <App> rendered at /matches/m-1 so the login form is shown;
//        POST /api/auth/login returns 200 with a token
// When:  the player submits valid credentials
// Then:  the current route is /matches/m-1 (not /matches)
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_3_s4_given_redirected_from_match_m1_when_login_succeeds_then_route_is_match_m1',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ token: 'header.payload.signature' }),
      })
      .mockReturnValue(new Promise(() => {}))
    renderApp('/matches/m-1')
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()

    // WHEN
    await userEvent.type(screen.getByLabelText(/username/i), 'alice')
    await userEvent.type(screen.getByLabelText(/password/i), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: 'Login' }))

    // THEN
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Login' })).not.toBeInTheDocument()
    )
    expect(screen.getByTestId('current-path')).toHaveTextContent('/matches/m-1')
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.4-S1
// Given: the session holds a token and the username alice
// When:  <App> is rendered at /matches, and separately at /matches/m-1
// Then:  the banner landmark contains "Signed in as alice" and a button
//        named "Logout" on both pages
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_4_s1_given_session_for_alice_when_render_matches_and_match_m1_then_banner_shows_alice_and_logout',
  () => {
    // GIVEN
    setSession('header.payload.signature', 'alice')
    global.fetch = vi.fn().mockReturnValue(new Promise(() => {}))

    for (const path of ['/matches', '/matches/m-1']) {
      // WHEN
      renderApp(path)

      // THEN
      const banner = screen.getByRole('banner')
      expect(banner).toHaveTextContent('Signed in as alice')
      expect(within(banner).getByRole('button', { name: 'Logout' })).toBeInTheDocument()
      cleanup()
    }
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.4-S2
// Given: alice is on /matches with a session
// When:  she clicks "Logout"
// Then:  getToken() and getUsername() return null; the login form is shown
//        and no banner with "Signed in as" is present
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_4_s2_given_alice_on_matches_when_click_logout_then_session_cleared_and_login_shown',
  async () => {
    // GIVEN
    setSession('header.payload.signature', 'alice')
    renderApp('/matches')

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Logout' }))

    // THEN
    expect(getToken()).toBeNull()
    expect(getUsername()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(screen.queryByText(/Signed in as/)).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.4-S3
// Given: the session holds no token
// When:  <App> is rendered at /login, and separately at /register
// Then:  no button named "Logout" is present
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_4_s3_given_no_token_when_render_login_and_register_then_no_logout_button',
  () => {
    // GIVEN
    clearSession()

    for (const path of ['/login', '/register']) {
      // WHEN
      renderApp(path)

      // THEN
      expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument()
      cleanup()
    }
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.5-S3
// Given: the session holds a token and <App> is rendered at /matches/m-1;
//        GET /api/matches/m-1 returns 401 with { error: { code: UNAUTHORIZED } }
// When:  the response is received
// Then:  getToken() returns null, the login form is shown and fetch was
//        called exactly once (no retry, QS-S4)
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_5_s3_given_token_on_match_m1_when_get_returns_401_then_session_cleared_login_shown_no_retry',
  async () => {
    // GIVEN
    setSession('header.payload.signature', 'alice')
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: { code: 'UNAUTHORIZED', message: 'Token expired.' } }),
    })

    // WHEN
    renderApp('/matches/m-1')

    // THEN
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(getToken()).toBeNull()
    expect(global.fetch).toHaveBeenCalledTimes(1)
  }
)
