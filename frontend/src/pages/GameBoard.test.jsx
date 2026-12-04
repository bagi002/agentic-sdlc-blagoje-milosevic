import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { vi } from 'vitest'
import MatchPage from './MatchPage.jsx'
import { setToken } from '../auth.js'

// GAME-STORY-013 FE scenarios: the match view rendered as a game board
// (GameBoard, PlayerHand, Card, OpponentHand, HealthBar / ManaBar).

const ALICE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const BOB_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

// alice's view of match m-1 as GET /api/matches/m-1 returns it (_match_view).
function boardMatch({
  handCosts = [1, 3, 0],
  health = 30,
  mana = 2,
  manaSlots = 2,
  opponentHealth = 30,
  opponentHandSize = 3,
  activePlayerId = ALICE_ID,
  events = [],
} = {}) {
  return {
    match_id: 'm-1',
    mode: 'PvP',
    status: 'ACTIVE',
    phase: 'PLAY',
    active_player_id: activePlayerId,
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
        player_id: BOB_ID,
        health: opponentHealth,
        mana_slots: 2,
        mana: 0,
        hand_size: opponentHandSize,
        deck_size: 10,
      },
    ],
    events,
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

afterEach(() => {
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// GAME-FE-013.2-S1
// Given: the viewer's hand has mana costs [3, 0] and it is the viewer's turn
// When:  the match view renders
// Then:  the list "Your hand" has two buttons named "Play card, 3 mana" and
//        "Play card, 0 mana"; the first tile shows "3 damage", the second
//        "0 damage"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_2_s1_given_hand_3_0_on_viewers_turn_when_view_renders_then_tiles_show_mana_cost_and_damage',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [3, 0] })))

    // WHEN
    renderMatchPage()

    // THEN
    const hand = await screen.findByRole('list', { name: 'Your hand' })
    const tiles = within(hand).getAllByRole('button')
    expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual([
      'Play card, 3 mana',
      'Play card, 0 mana',
    ])
    expect(within(hand).getByRole('button', { name: 'Play card, 3 mana' })).toBe(tiles[0])
    expect(within(tiles[0]).getByText('3 damage')).toBeInTheDocument()
    expect(within(tiles[1]).getByText('0 damage')).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.2-S2
// Given: the viewer's hand has mana costs [1, 2] and active_player_id is the
//        opponent
// When:  the match view renders
// Then:  both tiles have the disabled attribute and clicking them sends no
//        request
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_2_s2_given_hand_1_2_on_opponents_turn_when_view_renders_then_tiles_disabled_and_click_sends_nothing',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, boardMatch({ handCosts: [1, 2], activePlayerId: BOB_ID }))
      )

    // WHEN
    renderMatchPage()

    // THEN
    const hand = await screen.findByRole('list', { name: 'Your hand' })
    const tiles = within(hand).getAllByRole('button')
    expect(tiles).toHaveLength(2)
    for (const tile of tiles) {
      expect(tile).toBeDisabled()
      await userEvent.click(tile)
    }
    expect(global.fetch).toHaveBeenCalledTimes(1)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.2-S3
// Given: the hand on screen is [1, 3, 0]; the play-card response for
//        card_index=1 returns the viewer's hand [0] (different from the
//        on-screen hand minus the played card)
// When:  the response is received
// Then:  "Your hand" contains exactly one tile, "Play card, 0 mana" (TD-07)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_2_s3_given_hand_1_3_0_and_response_hand_0_when_response_received_then_hand_from_api_shown',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [1, 3, 0], mana: 3 })))
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [0], mana: 0 })))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))
    await screen.findByText('Mana: 0')

    // THEN
    const hand = screen.getByRole('list', { name: 'Your hand' })
    expect(
      within(hand)
        .getAllByRole('button')
        .map((tile) => tile.getAttribute('aria-label'))
    ).toEqual(['Play card, 0 mana'])
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.2-S4
// Given: it is the viewer's turn with hand [1, 3, 2]
// When:  the viewer clicks "Play card, 3 mana"
// Then:  POST /api/matches/m-1/cards with { "card_index": 1, "target": "opponent" }
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_2_s4_given_viewers_turn_with_hand_1_3_2_when_click_play_card_3_mana_then_post_card_index_1',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [1, 3, 2], mana: 3 })))
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [1, 2], mana: 0 })))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))

    // THEN
    expect(global.fetch).toHaveBeenLastCalledWith(
      '/api/matches/m-1/cards',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ card_index: 1, target: 'opponent' }) })
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.3-S1
// Given: the opponent has hand_size=4
// When:  the match view renders
// Then:  the list "Opponent's hand" contains exactly 4 items named
//        "Face-down card"; "Opponent hand size: 4" is shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_3_s1_given_opponent_hand_size_4_when_view_renders_then_four_face_down_cards',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ opponentHandSize: 4 })))

    // WHEN
    renderMatchPage()

    // THEN
    const opponentHand = await screen.findByRole('list', { name: "Opponent's hand" })
    const items = within(opponentHand).getAllByRole('listitem')
    expect(items).toHaveLength(4)
    expect(within(opponentHand).getAllByRole('img', { name: 'Face-down card' })).toHaveLength(4)
    expect(screen.getByText('Opponent hand size: 4')).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.3-S2
// Given: the opponent has hand_size=3
// When:  the match view renders
// Then:  the region "Opponent area" contains no text matching mana or damage
//        and no button
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_3_s2_given_opponent_hand_size_3_when_view_renders_then_opponent_area_has_no_card_values',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ opponentHandSize: 3 })))

    // WHEN
    renderMatchPage()

    // THEN
    const opponentArea = await screen.findByRole('region', { name: 'Opponent area' })
    expect(within(opponentArea).getAllByRole('img', { name: 'Face-down card' })).toHaveLength(3)
    expect(opponentArea.textContent).not.toMatch(/mana|damage/i)
    expect(within(opponentArea).queryByRole('button')).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.3-S3
// Given: the view polls and shows 3 card backs; the next poll returns the
//        opponent with hand_size=5
// When:  the poll interval elapses
// Then:  the list "Opponent's hand" contains 5 items
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_3_s3_given_polling_with_3_card_backs_when_poll_returns_hand_size_5_then_5_card_backs',
  async () => {
    // GIVEN
    vi.useFakeTimers({ shouldAdvanceTime: true })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, boardMatch({ activePlayerId: BOB_ID, opponentHandSize: 3 }))
      )
      .mockResolvedValue(
        jsonResponse(200, boardMatch({ activePlayerId: BOB_ID, opponentHandSize: 5 }))
      )
    renderMatchPage()
    const opponentHand = await screen.findByRole('list', { name: "Opponent's hand" })
    expect(within(opponentHand).getAllByRole('listitem')).toHaveLength(3)

    // WHEN
    await vi.advanceTimersByTimeAsync(2000)

    // THEN
    expect(await screen.findByText('Opponent hand size: 5')).toBeInTheDocument()
    expect(
      within(screen.getByRole('list', { name: "Opponent's hand" })).getAllByRole('listitem')
    ).toHaveLength(5)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.4-S1
// Given: the viewer has health=30, mana=2, mana_slots=2; the opponent has
//        health=27
// When:  the match view renders
// Then:  the meters expose values and maxima, the opponent health fill has
//        width 90%, and the text values stay visible
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_4_s1_given_health_30_mana_2_slots_2_opponent_27_when_view_renders_then_meters_expose_values_and_maxima',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, boardMatch({ health: 30, mana: 2, manaSlots: 2, opponentHealth: 27 }))
      )

    // WHEN
    renderMatchPage()

    // THEN
    const yourHealth = await screen.findByRole('meter', { name: 'Your health' })
    expect(yourHealth).toHaveAttribute('aria-valuenow', '30')
    expect(yourHealth).toHaveAttribute('aria-valuemin', '0')
    expect(yourHealth).toHaveAttribute('aria-valuemax', '30')
    const yourMana = screen.getByRole('meter', { name: 'Your mana' })
    expect(yourMana).toHaveAttribute('aria-valuenow', '2')
    expect(yourMana).toHaveAttribute('aria-valuemax', '2')
    const manaSlots = screen.getByRole('meter', { name: 'Your mana slots' })
    expect(manaSlots).toHaveAttribute('aria-valuenow', '2')
    expect(manaSlots).toHaveAttribute('aria-valuemax', '10')
    const opponentHealth = screen.getByRole('meter', { name: 'Opponent health' })
    expect(opponentHealth).toHaveAttribute('aria-valuenow', '27')
    expect(opponentHealth.querySelector('.bar__fill')).toHaveStyle({ width: '90%' })
    for (const text of ['Health: 30', 'Mana: 2', 'Mana slots: 2', 'Opponent health: 27']) {
      expect(screen.getByText(text)).toBeInTheDocument()
    }
  }
)

// Damage indicator rendered next to a health meter, or null.
function damageIndicatorNextTo(meter) {
  return meter.closest('.stat').querySelector('.damage-indicator')
}

// ---------------------------------------------------------------------------
// GAME-FE-013.4-S2
// Given: the play-card response contains PlayerDamaged (opponent, damage 3,
//        health 24)
// When:  the response is received
// Then:  the meter "Opponent health" has aria-valuenow 24; a −3 label with
//        the class damage-indicator is next to it, none next to "Your health"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_4_s2_given_play_card_response_damages_opponent_by_3_when_received_then_minus_3_indicator_on_opponent_health',
  async () => {
    // GIVEN
    const afterPlay = boardMatch({
      handCosts: [1, 0],
      mana: 0,
      opponentHealth: 24,
      events: [
        { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3 },
        { type: 'PlayerDamaged', player_id: BOB_ID, damage: 3, health: 24 },
      ],
    })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, boardMatch({ handCosts: [1, 3, 0], mana: 3, opponentHealth: 27 }))
      )
      .mockResolvedValueOnce(jsonResponse(200, afterPlay))
    renderMatchPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))

    // WHEN
    await screen.findByText('Opponent health: 24')

    // THEN
    const opponentHealth = screen.getByRole('meter', { name: 'Opponent health' })
    expect(opponentHealth).toHaveAttribute('aria-valuenow', '24')
    expect(damageIndicatorNextTo(opponentHealth)).toHaveTextContent('−3')
    expect(damageIndicatorNextTo(screen.getByRole('meter', { name: 'Your health' }))).toBeNull()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.4-S3
// Given: an end-turn response contains BleedingOut (viewer, health 9)
// When:  the response is received
// Then:  the meter "Your health" has aria-valuenow 9 and a −1 label with the
//        class damage-indicator is shown next to it
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_4_s3_given_end_turn_response_with_bleeding_out_of_viewer_when_received_then_minus_1_indicator_on_your_health',
  async () => {
    // GIVEN
    const afterEndTurn = boardMatch({
      health: 9,
      events: [
        { type: 'TurnEnded', player_id: ALICE_ID },
        { type: 'TurnEnded', player_id: BOB_ID },
        { type: 'BleedingOut', player_id: ALICE_ID, health: 9 },
      ],
    })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ health: 10 })))
      .mockResolvedValueOnce(jsonResponse(200, afterEndTurn))
    renderMatchPage()
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // WHEN
    await screen.findByText('Health: 9')

    // THEN
    const yourHealth = screen.getByRole('meter', { name: 'Your health' })
    expect(yourHealth).toHaveAttribute('aria-valuenow', '9')
    expect(damageIndicatorNextTo(yourHealth)).toHaveTextContent('−1')
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.5-S1
// Given: a match in PLAY phase
// When:  the match view renders
// Then:  the regions "Opponent area", "Play area" and "Your area" exist in
//        this DOM order; "Your hand", "Your health", "Your mana" and End Turn
//        are inside "Your area"; "Opponent's hand" and "Opponent health" are
//        inside "Opponent area"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_5_s1_given_match_in_play_phase_when_view_renders_then_board_regions_in_order_with_their_content',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(200, boardMatch()))

    // WHEN
    renderMatchPage()

    // THEN
    await screen.findByRole('list', { name: 'Your hand' })
    expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(
      ['Opponent area', 'Play area', 'Your area']
    )
    const yourArea = screen.getByRole('region', { name: 'Your area' })
    expect(within(yourArea).getByRole('list', { name: 'Your hand' })).toBeInTheDocument()
    expect(within(yourArea).getByRole('meter', { name: 'Your health' })).toBeInTheDocument()
    expect(within(yourArea).getByRole('meter', { name: 'Your mana' })).toBeInTheDocument()
    expect(within(yourArea).getByRole('button', { name: 'End Turn' })).toBeInTheDocument()
    const opponentArea = screen.getByRole('region', { name: 'Opponent area' })
    expect(within(opponentArea).getByRole('list', { name: "Opponent's hand" })).toBeInTheDocument()
    expect(within(opponentArea).getByRole('meter', { name: 'Opponent health' })).toBeInTheDocument()
  }
)

// Play-card response: alice played the 3-mana card of [1, 3, 0].
function afterPlayingThree() {
  return boardMatch({
    handCosts: [1, 0],
    mana: 0,
    opponentHealth: 24,
    events: [
      { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3 },
      { type: 'PlayerDamaged', player_id: BOB_ID, damage: 3, health: 24 },
    ],
  })
}

// ---------------------------------------------------------------------------
// GAME-FE-013.5-S2
// Given: the play-card response contains CardPlayed (viewer, 3)
// When:  the response is received
// Then:  "Play area" contains an element named "Played card, 3 mana" with the
//        class card--played
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_5_s2_given_play_card_response_with_card_played_by_viewer_when_received_then_played_card_in_play_area',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [1, 3, 0], mana: 3 })))
      .mockResolvedValueOnce(jsonResponse(200, afterPlayingThree()))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))
    await screen.findByText('Mana: 0')

    // THEN
    const playArea = screen.getByRole('region', { name: 'Play area' })
    expect(within(playArea).getByRole('img', { name: 'Played card, 3 mana' })).toHaveClass(
      'card--played'
    )
  }
)

function handTiles() {
  return within(screen.getByRole('list', { name: 'Your hand' })).getAllByRole('button')
}

// ---------------------------------------------------------------------------
// GAME-FE-013.5-S3
// Given: the viewer holds 2 cards; the next end-turn response gives the
//        viewer 3 cards
// When:  the response is received
// Then:  only the last tile of "Your hand" has the class card--drawn; when the
//        following response keeps 3 cards, no tile has the class card--drawn
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_5_s3_given_viewer_holds_2_cards_when_response_gives_3_then_only_newest_tile_marked_drawn',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [1, 2], mana: 1 })))
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [1, 2, 4], mana: 2 })))
      .mockResolvedValueOnce(jsonResponse(200, boardMatch({ handCosts: [1, 2, 4], mana: 3 })))
    renderMatchPage()
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // WHEN
    await screen.findByText('Mana: 2')

    // THEN
    expect(handTiles().map((tile) => tile.classList.contains('card--drawn'))).toEqual([
      false,
      false,
      true,
    ])
    await userEvent.click(screen.getByRole('button', { name: 'End Turn' }))
    await screen.findByText('Mana: 3')
    expect(handTiles()).toHaveLength(3)
    for (const tile of handTiles()) {
      expect(tile).not.toHaveClass('card--drawn')
    }
  }
)

// alice's view of the PvC match m-1: the second participant is the computer.
function pvcBoardMatch(options) {
  const match = boardMatch(options)
  match.mode = 'PvC'
  match.players[1].player_id = 'computer'
  return match
}

// ---------------------------------------------------------------------------
// GAME-FE-013.5-S4
// Given: a PvC end-turn response contains CardPlayed (computer, 5) and
//        CardPlayed (computer, 2)
// When:  the response is received
// Then:  "Play area" contains "Computer played card, 5 mana" and "Computer
//        played card, 2 mana" in this order, each with the class
//        card--revealed; after the viewer's next card play they are gone
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_5_s4_given_pvc_end_turn_response_with_two_computer_cards_when_received_then_revealed_in_order_until_next_play',
  async () => {
    // GIVEN
    const afterComputerTurn = pvcBoardMatch({
      handCosts: [1, 3],
      mana: 3,
      health: 23,
      events: [
        { type: 'TurnEnded', player_id: ALICE_ID },
        { type: 'CardPlayed', player_id: 'computer', mana_cost: 5 },
        { type: 'PlayerDamaged', player_id: ALICE_ID, damage: 5, health: 25 },
        { type: 'CardPlayed', player_id: 'computer', mana_cost: 2 },
        { type: 'PlayerDamaged', player_id: ALICE_ID, damage: 2, health: 23 },
        { type: 'TurnEnded', player_id: 'computer' },
      ],
    })
    const afterPlay = pvcBoardMatch({
      handCosts: [3],
      mana: 2,
      health: 23,
      events: [
        { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 1 },
        { type: 'PlayerDamaged', player_id: 'computer', damage: 1, health: 29 },
      ],
    })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcBoardMatch({ handCosts: [1], mana: 1 })))
      .mockResolvedValueOnce(jsonResponse(200, afterComputerTurn))
      .mockResolvedValueOnce(jsonResponse(200, afterPlay))
    renderMatchPage()
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // WHEN
    await screen.findByText('Health: 23')

    // THEN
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
    await userEvent.click(screen.getByRole('button', { name: 'Play card, 1 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 1' }))
    await screen.findByText('Mana: 2')
    expect(within(playArea).queryAllByRole('img', { name: /^Computer played card/ })).toHaveLength(0)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-013.5-S5
// Given: a response contains CardDiscarded (viewer)
// When:  the response is received
// Then:  "Play area" contains an element named "Discarded card" with the
//        class card--discarded and no mana value
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_5_s5_given_response_with_card_discarded_by_viewer_when_received_then_face_down_discarded_card_in_play_area',
  async () => {
    // GIVEN
    const afterEndTurn = pvcBoardMatch({
      handCosts: [1, 2, 3, 4, 5],
      mana: 4,
      events: [
        { type: 'TurnEnded', player_id: ALICE_ID },
        { type: 'TurnEnded', player_id: 'computer' },
        { type: 'CardDiscarded', player_id: ALICE_ID },
      ],
    })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcBoardMatch({ handCosts: [1, 2, 3, 4, 5] })))
      .mockResolvedValueOnce(jsonResponse(200, afterEndTurn))
    renderMatchPage()
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // WHEN
    await screen.findByText('Mana: 4')

    // THEN
    const playArea = screen.getByRole('region', { name: 'Play area' })
    const discarded = within(playArea).getByRole('img', { name: 'Discarded card' })
    expect(discarded).toHaveClass('card--discarded')
    expect(discarded.textContent).not.toMatch(/mana|damage|\d/)
  }
)

// Stubs window.matchMedia so that only the reduced-motion query matches when
// reduceMotion is true (jsdom has no matchMedia).
function stubReducedMotion(reduceMotion) {
  window.matchMedia = vi.fn((query) => ({
    matches: reduceMotion && query === '(prefers-reduced-motion: reduce)',
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
}

// ---------------------------------------------------------------------------
// GAME-FE-013.5-S6
// Given: prefers-reduced-motion matches in one run and does not in another;
//        the play-card response of GAME-FE-013.5-S2 with opponent health=24
// When:  the response is received, without advancing any timer
// Then:  in both runs "Opponent health: 24", the updated hand and "Played
//        card, 3 mana" are shown immediately (QS-U8)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_013_5_s6_given_reduced_motion_on_or_off_when_play_card_response_received_then_new_state_shown_without_timers',
  async () => {
    for (const reduceMotion of [true, false]) {
      // GIVEN
      stubReducedMotion(reduceMotion)
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(200, boardMatch({ handCosts: [1, 3, 0], mana: 3, opponentHealth: 27 }))
        )
        .mockResolvedValueOnce(jsonResponse(200, afterPlayingThree()))
      const { unmount } = renderMatchPage()
      const tile = await screen.findByRole('button', { name: 'Play card, 3 mana' })
      vi.useFakeTimers()

      // WHEN
      fireEvent.click(tile)
      fireEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))
      await act(async () => {
        await Promise.resolve()
      })

      // THEN
      expect(screen.getByText('Opponent health: 24')).toBeInTheDocument()
      expect(handTiles().map((card) => card.getAttribute('aria-label'))).toEqual([
        'Play card, 1 mana',
        'Play card, 0 mana',
      ])
      const playArea = screen.getByRole('region', { name: 'Play area' })
      expect(within(playArea).getByRole('img', { name: 'Played card, 3 mana' })).toBeInTheDocument()
      expect(vi.getTimerCount()).toBe(0)
      vi.useRealTimers()
      unmount()
    }
  }
)
