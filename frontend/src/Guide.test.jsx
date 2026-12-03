import { render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

// GAME-STORY-016 (Rules Guide), verified as App-level integration tests:
// <App> in a MemoryRouter, fetch replaced by a spy that must not be called.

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
// GAME-FE-016.1-S1
// Given: the session holds no token and fetch is a spy
// When:  <App> is rendered at /guide
// Then:  the heading "How to play" is shown and the current route is still
//        /guide; fetch was not called; no button named "Logout" is present
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_1_s1_given_no_token_when_render_guide_then_heading_shown_without_redirect_and_fetch',
  () => {
    // GIVEN
    clearSession()

    // WHEN
    renderApp('/guide')

    // THEN
    expect(screen.getByRole('heading', { name: 'How to play' })).toBeInTheDocument()
    expect(screen.getByTestId('current-path')).toHaveTextContent('/guide')
    expect(global.fetch).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.1-S2
// Given: the session holds no token in the first case and a token for alice in
//        the second case
// When:  <App> is rendered at /guide
// Then:  without a token the link "Back to login" (href /login) is shown and
//        no link "Back to main menu"; with a token the link "Back to main
//        menu" (href /menu) is shown and no link "Back to login"
// ---------------------------------------------------------------------------
test.each([
  ['no token', null, 'Back to login', '/login', 'Back to main menu'],
  ['token for alice', TOKEN, 'Back to main menu', '/menu', 'Back to login'],
])(
  'test_game_fe_016_1_s2_given_session_or_none_when_render_guide_then_back_link_follows_session (%s)',
  (_case, token, shownLink, href, absentLink) => {
    // GIVEN
    setSession(token, token && 'alice')

    // WHEN
    renderApp('/guide')

    // THEN
    expect(screen.getByRole('link', { name: shownLink })).toHaveAttribute('href', href)
    expect(screen.queryByRole('link', { name: absentLink })).not.toBeInTheDocument()
  }
)
