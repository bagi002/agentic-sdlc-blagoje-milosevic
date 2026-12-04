import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

// GAME-STORY-013 acceptance scenarios S1-S4, verified as App-level
// integration tests: <App> in a MemoryRouter, fetch stubbed with responses of
// the _match_view shape.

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

// alice's view of the PvC match m-1 in PLAY phase.
function pvcMatchForAlice({
  handCosts = [1, 3, 0],
  health = 30,
  mana = 2,
  manaSlots = 2,
  computerHealth = 27,
  computerHandSize = 4,
  events = [],
} = {}) {
  return {
    match_id: 'm-1',
    mode: 'PvC',
    status: 'ACTIVE',
    phase: 'PLAY',
    active_player_id: ALICE_ID,
    winner_id: null,
    players: [
      {
        player_id: ALICE_ID,
        health,
        mana_slots: manaSlots,
        mana,
        hand_size: handCosts.length,
        deck_size: 10,
        hand: handCosts.map((cost) => ({ mana_cost: cost })),
      },
      {
        player_id: 'computer',
        health: computerHealth,
        mana_slots: 2,
        mana: 0,
        hand_size: computerHandSize,
        deck_size: 10,
      },
    ],
    events,
  }
}

function tileNames() {
  const hand = screen.getByRole('list', { name: 'Your hand' })
  return within(hand)
    .getAllByRole('button')
    .map((tile) => tile.getAttribute('aria-label'))
}

beforeEach(() => {
  setSession('header.payload.signature', 'alice')
})

afterEach(() => {
  clearSession()
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// GAME-STORY-013-S1
// Given: alice is signed in; GET /api/matches/m-1 returns a PvC match in PLAY
//        phase where alice has hand [1, 3, 0], health 30, mana 2, mana slots
//        2, and the computer has health 27 and hand_size 4
// When:  alice opens /matches/m-1
// Then:  the board regions appear in order; "Your area" holds the three card
//        tiles; "Opponent area" holds 4 face-down cards without mana values;
//        the health and mana meters show their values, also as text
// ---------------------------------------------------------------------------
test(
  'test_game_story_013_s1_given_alice_signed_in_and_pvc_match_when_open_match_then_board_with_hidden_opponent_cards',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice()))

    // WHEN
    renderApp('/matches/m-1')

    // THEN
    await screen.findByRole('list', { name: 'Your hand' })
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(
      ['Opponent area', 'Play area', 'Your area']
    )
    const yourArea = screen.getByRole('region', { name: 'Your area' })
    const hand = within(yourArea).getByRole('list', { name: 'Your hand' })
    for (const name of ['Play card, 1 mana', 'Play card, 3 mana', 'Play card, 0 mana']) {
      expect(within(hand).getByRole('button', { name })).toBeInTheDocument()
    }
    expect(tileNames()).toHaveLength(3)
    const opponentArea = screen.getByRole('region', { name: 'Opponent area' })
    const opponentHand = within(opponentArea).getByRole('list', { name: "Opponent's hand" })
    expect(within(opponentHand).getAllByRole('listitem')).toHaveLength(4)
    expect(within(opponentHand).getAllByRole('img', { name: 'Face-down card' })).toHaveLength(4)
    expect(opponentHand.textContent).not.toMatch(/mana|\d/)
    const meters = [
      ['Your health', '30', '30', 'Health: 30'],
      ['Your mana', '2', '2', 'Mana: 2'],
      ['Opponent health', '27', '30', 'Opponent health: 27'],
    ]
    for (const [name, now, max, text] of meters) {
      const meter = screen.getByRole('meter', { name })
      expect(meter).toHaveAttribute('aria-valuenow', now)
      expect(meter).toHaveAttribute('aria-valuemax', max)
      expect(screen.getByText(text)).toBeInTheDocument()
    }
  }
)

// POST /api/matches/m-1/cards response for card_index=1 (the 3-mana card).
function afterPlayingThree() {
  return pvcMatchForAlice({
    handCosts: [1, 0],
    mana: 0,
    manaSlots: 3,
    computerHealth: 24,
    events: [
      { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3 },
      { type: 'PlayerDamaged', player_id: 'computer', damage: 3, health: 24 },
    ],
  })
}

// Then-part shared by GAME-STORY-013-S2 and GAME-STORY-013-S4.
function expectStateAfterPlayingThree() {
  expect(tileNames()).toEqual(['Play card, 1 mana', 'Play card, 0 mana'])
  const playArea = screen.getByRole('region', { name: 'Play area' })
  expect(within(playArea).getByRole('img', { name: 'Played card, 3 mana' })).toHaveClass(
    'card--played'
  )
  const opponentHealth = screen.getByRole('meter', { name: 'Opponent health' })
  expect(opponentHealth).toHaveAttribute('aria-valuenow', '24')
  expect(opponentHealth.closest('.stat').querySelector('.damage-indicator')).toHaveTextContent(
    '−3'
  )
  expect(screen.getByText('Opponent health: 24')).toBeInTheDocument()
  expect(screen.getByText('Mana: 0')).toBeInTheDocument()
}

// ---------------------------------------------------------------------------
// GAME-STORY-013-S2
// Given: alice's hand on screen is [1, 3, 0], she has mana 3, the computer
//        has health 27; POST /api/matches/m-1/cards with card_index=1 returns
//        hand [1, 0], mana 0, computer health 24 and events CardPlayed
//        (alice, 3) and PlayerDamaged (computer, 3, health 24)
// When:  alice clicks "Play card, 3 mana"
// Then:  "Your hand" shows exactly the returned hand (TD-07); "Play area"
//        holds "Played card, 3 mana" with card--played; "Opponent health" has
//        value 24 and a −3 damage indicator in the same render
// ---------------------------------------------------------------------------
test(
  'test_game_story_013_s2_given_hand_1_3_0_and_mana_3_when_click_play_card_3_mana_then_returned_hand_played_card_and_damage_shown',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice({ mana: 3, manaSlots: 3 })))
      .mockResolvedValueOnce(jsonResponse(200, afterPlayingThree()))
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))

    // THEN
    await screen.findByText('Opponent health: 24')
    expectStateAfterPlayingThree()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-013-S3
// Given: it is alice's turn in a PvC match with 2 cards in hand;
//        POST /api/matches/m-1/end-turn returns alice holding 3 cards and
//        events TurnEnded (alice), CardPlayed (computer, 5), PlayerDamaged
//        (alice, 5), CardPlayed (computer, 2), PlayerDamaged (alice, 2),
//        TurnEnded (computer)
// When:  alice clicks End Turn
// Then:  "Play area" shows the two computer cards in order with
//        card--revealed; "Your hand" has 3 tiles, the newest with
//        card--drawn; "Your health" shows the health returned by the API
// ---------------------------------------------------------------------------
test(
  'test_game_story_013_s3_given_alice_turn_with_2_cards_when_click_end_turn_then_computer_cards_revealed_and_drawn_card_marked',
  async () => {
    // GIVEN
    const afterComputerTurn = pvcMatchForAlice({
      handCosts: [1, 3, 4],
      health: 23,
      mana: 3,
      manaSlots: 3,
      events: [
        { type: 'TurnEnded', player_id: ALICE_ID },
        { type: 'CardPlayed', player_id: 'computer', mana_cost: 5 },
        { type: 'PlayerDamaged', player_id: ALICE_ID, damage: 5, health: 25 },
        { type: 'CardPlayed', player_id: 'computer', mana_cost: 2 },
        { type: 'PlayerDamaged', player_id: ALICE_ID, damage: 2, health: 23 },
        { type: 'TurnEnded', player_id: 'computer' },
      ],
    })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice({ handCosts: [1, 3] })))
      .mockResolvedValueOnce(jsonResponse(200, afterComputerTurn))
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // THEN
    await screen.findByText('Health: 23')
    const playArea = screen.getByRole('region', { name: 'Play area' })
    const revealed = within(playArea).getAllByRole('img', {
      name: /^Computer played card/,
      hidden: true,
    })
    expect(revealed.map((card) => card.getAttribute('aria-label'))).toEqual([
      'Computer played card, 5 mana',
      'Computer played card, 2 mana',
    ])
    for (const card of revealed) {
      expect(card).toHaveClass('card--revealed')
    }
    const tiles = within(screen.getByRole('list', { name: 'Your hand' })).getAllByRole('button')
    expect(tiles).toHaveLength(3)
    expect(tiles[2]).toHaveClass('card--drawn')
    expect(screen.getByRole('meter', { name: 'Your health' })).toHaveAttribute(
      'aria-valuenow',
      '23'
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-013-S4
// Given: window.matchMedia('(prefers-reduced-motion: reduce)') matches; the
//        play-card response of GAME-STORY-013-S2
// When:  alice clicks "Play card, 3 mana"
// Then:  the same tiles, meters, texts and play-area card as in S2 are shown
//        (QS-U8); the global stylesheet switches animations and transitions
//        off in a @media (prefers-reduced-motion: reduce) block
// ---------------------------------------------------------------------------
test(
  'test_game_story_013_s4_given_reduced_motion_when_click_play_card_3_mana_then_same_state_and_stylesheet_disables_motion',
  async () => {
    // GIVEN
    window.matchMedia = vi.fn((query) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice({ mana: 3, manaSlots: 3 })))
      .mockResolvedValueOnce(jsonResponse(200, afterPlayingThree()))
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))

    // THEN
    await screen.findByText('Opponent health: 24')
    expectStateAfterPlayingThree()
    // Vitest runs from the frontend root (WORKDIR of the spa build stage).
    const css = readFileSync('src/styles.css', 'utf8')
    const reducedMotion = css.slice(css.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)/))
    expect(reducedMotion).toMatch(/^@media \(prefers-reduced-motion: reduce\) \{/)
    expect(reducedMotion).toMatch(/animation:\s*none/)
    expect(reducedMotion).toMatch(/transition:\s*none/)
  }
)
