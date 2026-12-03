import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

beforeEach(() => {
  clearSession()
})

function renderApp(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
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
