import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { vi } from 'vitest'
import MatchPage from './MatchPage.jsx'
import { setToken } from '../auth.js'

const ALICE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const BOB_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

// Match state as the API shows it to alice: her own hand, only bob's hand size.
function matchForAlice({ mana, handCosts, opponentHealth = 30 }) {
  return {
    match_id: 'm-1',
    status: 'ACTIVE',
    phase: 'PLAY',
    active_player_id: ALICE_ID,
    players: [
      {
        player_id: ALICE_ID,
        health: 30,
        mana,
        hand: handCosts.map((cost) => ({ mana_cost: cost })),
        hand_size: handCosts.length,
      },
      { player_id: BOB_ID, health: opponentHealth, mana: 0, hand_size: 3 },
    ],
    events: [],
  }
}

function jsonResponse(status, body) {
  return { ok: status < 400, status, json: async () => body }
}

function renderMatchPage() {
  return render(
    <MemoryRouter initialEntries={['/matches/m-1']}>
      <Routes>
        <Route path="/matches/:id" element={<MatchPage />} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  setToken('header.payload.signature')
})

// ---------------------------------------------------------------------------
// GAME-FE-004.1-S1
// Given: the player is on the match view, it is their turn, PLAY phase;
//        the hand contains three cards with mana costs [1, 3, 2]
// When:  the player clicks the card with mana cost 3 (index 1)
// Then:  POST /api/matches/m-1/cards with { "card_index": 1 } and Bearer token
// ---------------------------------------------------------------------------
test(
  'test_game_fe_004_1_s1_given_hand_costs_1_3_2_when_click_card_costing_3_then_post_card_index_1_with_bearer_token',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 3, handCosts: [1, 3, 2] })))
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 0, handCosts: [1, 2] })))

    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: '3 mana' }))

    // THEN
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/matches/m-1/cards',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            Authorization: 'Bearer header.payload.signature',
          }),
          body: JSON.stringify({ card_index: 1 }),
        })
      )
    )
  }
)
