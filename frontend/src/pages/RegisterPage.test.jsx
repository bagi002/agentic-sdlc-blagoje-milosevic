import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { vi } from 'vitest'
import RegisterPage from './RegisterPage.jsx'

function renderRegisterPage() {
  return render(
    <MemoryRouter initialEntries={['/register']}>
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<div data-testid="login-page">Login Page</div>} />
      </Routes>
    </MemoryRouter>
  )
}

// ---------------------------------------------------------------------------
// IDENTITY-FE-001.1-S1
// Given: on /register, API returns 201
// When:  user enters alice/Secret123 and clicks Submit
// Then:  POST /api/auth/register called with correct body, navigates to /login
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_001_1_s1_given_register_page_api_201_when_submit_then_navigate_to_login',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({}),
    })

    renderRegisterPage()

    // WHEN
    await userEvent.type(screen.getByLabelText(/username/i), 'alice')
    await userEvent.type(screen.getByLabelText(/password/i), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: /submit/i }))

    // THEN
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/register',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ username: 'alice', password: 'Secret123' }),
      })
    )
    await waitFor(() =>
      expect(screen.getByTestId('login-page')).toBeInTheDocument()
    )
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-001.1-S2
// Given: on /register, API returns 409
// When:  user submits the form
// Then:  "Username already taken." shown, user stays on /register, "409" not shown
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_001_1_s2_given_register_page_api_409_when_submit_then_show_error_no_navigate',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({
        error: { code: 'USERNAME_TAKEN', message: "Username 'alice' is already taken." },
      }),
    })

    renderRegisterPage()

    // WHEN
    await userEvent.type(screen.getByLabelText(/username/i), 'alice')
    await userEvent.type(screen.getByLabelText(/password/i), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: /submit/i }))

    // THEN
    await waitFor(() =>
      expect(screen.getByText('Username already taken.')).toBeInTheDocument()
    )
    expect(screen.queryByTestId('login-page')).not.toBeInTheDocument()
    expect(screen.queryByText('409')).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// IDENTITY-FE-001.1-S3
// Given: on /register
// When:  user leaves username blank and clicks Submit
// Then:  no fetch call, client-side validation message near username field
// ---------------------------------------------------------------------------
test(
  'test_identity_fe_001_1_s3_given_register_page_when_empty_username_then_no_api_call_show_validation',
  async () => {
    // GIVEN
    global.fetch = vi.fn()

    renderRegisterPage()

    // WHEN — leave username blank, fill password, click Submit
    await userEvent.type(screen.getByLabelText(/password/i), 'Secret123')
    await userEvent.click(screen.getByRole('button', { name: /submit/i }))

    // THEN
    expect(global.fetch).not.toHaveBeenCalled()
    expect(
      screen.getByText(/username.*required|required.*username|username is required/i)
    ).toBeInTheDocument()
  }
)
