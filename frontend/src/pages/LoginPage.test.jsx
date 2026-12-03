import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { vi } from 'vitest'
import LoginPage from './LoginPage.jsx'
import { onUnauthorized } from '../api.js'
import { clearSession, getToken, getUsername } from '../auth.js'

function renderLoginPage() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/matches" element={<div data-testid="matches-page">Matches Page</div>} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  clearSession()
  localStorage.clear()
})

// ---------------------------------------------------------------------------
// IDENTITY-FE-002.1-S1
// Given: on /login, API returns 200 with { token }
// When:  user enters alice/Secret123 and clicks Login
// Then:  POST /api/auth/login called with correct body, token kept in memory
//        (not localStorage, not a cookie), navigates to /matches
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_002_1_s1_given_login_page_api_200_when_login_then_token_in_memory_and_navigate_to_matches',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ token: 'header.payload.signature' }),
    })

    renderLoginPage()

    // WHEN
    await userEvent.type(screen.getByLabelText(/username/i), 'alice')
    await userEvent.type(screen.getByLabelText(/password/i), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: /login/i }))

    // THEN
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ username: 'alice', password: 'Secret123' }),  // pragma: allowlist secret
      })
    )
    await waitFor(() =>
      expect(screen.getByTestId('matches-page')).toBeInTheDocument()
    )
    expect(getToken()).toBe('header.payload.signature')
    expect(localStorage.length).toBe(0)
    expect(document.cookie).not.toContain('header.payload.signature')
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-002.1-S2
// Given: on /login, API returns 401
// When:  user submits the form
// Then:  "Invalid username or password." shown, user stays on /login,
//        message does not say which field was wrong, "401" not shown
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_002_1_s2_given_login_page_api_401_when_submit_then_show_generic_error_no_navigate',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' },
      }),
    })

    renderLoginPage()

    // WHEN
    await userEvent.type(screen.getByLabelText(/username/i), 'alice')
    await userEvent.type(screen.getByLabelText(/password/i), 'WrongPass1')
    await userEvent.click(screen.getByRole('button', { name: /login/i }))

    // THEN
    await waitFor(() =>
      expect(screen.getByText('Invalid username or password.')).toBeInTheDocument()
    )
    expect(screen.queryByTestId('matches-page')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /login/i })).toBeInTheDocument()
    expect(screen.queryByText(/wrong password|unknown username|user not found/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/401/)).not.toBeInTheDocument()
    expect(getToken()).toBeNull()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-002.1-S3
// Given: on /login
// When:  user leaves password blank and clicks Login
// Then:  no fetch call, client-side validation message near password field
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_002_1_s3_given_login_page_when_empty_password_then_no_api_call_show_validation',
  async () => {
    // GIVEN
    global.fetch = vi.fn()

    renderLoginPage()

    // WHEN — fill username, leave password blank, click Login
    await userEvent.type(screen.getByLabelText(/username/i), 'alice')
    await userEvent.click(screen.getByRole('button', { name: /login/i }))

    // THEN
    expect(global.fetch).not.toHaveBeenCalled()
    const message = screen.getByText(/password is required/i)
    expect(message).toBeInTheDocument()
    expect(message.parentElement).toContainElement(screen.getByLabelText(/password/i))
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.2-S3
// Given: on /login, API returns 200 with { token: '<jwt>' }
// When:  the visitor enters username alice and a password and clicks Login
// Then:  getToken() returns '<jwt>' and getUsername() returns 'alice'
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_2_s3_given_login_page_api_200_when_login_as_alice_then_session_keeps_token_and_username',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ token: 'header.payload.signature' }),
    })
    renderLoginPage()

    // WHEN
    await userEvent.type(screen.getByLabelText(/username/i), 'alice')
    await userEvent.type(screen.getByLabelText(/password/i), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: /login/i }))

    // THEN
    await waitFor(() => expect(getToken()).toBe('header.payload.signature'))
    expect(getUsername()).toBe('alice')
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-004.5-S5
// Given: the visitor is on /login; POST /api/auth/login returns 401 with
//        INVALID_CREDENTIALS
// When:  the visitor submits the form
// Then:  "Invalid username or password." is shown (IDENTITY-FE-002.1-S2);
//        no redirect happens and no session-clearing navigation is triggered
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_004_5_s5_given_login_page_api_401_when_submit_then_message_shown_and_no_session_ending_navigation',
  async () => {
    // GIVEN
    const sessionEndedNavigation = vi.fn()
    onUnauthorized(sessionEndedNavigation)
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' },
      }),
    })
    renderLoginPage()

    // WHEN
    await userEvent.type(screen.getByLabelText(/username/i), 'alice')
    await userEvent.type(screen.getByLabelText(/password/i), 'WrongPass1')
    await userEvent.click(screen.getByRole('button', { name: /login/i }))

    // THEN
    expect(await screen.findByText('Invalid username or password.')).toBeInTheDocument()
    expect(screen.queryByTestId('matches-page')).not.toBeInTheDocument()
    expect(sessionEndedNavigation).not.toHaveBeenCalled()
  }
)
