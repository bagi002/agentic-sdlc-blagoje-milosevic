import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { vi } from 'vitest'
import MatchesPage from './MatchesPage.jsx'
import { setToken } from '../auth.js'

function renderMatchesPage() {
  return render(
    <MemoryRouter initialEntries={['/matches']}>
      <Routes>
        <Route path="/matches" element={<MatchesPage />} />
        <Route path="/matches/m-1" element={<div data-testid="match-view">Match View</div>} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  setToken('header.payload.signature')
})

// ---------------------------------------------------------------------------
// GAME-FE-001.1-S1
// Given: the logged-in player is on the create/join page
// When:  the player selects "Player vs Computer" and clicks Create
// Then:  POST /api/matches with body { "mode": "PvC" } and Bearer token header
// ---------------------------------------------------------------------------
test(
  'test_game_fe_001_1_s1_given_logged_in_on_matches_page_when_select_pvc_and_create_then_post_mode_with_bearer_token',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ match_id: 'm-1', mode: 'PvC', status: 'ACTIVE' }),
    })

    renderMatchesPage()

    // WHEN
    await userEvent.click(screen.getByLabelText('Player vs Computer'))
    await userEvent.click(screen.getByRole('button', { name: /create/i }))

    // THEN
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/matches',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            Authorization: 'Bearer header.payload.signature',
          }),
          body: JSON.stringify({ mode: 'PvC' }),
        })
      )
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-001.1-S2
// Given: the API returns 201 Created with { "match_id": "m-1", ... }
// When:  the response is received
// Then:  the browser navigates to /matches/m-1
// ---------------------------------------------------------------------------
test(
  'test_game_fe_001_1_s2_given_api_201_with_match_id_when_response_received_then_navigate_to_match_view',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ match_id: 'm-1', mode: 'PvC', status: 'ACTIVE' }),
    })

    renderMatchesPage()

    // WHEN
    await userEvent.click(screen.getByLabelText('Player vs Computer'))
    await userEvent.click(screen.getByRole('button', { name: /create/i }))

    // THEN
    await waitFor(() =>
      expect(screen.getByTestId('match-view')).toBeInTheDocument()
    )
  }
)
