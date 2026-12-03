import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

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

beforeEach(() => {
  clearSession()
  global.fetch = vi.fn()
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
