import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, getToken, setSession } from './auth.js'

// GAME-STORY-014 acceptance scenarios S1-S4 and GAME-FE-014.3-S6, verified
// as App-level integration tests: <App> in a MemoryRouter, fetch stubbed with
// responses of the _match_view shape including winner_id and events.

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

// alice's view of the PvC match m-1 while it is her turn.
function pvcMatchForAlice({ health = 30, mana = 3, handCosts = [3, 1], computerHealth = 30 } = {}) {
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
        mana_slots: mana,
        mana,
        hand_size: handCosts.length,
        deck_size: 10,
        hand: handCosts.map((cost) => ({ mana_cost: cost })),
      },
      {
        player_id: 'computer',
        health: computerHealth,
        mana_slots: 3,
        mana: 0,
        hand_size: 3,
        deck_size: 10,
      },
    ],
    events: [],
  }
}

function eventLogLines() {
  const log = screen.getByRole('list', { name: 'Event log' })
  return within(log)
    .queryAllByRole('listitem')
    .map((item) => item.textContent)
}

function expectAllControlsDisabled() {
  const hand = screen.getByRole('list', { name: 'Your hand' })
  for (const card of within(hand).queryAllByRole('button')) {
    expect(card).toBeDisabled()
  }
  expect(screen.getByRole('button', { name: 'End Turn' })).toBeDisabled()
}

beforeEach(() => {
  setSession('header.payload.signature', 'alice')
})

afterEach(() => {
  clearSession()
  vi.useRealTimers()
})

// ---------------------------------------------------------------------------
// GAME-FE-014.3-S6
// Given: the session holds a token and the play-card response is 401 with
//        code UNAUTHORIZED
// When:  the response is received
// Then:  getToken() returns null and the login form is shown
// ---------------------------------------------------------------------------
test(
  'test_game_fe_014_3_s6_given_session_token_and_play_card_response_401_when_received_then_session_ended_and_login_shown',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice()))
      .mockResolvedValueOnce(
        jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Token expired.' } })
      )
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))

    // THEN
    await waitFor(() => expect(getToken()).toBeNull())
    expect(await screen.findByRole('button', { name: 'Login' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-014-S1
// Given: alice plays a PvC match on /matches/m-1; the computer has health=3;
//        it is her turn; POST /api/matches/m-1/cards returns 200 with
//        status=FINISHED, winner_id=alice and events CardPlayed (alice, 3),
//        PlayerDamaged (computer, 3, health 0), GameWon (winner alice)
// When:  alice clicks the card costing 3
// Then:  the banner "You won" is shown with the FINISHED state; every card
//        button and End Turn are disabled; the event log ends with the three
//        lines of the response
// ---------------------------------------------------------------------------
test(
  'test_game_story_014_s1_given_alice_pvc_computer_health_3_when_click_card_costing_3_then_you_won_controls_disabled_and_log',
  async () => {
    // GIVEN
    const won = pvcMatchForAlice({ mana: 0, handCosts: [1], computerHealth: 0 })
    won.status = 'FINISHED'
    won.winner_id = ALICE_ID
    won.events = [
      { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3 },
      { type: 'PlayerDamaged', player_id: 'computer', damage: 3, health: 0 },
      { type: 'GameWon', winner_id: ALICE_ID },
    ]
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice({ computerHealth: 3 })))
      .mockResolvedValueOnce(jsonResponse(200, won))
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'Play card, 3 mana' }))

    // THEN
    expect(await screen.findByRole('status')).toHaveTextContent('You won')
    expect(screen.getByText('Opponent health: 0')).toBeInTheDocument()
    expectAllControlsDisabled()
    expect(eventLogLines().slice(-3)).toEqual([
      'You played a 3-mana card',
      'Computer took 3 damage',
      'You won the match',
    ])
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-014-S2
// Given: alice has health=4 in a PvC match and it is her turn;
//        POST /api/matches/m-1/end-turn returns 200 with status=FINISHED,
//        winner_id=computer and events TurnEnded (alice), CardPlayed
//        (computer, 5), PlayerDamaged (alice, 5, health -1), GameWon
//        (winner computer)
// When:  alice clicks End Turn
// Then:  the event log lists the four lines in order; the banner "You lost"
//        is shown and all controls are disabled; no raw event type name
//        appears on the page (QS-U5)
// ---------------------------------------------------------------------------
test(
  'test_game_story_014_s2_given_alice_health_4_in_pvc_when_click_end_turn_and_computer_wins_then_log_lists_turn_and_you_lost',
  async () => {
    // GIVEN
    const lost = pvcMatchForAlice({ health: -1, mana: 3, handCosts: [3, 1, 2] })
    lost.status = 'FINISHED'
    lost.winner_id = 'computer'
    lost.active_player_id = 'computer'
    lost.events = [
      { type: 'TurnEnded', player_id: ALICE_ID },
      { type: 'CardPlayed', player_id: 'computer', mana_cost: 5 },
      { type: 'PlayerDamaged', player_id: ALICE_ID, damage: 5, health: -1 },
      { type: 'GameWon', winner_id: 'computer' },
    ]
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice({ health: 4 })))
      .mockResolvedValueOnce(jsonResponse(200, lost))
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // THEN
    expect(await screen.findByRole('status')).toHaveTextContent('You lost')
    expect(eventLogLines()).toEqual([
      'You ended the turn',
      'Computer played a 5-mana card',
      'You took 5 damage',
      'Computer won the match',
    ])
    expectAllControlsDisabled()
    for (const typeName of ['TurnEnded', 'CardPlayed', 'PlayerDamaged', 'GameWon']) {
      expect(screen.queryByText(new RegExp(typeName))).not.toBeInTheDocument()
    }
  }
)

const BOB_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

// bob's view of the PvP match m-1 while it is alice's turn.
function pvpMatchForBob() {
  return {
    match_id: 'm-1',
    mode: 'PvP',
    status: 'ACTIVE',
    phase: 'PLAY',
    active_player_id: ALICE_ID,
    winner_id: null,
    players: [
      { player_id: ALICE_ID, health: 5, mana_slots: 4, mana: 4, hand_size: 3, deck_size: 12 },
      {
        player_id: BOB_ID,
        health: 3,
        mana_slots: 3,
        mana: 0,
        hand_size: 2,
        deck_size: 12,
        hand: [{ mana_cost: 1 }, { mana_cost: 6 }],
      },
    ],
    events: [],
  }
}

// ---------------------------------------------------------------------------
// GAME-STORY-014-S3
// Given: bob waits on /matches/m-1 while it is alice's turn, so the view
//        polls every 2 s; the next GET /api/matches/m-1 returns
//        status=FINISHED, winner_id=alice and no events
// When:  the poll interval elapses
// Then:  the banner "You lost" is shown; after further poll intervals fetch
//        is not called again (QS-U4)
// ---------------------------------------------------------------------------
test(
  'test_game_story_014_s3_given_bob_waits_while_alice_plays_when_poll_returns_finished_then_you_lost_and_polling_stopped',
  async () => {
    // GIVEN
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setSession('bob.payload.signature', 'bob')
    const finished = { ...pvpMatchForBob(), status: 'FINISHED', winner_id: ALICE_ID }
    finished.players = [{ ...finished.players[0] }, { ...finished.players[1], health: -2 }]
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvpMatchForBob()))
      .mockResolvedValue(jsonResponse(200, finished))
    renderApp('/matches/m-1')
    expect(await screen.findByText("Opponent's turn")).toBeInTheDocument()

    // WHEN
    await vi.advanceTimersByTimeAsync(2000)

    // THEN
    expect(await screen.findByRole('status')).toHaveTextContent('You lost')
    expect(global.fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(3 * 2000)
    expect(global.fetch).toHaveBeenCalledTimes(2)
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-014-S4
// Given: alice's view of m-1 still shows an active match, but the match has
//        finished meanwhile; POST /api/matches/m-1/end-turn returns 409 with
//        code MATCH_FINISHED
// When:  alice clicks End Turn
// Then:  the alert "This match is already finished." is shown; the text 409
//        is not shown (QS-U6)
// ---------------------------------------------------------------------------
test(
  'test_game_story_014_s4_given_active_view_of_finished_match_when_click_end_turn_and_409_then_readable_alert_without_409',
  async () => {
    // GIVEN
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, pvcMatchForAlice()))
      .mockResolvedValueOnce(
        jsonResponse(409, {
          error: { code: 'MATCH_FINISHED', message: 'The match is already finished.' },
        })
      )
    renderApp('/matches/m-1')

    // WHEN
    await userEvent.click(await screen.findByRole('button', { name: 'End Turn' }))

    // THEN
    expect(await screen.findByRole('alert')).toHaveTextContent('This match is already finished.')
    expect(screen.queryByText(/409/)).not.toBeInTheDocument()
  }
)
