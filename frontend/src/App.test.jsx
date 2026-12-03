import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import App from './App.jsx'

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
