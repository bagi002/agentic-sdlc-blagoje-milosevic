import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

// GAME-FE-018.2 and GAME-STORY-018-S3, verified as App-level integration
// tests: <App> in a MemoryRouter, fetch stubbed with responses of the
// _match_view shape.

const ALICE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const BOB_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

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

// The same match after bob joined: alice's first turn has started.
const JOINED_MATCH = {
  ...WAITING_MATCH,
  phase: 'PLAY',
  players: [
    {
      ...WAITING_MATCH.players[0],
      mana_slots: 1,
      mana: 1,
      hand_size: 4,
      deck_size: 16,
      hand: [{ mana_cost: 0 }, { mana_cost: 3 }, { mana_cost: 5 }, { mana_cost: 1 }],
    },
    { ...WAITING_MATCH.players[1], player_id: BOB_ID },
  ],
}

function stubClipboard(clipboard) {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
}

beforeEach(() => {
  setSession('header.payload.signature', 'alice')
})

afterEach(() => {
  clearSession()
  vi.useRealTimers()
  delete navigator.clipboard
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

// ---------------------------------------------------------------------------
// GAME-FE-018.2-S3
// Given: fake timers; alice is on the waiting match m-1; the first poll
//        returns the same state, the second poll returns bob as opponent and
//        alice active in PLAY phase
// When:  five intervals of 2 seconds elapse
// Then:  exactly two polls GET /api/matches/m-1 were sent and the view shows
//        "Your turn"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_018_2_s3_given_waiting_match_and_bob_joins_before_second_poll_when_five_intervals_then_two_polls_and_your_turn',
  async () => {
    // GIVEN
    vi.useFakeTimers({ shouldAdvanceTime: true })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, WAITING_MATCH))
      .mockResolvedValueOnce(jsonResponse(200, WAITING_MATCH))
      .mockResolvedValue(jsonResponse(200, JOINED_MATCH))
    renderApp('/matches/m-1')
    await screen.findByText('Waiting for an opponent')
    global.fetch.mockClear()

    // WHEN
    for (let interval = 0; interval < 5; interval += 1) {
      await act(() => vi.advanceTimersByTimeAsync(2000))
    }

    // THEN
    expect(global.fetch.mock.calls.map(([url, { method }]) => `${method} ${url}`)).toEqual([
      'GET /api/matches/m-1',
      'GET /api/matches/m-1',
    ])
    expect(screen.getByText('Your turn')).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-018.2-S4
// Given: alice is on the waiting match m-1 and navigator.clipboard.writeText
//        is a spy that resolves
// When:  alice clicks Copy match ID
// Then:  the spy was called with m-1 and "Match ID copied." is shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_018_2_s4_given_waiting_match_and_clipboard_when_click_copy_match_id_then_id_copied',
  async () => {
    // GIVEN
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubClipboard({ writeText })
    global.fetch = vi.fn().mockResolvedValue(jsonResponse(200, WAITING_MATCH))
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Copy match ID' }))

    // THEN
    expect(writeText).toHaveBeenCalledWith('m-1')
    expect(await screen.findByText('Match ID copied.')).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-018.2-S5
// Given: alice is on the waiting match m-1 and navigator.clipboard is undefined
// When:  alice clicks Copy match ID
// Then:  "Select the match ID and copy it." is shown and the text m-1 is still
//        shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_018_2_s5_given_waiting_match_and_no_clipboard_when_click_copy_match_id_then_select_hint_and_id_shown',
  async () => {
    // GIVEN
    stubClipboard(undefined)
    global.fetch = vi.fn().mockResolvedValue(jsonResponse(200, WAITING_MATCH))
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Copy match ID' }))

    // THEN
    expect(await screen.findByText('Select the match ID and copy it.')).toBeInTheDocument()
    expect(screen.getByText('m-1')).toBeInTheDocument()
  }
)
