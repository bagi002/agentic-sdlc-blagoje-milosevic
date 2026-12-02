import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from './App.jsx'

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
