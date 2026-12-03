import { render, screen, waitFor, within } from '@testing-library/react'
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

function renderMatchPage(path = '/matches/m-1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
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
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))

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

// Card-play response as the backend returns it: no hand values, only sizes.
function cardPlayedResponse({ mana, handSize, opponentHealth }) {
  const match = matchForAlice({ mana, handCosts: [], opponentHealth })
  delete match.players[0].hand
  match.players[0].hand_size = handSize
  match.events = [
    { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3 },
    { type: 'PlayerDamaged', player_id: BOB_ID, damage: 3, health: opponentHealth },
  ]
  return match
}

// ---------------------------------------------------------------------------
// GAME-FE-004.1-S2
// Given: the player has mana=3, the opponent has health=30; the player clicks
//        a card with mana_cost=3; the API returns 200 with mana=0, health=27
// When:  the response is received
// Then:  mana shows 0, opponent health shows 27, the card leaves the hand,
//        no full page reload
// ---------------------------------------------------------------------------
test(
  'test_game_fe_004_1_s2_given_mana_3_and_api_200_when_card_costing_3_played_then_mana_0_health_27_and_card_removed',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 3, handCosts: [3, 1] })))
      .mockResolvedValueOnce(
        jsonResponse(200, cardPlayedResponse({ mana: 0, handSize: 1, opponentHealth: 27 }))
      )
    renderMatchPage()
    const heading = await screen.findByRole('heading', { name: 'Match' })
    expect(screen.getByText('Mana: 3')).toBeInTheDocument()
    expect(screen.getByText('Opponent health: 30')).toBeInTheDocument()

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Play card, 3 mana' }))

    // THEN
    expect(await screen.findByText('Mana: 0')).toBeInTheDocument()
    expect(screen.getByText('Opponent health: 27')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Play card, 3 mana' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play card, 1 mana' })).toBeInTheDocument()
    expect(heading).toBeInTheDocument()
    expect(global.fetch).toHaveBeenCalledTimes(2)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-004.1-S3
// Given: the player tries to play a card costing 4 mana with only 2 mana;
//        the API returns 422 INSUFFICIENT_MANA
// When:  the response is received
// Then:  a message names the card and the shortfall, the raw 422 is not
//        shown, and the hand and mana stay unchanged
// ---------------------------------------------------------------------------
test(
  'test_game_fe_004_1_s3_given_mana_2_and_api_422_when_card_costing_4_played_then_shortfall_message_and_state_unchanged',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 2, handCosts: [4, 1] })))
      .mockResolvedValueOnce(
        jsonResponse(422, {
          error: {
            code: 'INSUFFICIENT_MANA',
            message: 'Card costs 4 mana but player only has 2.',
          },
        })
      )
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 4 mana' }))

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Card costs 4 mana but you only have 2.'
    )
    expect(screen.queryByText(/422/)).not.toBeInTheDocument()
    expect(screen.getByText('Mana: 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play card, 4 mana' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play card, 1 mana' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-011.1-S1
// Given: the API returns a match where the player has hand mana costs [1, 3],
//        mana=2, mana_slots=2 and the opponent has health=27 and hand_size=4
// When:  the player opens /matches/{id}
// Then:  the view shows cards costing 1 and 3, mana 2, mana slots 2,
//        opponent health 27 and opponent hand size 4 without any click
// ---------------------------------------------------------------------------
test(
  'test_game_fe_011_1_s1_given_hand_1_3_mana_2_slots_2_opponent_27_and_4_cards_when_open_match_then_state_shown_without_click',
  async () => {
    // GIVEN
    const match = matchForAlice({ mana: 2, handCosts: [1, 3], opponentHealth: 27 })
    match.players[0].mana_slots = 2
    match.players[1].hand_size = 4
    global.fetch = vi.fn().mockResolvedValueOnce(jsonResponse(200, match))

    // WHEN
    renderMatchPage()

    // THEN
    expect(await screen.findByRole('button', { name: 'Play card, 1 mana' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play card, 3 mana' })).toBeInTheDocument()
    expect(screen.getByText('Mana: 2')).toBeInTheDocument()
    expect(screen.getByText('Mana slots: 2')).toBeInTheDocument()
    expect(screen.getByText('Opponent health: 27')).toBeInTheDocument()
    expect(screen.getByText('Opponent hand size: 4')).toBeInTheDocument()
    expect(global.fetch).toHaveBeenCalledTimes(1)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-011.1-S2
// Given: the view shows that it is the opponent's turn; the next
//        GET /api/matches/{id} response names the player as active player
// When:  the poll interval elapses
// Then:  the view shows that it is the player's turn
// ---------------------------------------------------------------------------
test(
  'test_game_fe_011_1_s2_given_opponents_turn_and_next_poll_names_player_when_poll_interval_elapses_then_players_turn_shown',
  async () => {
    // GIVEN
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const opponentsTurn = matchForAlice({ mana: 0, handCosts: [1] })
    opponentsTurn.active_player_id = BOB_ID
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, opponentsTurn))
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 1, handCosts: [1, 2] })))
    renderMatchPage()
    expect(await screen.findByText("Opponent's turn")).toBeInTheDocument()

    // WHEN
    await vi.advanceTimersByTimeAsync(3000)

    // THEN
    expect(await screen.findByText('Your turn')).toBeInTheDocument()
    expect(global.fetch).toHaveBeenLastCalledWith(
      '/api/matches/m-1',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer header.payload.signature' }),
      })
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-011.2-S1
// Given: it is the player's turn on /matches/m-1
// When:  the player clicks End Turn
// Then:  the SPA sends POST /api/matches/m-1/end-turn with header
//        Authorization: Bearer <token>
// ---------------------------------------------------------------------------
test(
  'test_game_fe_011_2_s1_given_players_turn_when_click_end_turn_then_post_end_turn_with_bearer_token',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 1, handCosts: [1] })))
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 1, handCosts: [1] })))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // THEN
    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/matches/m-1/end-turn',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer header.payload.signature',
          }),
        })
      )
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-011.2-S2
// Given: in a PvC match the end-turn response shows the player with
//        health=25, mana=3 and 5 cards in hand
// When:  the response is received
// Then:  the view shows health 25, mana 3 and 5 cards without a page reload
// ---------------------------------------------------------------------------
test(
  'test_game_fe_011_2_s2_given_end_turn_response_health_25_mana_3_and_5_cards_when_received_then_view_shows_them',
  async () => {
    // GIVEN
    const afterComputerTurn = matchForAlice({ mana: 3, handCosts: [1, 2, 3, 4, 5] })
    afterComputerTurn.mode = 'PvC'
    afterComputerTurn.players[0].health = 25
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 1, handCosts: [1] })))
      .mockResolvedValueOnce(jsonResponse(200, afterComputerTurn))
    renderMatchPage()
    const heading = await screen.findByRole('heading', { name: 'Match' })

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'End Turn' }))

    // THEN
    expect(await screen.findByText('Health: 25')).toBeInTheDocument()
    expect(screen.getByText('Mana: 3')).toBeInTheDocument()
    const hand = screen.getByRole('list', { name: 'Your hand' })
    expect(within(hand).getAllByRole('button')).toHaveLength(5)
    expect(heading).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.1-S1
// Given: it is the viewer's turn with hand mana costs [3, 1]; the play-card
//        response has status=FINISHED and winner_id equal to the viewer
// When:  the response is received
// Then:  the status element shows "You won", the remaining card button and
//        End Turn are disabled, "Your turn" is no longer shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_1_s1_given_viewers_turn_and_finished_response_with_viewer_as_winner_when_received_then_you_won_and_controls_disabled',
  async () => {
    // GIVEN
    const won = cardPlayedResponse({ mana: 0, handSize: 1, opponentHealth: 0 })
    won.status = 'FINISHED'
    won.winner_id = ALICE_ID
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 3, handCosts: [3, 1] })))
      .mockResolvedValueOnce(jsonResponse(200, won))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))

    // THEN
    expect(await screen.findByRole('status')).toHaveTextContent('You won')
    expect(screen.getByRole('button', { name: 'Play card, 1 mana' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled()
    expect(screen.queryByText('Your turn')).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.1-S2
// Given: the end-turn response has status=FINISHED and winner_id = computer
// When:  the response is received
// Then:  the status element shows "You lost"; every card button and End Turn
//        are disabled
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_1_s2_given_end_turn_response_finished_with_computer_as_winner_when_received_then_you_lost_and_controls_disabled',
  async () => {
    // GIVEN
    const lost = matchForAlice({ mana: 1, handCosts: [1, 2] })
    lost.mode = 'PvC'
    lost.players[1].player_id = 'computer'
    lost.status = 'FINISHED'
    lost.winner_id = 'computer'
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 1, handCosts: [1, 2] })))
      .mockResolvedValueOnce(jsonResponse(200, lost))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // THEN
    expect(await screen.findByRole('status')).toHaveTextContent('You lost')
    const hand = screen.getByRole('list', { name: 'Your hand' })
    for (const card of within(hand).getAllByRole('button')) {
      expect(card).toBeDisabled()
    }
    expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled()
  }
)

// Finished match as GET /api/matches/m-1 returns it after a reload: no events.
function finishedMatchForAlice(winnerId) {
  const match = matchForAlice({ mana: 1, handCosts: [1, 2] })
  match.status = 'FINISHED'
  match.winner_id = winnerId
  return match
}

// ---------------------------------------------------------------------------
// GAME-FE-014.1-S3
// Given: GET /api/matches/m-1 returns status=FINISHED, events: [] and
//        winner_id equal to the opponent's player_id
// When:  the viewer opens (or reloads) /matches/m-1
// Then:  "You lost" and all controls disabled; with winner_id of the viewer
//        it shows "You won"; the event log is empty (no GameWon line invented)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_1_s3_given_get_returns_finished_without_events_when_open_match_then_banner_from_winner_id_and_empty_log',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, finishedMatchForAlice(BOB_ID)))
      .mockResolvedValueOnce(jsonResponse(200, finishedMatchForAlice(ALICE_ID)))

    // WHEN
    const { unmount } = renderMatchPage()

    // THEN
    expect(await screen.findByRole('status')).toHaveTextContent('You lost')
    const hand = screen.getByRole('list', { name: 'Your hand' })
    for (const card of within(hand).getAllByRole('button')) {
      expect(card).toBeDisabled()
    }
    expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled()
    const log = screen.getByRole('list', { name: 'Event log' })
    expect(within(log).queryAllByRole('listitem')).toHaveLength(0)

    // WHEN (reload with the viewer as winner)
    unmount()
    renderMatchPage()

    // THEN
    expect(await screen.findByRole('status')).toHaveTextContent('You won')
    expect(within(screen.getByRole('list', { name: 'Event log' })).queryAllByRole('listitem'))
      .toHaveLength(0)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.1-S4
// Given: the view polls because it is the opponent's turn (fake timers); the
//        next poll returns status=FINISHED and winner_id of the opponent
// When:  three more poll intervals (3 x 2 s) elapse
// Then:  fetch was called exactly once for the poll that returned FINISHED
//        and not again afterwards
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_1_s4_given_polling_on_opponents_turn_and_poll_returns_finished_when_three_more_intervals_elapse_then_no_further_fetch',
  async () => {
    // GIVEN
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const opponentsTurn = matchForAlice({ mana: 0, handCosts: [1] })
    opponentsTurn.active_player_id = BOB_ID
    const finished = { ...opponentsTurn, status: 'FINISHED', winner_id: BOB_ID }
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, opponentsTurn))
      .mockResolvedValue(jsonResponse(200, finished))
    renderMatchPage()
    expect(await screen.findByText("Opponent's turn")).toBeInTheDocument()
    await vi.advanceTimersByTimeAsync(2000)
    expect(await screen.findByRole('status')).toHaveTextContent('You lost')
    expect(global.fetch).toHaveBeenCalledTimes(2)

    // WHEN
    await vi.advanceTimersByTimeAsync(3 * 2000)

    // THEN
    expect(global.fetch).toHaveBeenCalledTimes(2)
  }
)

// PvC match state for alice: the second participant is the computer.
function pvcMatchForAlice({ mana, handCosts, events = [] }) {
  const match = matchForAlice({ mana, handCosts })
  match.mode = 'PvC'
  match.players[1].player_id = 'computer'
  match.events = events
  return match
}

function eventLogLines() {
  const log = screen.getByRole('list', { name: 'Event log' })
  return within(log)
    .queryAllByRole('listitem')
    .map((item) => item.textContent)
}

// ---------------------------------------------------------------------------
// GAME-FE-014.2-S1
// Given: a PvC match where the event log is empty; the play-card response
//        contains CardPlayed (viewer, 3) and PlayerDamaged (computer, 3)
// When:  the response is received
// Then:  the list "Event log" contains exactly "You played a 3-mana card" and
//        "Computer took 3 damage", in this order
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_2_s1_given_pvc_match_and_empty_log_when_card_play_response_received_then_log_lists_card_played_and_damage',
  async () => {
    // GIVEN
    const afterPlay = pvcMatchForAlice({
      mana: 0,
      handCosts: [1],
      events: [
        { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3 },
        { type: 'PlayerDamaged', player_id: 'computer', damage: 3, health: 27 },
      ],
    })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice({ mana: 3, handCosts: [3, 1] })))
      .mockResolvedValueOnce(jsonResponse(200, afterPlay))
    renderMatchPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))

    // WHEN
    await screen.findByText('Mana: 0')

    // THEN
    expect(eventLogLines()).toEqual(['You played a 3-mana card', 'Computer took 3 damage'])
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.2-S2
// Given: a PvC match; the end-turn response contains TurnEnded (viewer),
//        CardDiscarded (computer), CardPlayed (computer, 5), PlayerDamaged
//        (viewer, 5), TurnEnded (computer)
// When:  the response is received
// Then:  the log shows the five lines in this order; the raw event type names
//        do not appear on the page
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_2_s2_given_pvc_match_when_end_turn_response_with_computer_turn_received_then_log_lists_each_event_without_type_names',
  async () => {
    // GIVEN
    const afterComputerTurn = pvcMatchForAlice({
      mana: 2,
      handCosts: [1, 4],
      events: [
        { type: 'TurnEnded', player_id: ALICE_ID },
        { type: 'CardDiscarded', player_id: 'computer' },
        { type: 'CardPlayed', player_id: 'computer', mana_cost: 5 },
        { type: 'PlayerDamaged', player_id: ALICE_ID, damage: 5, health: 25 },
        { type: 'TurnEnded', player_id: 'computer' },
      ],
    })
    afterComputerTurn.players[0].health = 25
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice({ mana: 1, handCosts: [1] })))
      .mockResolvedValueOnce(jsonResponse(200, afterComputerTurn))
    renderMatchPage()
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // WHEN
    await screen.findByText('Health: 25')

    // THEN
    expect(eventLogLines()).toEqual([
      'You ended the turn',
      'Overload: Computer discarded the drawn card',
      'Computer played a 5-mana card',
      'You took 5 damage',
      'Computer ended the turn',
    ])
    for (const typeName of ['TurnEnded', 'CardDiscarded', 'CardPlayed', 'PlayerDamaged']) {
      expect(screen.queryByText(new RegExp(typeName))).not.toBeInTheDocument()
    }
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.2-S3
// Given: a PvP match; one response contains CardPlayed (viewer, 0) without
//        PlayerDamaged; a later end-turn response contains TurnEnded (viewer)
//        and BleedingOut (opponent, health 9)
// When:  both responses are received
// Then:  the log contains the Dud line, "You ended the turn" and the
//        Bleeding Out line for the opponent
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_2_s3_given_pvp_match_when_dud_and_bleeding_out_responses_received_then_log_describes_both',
  async () => {
    // GIVEN
    const pvp = (handCosts, events) => ({
      ...matchForAlice({ mana: 1, handCosts }),
      mode: 'PvP',
      events,
    })
    const afterDud = pvp([1], [{ type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 0 }])
    const afterEndTurn = pvp(
      [1],
      [
        { type: 'TurnEnded', player_id: ALICE_ID },
        { type: 'BleedingOut', player_id: BOB_ID, health: 9 },
      ]
    )
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvp([0, 1], [])))
      .mockResolvedValueOnce(jsonResponse(200, afterDud))
      .mockResolvedValueOnce(jsonResponse(200, afterEndTurn))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 0 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'End Turn' }))

    // THEN
    await waitFor(() =>
      expect(eventLogLines()).toEqual([
        'You played a Dud: 0-mana card dealt no damage',
        'You ended the turn',
        'Bleeding Out: Opponent took 1 damage from an empty deck',
      ])
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.2-S4
// Given: the log already contains two lines from a card play
// When:  a second card play returns CardPlayed (viewer, 1) and PlayerDamaged
//        (computer, 1); a GET /api/matches/m-1 returns events: []
// Then:  the log contains four lines, the new two appended after the first
//        two; the GET added no line
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_2_s4_given_log_with_two_lines_when_second_card_play_and_get_without_events_then_four_lines_in_order',
  async () => {
    // GIVEN
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const played = (cost, health) => [
      { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: cost },
      { type: 'PlayerDamaged', player_id: 'computer', damage: cost, health },
    ]
    const afterFirstPlay = pvcMatchForAlice({ mana: 1, handCosts: [], events: played(3, 27) })
    const afterSecondPlay = pvcMatchForAlice({ mana: 0, handCosts: [], events: played(1, 26) })
    // The second response hands the turn over so that the view polls once.
    afterSecondPlay.active_player_id = 'computer'
    const polled = pvcMatchForAlice({ mana: 0, handCosts: [2] })
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice({ mana: 4, handCosts: [3, 1, 2] })))
      .mockResolvedValueOnce(jsonResponse(200, afterFirstPlay))
      .mockResolvedValueOnce(jsonResponse(200, afterSecondPlay))
      .mockResolvedValueOnce(jsonResponse(200, polled))
    renderMatchPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))
    await waitFor(() => expect(eventLogLines()).toHaveLength(2))

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'Play card, 1 mana' }))
    await screen.findByText("Opponent's turn")
    await vi.advanceTimersByTimeAsync(2000)
    await screen.findByText('Your turn')

    // THEN
    expect(global.fetch).toHaveBeenCalledTimes(4)
    expect(eventLogLines()).toEqual([
      'You played a 3-mana card',
      'Computer took 3 damage',
      'You played a 1-mana card',
      'Computer took 1 damage',
    ])
  }
)

function errorResponse(status, code, extra = {}) {
  return jsonResponse(status, { error: { code, message: 'raw API message', ...extra } })
}

// ---------------------------------------------------------------------------
// GAME-FE-014.3-S1
// Given: the play-card response is 400 with code INVALID_FIELD and
//        field card_index
// When:  the response is received
// Then:  the alert shows "Please check card_index." and the hand is unchanged
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_3_s1_given_play_card_response_400_invalid_card_index_when_received_then_alert_names_field_and_hand_unchanged',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 3, handCosts: [3, 1] })))
      .mockResolvedValueOnce(errorResponse(400, 'INVALID_FIELD', { field: 'card_index' }))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent('Please check card_index.')
    const hand = screen.getByRole('list', { name: 'Your hand' })
    expect(within(hand).getAllByRole('button').map((card) => card.getAttribute('aria-label'))).toEqual([
      'Play card, 3 mana',
      'Play card, 1 mana',
    ])
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.3-S2
// Given: the end-turn response is 403 with code NOT_YOUR_TURN
// When:  the response is received
// Then:  the alert shows "It is not your turn."
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_3_s2_given_end_turn_response_403_not_your_turn_when_received_then_alert_explains_the_turn',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 1, handCosts: [1] })))
      .mockResolvedValueOnce(errorResponse(403, 'NOT_YOUR_TURN'))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent('It is not your turn.')
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.3-S3
// Given: GET /api/matches/m-1 returns 403 with code NOT_PARTICIPANT
// When:  the player opens /matches/m-1
// Then:  the alert shows "You are not a player in this match.";
//        "Loading match…" is no longer shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_3_s3_given_get_returns_403_not_participant_when_open_match_then_alert_replaces_loading_text',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(errorResponse(403, 'NOT_PARTICIPANT'))

    // WHEN
    renderMatchPage()

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You are not a player in this match.'
    )
    expect(screen.queryByText('Loading match…')).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.3-S4
// Given: GET /api/matches/unknown-id returns 404 with code MATCH_NOT_FOUND
// When:  the player opens /matches/unknown-id
// Then:  the alert shows "Match not found. Check the match ID."
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_3_s4_given_get_returns_404_match_not_found_when_open_unknown_match_then_alert_match_not_found',
  async () => {
    // GIVEN
    global.fetch = vi.fn().mockResolvedValueOnce(errorResponse(404, 'MATCH_NOT_FOUND'))

    // WHEN
    renderMatchPage('/matches/unknown-id')

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Match not found. Check the match ID.'
    )
    expect(global.fetch).toHaveBeenCalledWith('/api/matches/unknown-id', expect.anything())
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.3-S5
// Given: the play-card response is 409 with code MATCH_FINISHED
// When:  the response is received
// Then:  the alert shows "This match is already finished."; the text 409 is
//        not shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_3_s5_given_play_card_response_409_match_finished_when_received_then_alert_already_finished_without_409',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 3, handCosts: [3, 1] })))
      .mockResolvedValueOnce(errorResponse(409, 'MATCH_FINISHED'))
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent('This match is already finished.')
    expect(screen.queryByText(/409/)).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-014.3-S7
// Given: the end-turn response is 500
// When:  the response is received
// Then:  the alert shows "Something went wrong. Please try again." and the
//        displayed state is unchanged
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_3_s7_given_end_turn_response_500_when_received_then_generic_alert_and_state_unchanged',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ mana: 2, handCosts: [1, 4] })))
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => {
          throw new SyntaxError('Unexpected token <')
        },
      })
    renderMatchPage()

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.'
    )
    expect(screen.getByText('Your turn')).toBeInTheDocument()
    expect(screen.getByText('Mana: 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play card, 1 mana' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Play card, 4 mana' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'End Turn' })).toBeEnabled()
  }
)
