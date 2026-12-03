import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

// GAME-FE-018.2 and GAME-STORY-018-S3, verified as App-level integration
// tests: <App> in a MemoryRouter, fetch stubbed with responses of the
// _match_view shape.

const ALICE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

function jsonResponse(status, body) {
  return { ok: status < 400, status, json: async () => body }
}

function renderApp(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  )
}

// alice's view of her PvP match m-1; nobody has joined it.
const WAITING_MATCH = {
  match_id: 'm-1',
  mode: 'PvP',
  status: 'ACTIVE',
  phase: 'AWAITING_START',
  active_player_id: ALICE_ID,
  winner_id: null,
  players: [
    {
      player_id: ALICE_ID,
      health: 30,
      mana_slots: 0,
      mana: 0,
      hand_size: 3,
      deck_size: 17,
      hand: [{ mana_cost: 0 }, { mana_cost: 3 }, { mana_cost: 5 }],
    },
    { player_id: null, health: 30, mana_slots: 0, mana: 0, hand_size: 3, deck_size: 17 },
  ],
  events: [],
}

beforeEach(() => {
  setSession('header.payload.signature', 'alice')
})

afterEach(() => {
  clearSession()
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// GAME-FE-018.2-S1
// Given: GET /api/matches/m-1 returns alice's PvP match with alice active and
//        an opponent with player_id null
// When:  alice opens /matches/m-1
// Then:  "Waiting for an opponent" and the text m-1 are shown, and
//        "Your turn" is not shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_018_2_s1_given_waiting_match_when_open_match_then_waiting_banner_and_match_id',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValue(jsonResponse(200, WAITING_MATCH))

    // WHEN
    renderApp('/matches/m-1')

    // THEN
    expect(await screen.findByText('Waiting for an opponent')).toBeInTheDocument()
    expect(screen.getByText('m-1')).toBeInTheDocument()
    expect(screen.queryByText('Your turn')).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-018.2-S2
// Given: the waiting match of GAME-FE-018.2-S1
// When:  alice opens /matches/m-1
// Then:  every card in "Your hand" and the button "End Turn" are disabled
// ---------------------------------------------------------------------------
test(
  'test_game_fe_018_2_s2_given_waiting_match_when_open_match_then_cards_and_end_turn_disabled',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValue(jsonResponse(200, WAITING_MATCH))

    // WHEN
    renderApp('/matches/m-1')

    // THEN
    const cards = within(await screen.findByRole('list', { name: 'Your hand' })).getAllByRole(
      'button'
    )
    expect(cards).toHaveLength(3)
    for (const card of cards) {
      expect(card).toBeDisabled()
    }
    expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled()
  }
)
