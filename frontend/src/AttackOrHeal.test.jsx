import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, setSession } from './auth.js'

// GAME-STORY-019 FE scenarios: App-level tests with a stubbed fetch.

const ALICE_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

function jsonResponse(status, body) {
  return { ok: status < 400, status, json: async () => body }
}

// alice's view of the PvC match m-1 on her turn.
function matchForAlice({ handCosts = [1, 3, 0], health = 30, opponentHealth = 30, events = [] } = {}) {
  return {
    match_id: 'm-1',
    mode: 'PvC',
    status: 'ACTIVE',
    phase: 'PLAY',
    active_player_id: ALICE_ID,
    winner_id: null,
    rematch_id: null,
    players: [
      {
        player_id: ALICE_ID,
        health,
        mana_slots: 5,
        mana: 5,
        hand_size: handCosts.length,
        deck_size: 10,
        hand: handCosts.map((cost) => ({ mana_cost: cost })),
      },
      {
        player_id: 'computer',
        health: opponentHealth,
        mana_slots: 5,
        mana: 0,
        hand_size: 3,
        deck_size: 10,
      },
    ],
    events,
  }
}

// Opens m-1; `afterAction` answers every later request. Resolves to the tile
// "Play card, 3 mana".
function openMatch(match = matchForAlice(), afterAction = matchForAlice({ handCosts: [1, 0] })) {
  global.fetch = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse(200, match))
    .mockResolvedValue(jsonResponse(200, afterAction))
  render(
    <MemoryRouter initialEntries={['/matches/m-1']}>
      <App />
    </MemoryRouter>
  )
  return screen.findByRole('button', { name: 'Play card, 3 mana' })
}

function posts() {
  return global.fetch.mock.calls
    .filter(([, { method }]) => method === 'POST')
    .map(([url, { body }]) => [url, JSON.parse(body)])
}

function pile(name) {
  return screen.getByRole('group', { name })
}

function healIndicator(meterName) {
  return screen
    .getByRole('meter', { name: meterName })
    .closest('.stat')
    .querySelector('.heal-indicator')
}

beforeEach(() => {
  setSession('header.payload.signature', 'alice')
})

afterEach(() => {
  clearSession()
  delete window.PointerEvent
})

// ---------------------------------------------------------------------------
// GAME-FE-019.1-S1
// Given: alice is on the match m-1, it is her turn and her hand is [1, 3, 0];
//        the groups "Attack pile" and "Heal pile" are shown without a button
// When:  alice clicks "Play card, 3 mana"
// Then:  "Attack pile" contains the button "Attack for 3", "Heal pile" the
//        button "Heal for 3", and no POST was sent
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_1_s1_given_alices_turn_when_click_play_card_3_mana_then_both_piles_offer_it_and_no_post',
  async () => {
    // GIVEN
    const tile = await openMatch()
    for (const name of ['Attack pile', 'Heal pile']) {
      expect(within(pile(name)).queryByRole('button')).not.toBeInTheDocument()
    }

    // WHEN
    await userEvent.click(tile)

    // THEN
    expect(within(pile('Attack pile')).getByRole('button', { name: 'Attack for 3' })).toBeVisible()
    expect(within(pile('Heal pile')).getByRole('button', { name: 'Heal for 3' })).toBeVisible()
    expect(tile).toHaveAttribute('aria-pressed', 'true')
    expect(posts()).toEqual([])
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-019.1-S2
// Given: alice is on the match m-1, it is her turn and her hand is [1, 3, 0]
// When:  alice clicks "Play card, 3 mana" and then "Heal for 3"
// Then:  exactly one POST /api/matches/m-1/cards with { "card_index": 1,
//        "target": "self" } was sent
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_1_s2_given_alices_turn_when_click_play_card_3_mana_and_heal_for_3_then_one_post_with_target_self',
  async () => {
    // GIVEN
    const tile = await openMatch()

    // WHEN
    await userEvent.click(tile)
    await userEvent.click(screen.getByRole('button', { name: 'Heal for 3' }))

    // THEN
    expect(posts()).toEqual([['/api/matches/m-1/cards', { card_index: 1, target: 'self' }]])
  }
)

function expectNothingToChoose() {
  expect(screen.queryByRole('button', { name: 'Attack for 3' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Heal for 3' })).not.toBeInTheDocument()
  expect(posts()).toEqual([])
}

// ---------------------------------------------------------------------------
// GAME-FE-019.1-S3
// Given: alice is on the match m-1, it is her turn and her hand is [1, 3, 0];
//        "Play card, 3 mana" is selected
// When:  alice clicks "Play card, 3 mana" again
// Then:  "Attack for 3" and "Heal for 3" are not shown and no POST was sent
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_1_s3_given_card_selected_when_click_it_again_then_not_selected_and_no_post',
  async () => {
    // GIVEN
    const tile = await openMatch()
    await userEvent.click(tile)

    // WHEN
    await userEvent.click(tile)

    // THEN
    expectNothingToChoose()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-019.1-S4
// Given: alice is on the match m-1, it is her turn and her hand is [1, 3, 0];
//        "Play card, 3 mana" is selected
// When:  alice presses Escape
// Then:  "Attack for 3" and "Heal for 3" are not shown and no POST was sent
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_1_s4_given_card_selected_when_press_escape_then_not_selected_and_no_post',
  async () => {
    // GIVEN
    await userEvent.click(await openMatch())

    // WHEN
    await userEvent.keyboard('{Escape}')

    // THEN
    expectNothingToChoose()
  }
)

// POST /api/matches/m-1/cards response for the 3-mana card.
function afterPlayingThreeOn(target) {
  return matchForAlice({
    handCosts: [1, 0],
    events: [{ type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3, target }],
  })
}

// jsdom has no PointerEvent; without it fireEvent drops the coordinates.
class PointerEventStub extends MouseEvent {
  pointerId = 1
  isPrimary = true
}

function startDrag(tile) {
  window.PointerEvent = PointerEventStub
  fireEvent.pointerDown(tile, { clientX: 100, clientY: 600 })
  fireEvent.pointerMove(tile, { clientX: 140, clientY: 400 })
}

// ---------------------------------------------------------------------------
// GAME-FE-019.2-S1
// Given: alice is on the match m-1, it is her turn and her hand is [1, 3, 0]
// When:  alice drags "Play card, 3 mana" and releases it on "Attack pile"
// Then:  exactly one POST /api/matches/m-1/cards with { "card_index": 1,
//        "target": "opponent" } was sent and the card lies on "Attack pile"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_2_s1_given_alices_turn_when_drag_3_mana_card_onto_attack_pile_then_one_post_with_target_opponent',
  async () => {
    // GIVEN
    const tile = await openMatch(matchForAlice(), afterPlayingThreeOn('opponent'))

    // WHEN
    startDrag(tile)
    fireEvent.pointerUp(pile('Attack pile'))

    // THEN
    const card = await screen.findByRole('img', { name: 'Played card, 3 mana' })
    expect(pile('Attack pile')).toContainElement(card)
    expect(posts()).toEqual([['/api/matches/m-1/cards', { card_index: 1, target: 'opponent' }]])
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-019.2-S2
// Given: alice is on the match m-1, it is her turn and her hand is [1, 3, 0]
// When:  alice drags "Play card, 3 mana" and releases it on "Heal pile"
// Then:  exactly one POST /api/matches/m-1/cards with { "card_index": 1,
//        "target": "self" } was sent and the card lies on "Heal pile"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_2_s2_given_alices_turn_when_drag_3_mana_card_onto_heal_pile_then_one_post_with_target_self',
  async () => {
    // GIVEN
    const tile = await openMatch(matchForAlice(), afterPlayingThreeOn('self'))

    // WHEN
    startDrag(tile)
    fireEvent.pointerUp(pile('Heal pile'))

    // THEN
    const card = await screen.findByRole('img', { name: 'Played card, 3 mana' })
    expect(pile('Heal pile')).toContainElement(card)
    expect(posts()).toEqual([['/api/matches/m-1/cards', { card_index: 1, target: 'self' }]])
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-019.2-S3
// Given: alice is on the match m-1, it is her turn and her hand is [1, 3, 0];
//        she has started to drag "Play card, 3 mana" and sees "Attack for 3"
// When:  she releases the card on "Your area"
// Then:  "Attack for 3" is not shown and no POST was sent
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_2_s3_given_card_dragged_when_released_outside_the_piles_then_not_selected_and_no_post',
  async () => {
    // GIVEN
    startDrag(await openMatch())
    expect(screen.getByRole('button', { name: 'Attack for 3' })).toBeInTheDocument()

    // WHEN
    fireEvent.pointerUp(screen.getByRole('region', { name: 'Your area' }))

    // THEN
    expectNothingToChoose()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-019.3-S1
// Given: alice is on a PvC match and it is her turn; the end-turn response has
//        the events CardPlayed (computer, 4, target self) and PlayerHealed
//        (computer, amount 4)
// When:  alice clicks "End Turn"
// Then:  the "Opponent health" bar shows the healing indicator +4 and the
//        computer's card lies on "Heal pile"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_3_s1_given_computer_heals_by_4_when_click_end_turn_then_plus_4_and_its_card_on_heal_pile',
  async () => {
    // GIVEN
    const afterEndTurn = matchForAlice({
      opponentHealth: 9,
      events: [
        { type: 'CardPlayed', player_id: 'computer', mana_cost: 4, target: 'self' },
        { type: 'PlayerHealed', player_id: 'computer', amount: 4, health: 9 },
      ],
    })
    await openMatch(matchForAlice({ opponentHealth: 5 }), afterEndTurn)

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'End Turn' }))

    // THEN
    const card = await screen.findByRole('img', { name: 'Computer played card, 4 mana' })
    expect(healIndicator('Opponent health')).toHaveTextContent('+4')
    expect(healIndicator('Your health')).toBeNull()
    expect(pile('Heal pile')).toContainElement(card)
  }
)

const NEW_GUIDE_TEXTS = [
  ['Your deck', "A card's mana cost is also the damage it deals or the health it restores."],
  ['The start', 'A random player takes the first turn.'],
  [
    'Each turn',
    'You gain 3 mana, but never more than your number of mana slots. Unspent mana is kept.',
  ],
  [
    'Playing cards',
    "Pay a card's mana cost to attack your opponent for that much damage or to heal yourself by that much, up to 30 health.",
  ],
  [
    'Playing cards',
    'Throw the card onto the Attack pile or the Heal pile, or click the card and then a pile.',
  ],
  ['Dud', 'A 0-mana card costs nothing and does nothing.'],
  [
    'Player vs Computer and Player vs Player',
    'Player vs Computer: the computer takes its turn right after you end yours and uses as much mana as it can. It heals itself only when it has 6 health or less and cannot win at once.',
  ],
]

// ---------------------------------------------------------------------------
// GAME-FE-019.4-S1
// Given: <App> is rendered at /guide
// When:  the sections with changed rules are read
// Then:  each section contains its new text
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_4_s1_given_guide_when_changed_sections_read_then_new_rules_shown',
  () => {
    // GIVEN
    render(
      <MemoryRouter initialEntries={['/guide']}>
        <App />
      </MemoryRouter>
    )

    // WHEN / THEN
    for (const [name, text] of NEW_GUIDE_TEXTS) {
      expect(screen.getByRole('region', { name })).toHaveTextContent(text)
    }
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-019-S3
// Given: alice is on the match m-1 with 20 health and a 3-mana card; it is her
//        turn; POST /api/matches/m-1/cards returns alice with 23 health and
//        the events CardPlayed and PlayerHealed (alice, amount 3, health 23)
// When:  alice clicks "Play card, 3 mana" and then "Heal for 3"
// Then:  the "Your health" meter has the value 23 and shows the healing
//        indicator +3
// ---------------------------------------------------------------------------
test(
  'test_game_story_019_s3_given_alice_health_20_when_heal_with_3_mana_card_then_health_23_and_plus_3_shown',
  async () => {
    // GIVEN
    const healed = matchForAlice({
      handCosts: [1, 0],
      health: 23,
      events: [
        { type: 'CardPlayed', player_id: ALICE_ID, mana_cost: 3, target: 'self' },
        { type: 'PlayerHealed', player_id: ALICE_ID, amount: 3, health: 23 },
      ],
    })
    const tile = await openMatch(matchForAlice({ health: 20 }), healed)

    // WHEN
    await userEvent.click(tile)
    await userEvent.click(screen.getByRole('button', { name: 'Heal for 3' }))

    // THEN
    await screen.findByText('Health: 23')
    expect(screen.getByRole('meter', { name: 'Your health' })).toHaveAttribute('aria-valuenow', '23')
    expect(healIndicator('Your health')).toHaveTextContent('+3')
  }
)

function thrown(player_id, mana_cost, target) {
  return { type: 'CardPlayed', player_id, mana_cost, target }
}

// Every card of a pile from bottom to top, with its position in the heap.
function heap(pileName) {
  return within(pile(pileName))
    .queryAllByRole('img', { hidden: true })
    .map((card) => [
      card.getAttribute('aria-label'),
      card.closest('.pile__card').getAttribute('style'),
    ])
}

function topCards(pileName) {
  return within(pile(pileName))
    .queryAllByRole('img')
    .map((card) => card.getAttribute('aria-label'))
}

// ---------------------------------------------------------------------------
// GAME-FE-019.5-S1
// Given: alice's turn in a PvC match; in the end-turn response the computer
//        plays a 4-mana card and then a 3-mana card on itself
// When:  alice clicks "End Turn"
// Then:  "Heal pile" shows "Computer played card, 3 mana" on top; the 4-mana
//        card lies below it with a different rotation and is hidden from
//        assistive technology
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_5_s1_given_computer_heals_with_two_cards_when_click_end_turn_then_only_last_card_on_top_exposed',
  async () => {
    // GIVEN
    const events = [thrown('computer', 4, 'self'), thrown('computer', 3, 'self')]
    await openMatch(matchForAlice(), matchForAlice({ events }))

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'End Turn' }))

    // THEN
    await screen.findByRole('img', { name: 'Computer played card, 3 mana' })
    expect(topCards('Heal pile')).toEqual(['Computer played card, 3 mana'])
    const [below, top] = heap('Heal pile')
    expect(below[0]).toBe('Computer played card, 4 mana')
    expect(below[1]).toMatch(/rotate/)
    expect(below[1]).not.toBe(top[1])
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-019.5-S2
// Given: alice has thrown a 3-mana card onto "Attack pile"
// When:  she throws a 1-mana card onto "Attack pile" and then ends her turn;
//        the end-turn response has no card
// Then:  "Played card, 1 mana" is still on top and the 3-mana card lies below
//        it, with the same rotation and offset as before
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_5_s2_given_card_on_attack_pile_when_throw_another_and_end_turn_then_both_stay_in_place',
  async () => {
    // GIVEN
    const tile = await openMatch(matchForAlice(), afterPlayingThreeOn('opponent'))
    await userEvent.click(tile)
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))
    await screen.findByRole('img', { name: 'Played card, 3 mana' })
    const [first] = heap('Attack pile')

    // WHEN
    global.fetch
      .mockResolvedValueOnce(
        jsonResponse(
          200,
          matchForAlice({ handCosts: [0], events: [thrown(ALICE_ID, 1, 'opponent')] })
        )
      )
      .mockResolvedValueOnce(jsonResponse(200, matchForAlice({ handCosts: [0], health: 29 })))
    await userEvent.click(screen.getByRole('button', { name: 'Play card, 1 mana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'End Turn' }))
    await screen.findByText('Health: 29')

    // THEN
    expect(topCards('Attack pile')).toEqual(['Played card, 1 mana'])
    expect(heap('Attack pile')).toHaveLength(2)
    expect(heap('Attack pile')[0]).toEqual(first)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-019.5-S3
// Given: alice's turn in a PvC match; in the end-turn response the computer
//        attacks with 10 cards
// When:  alice clicks "End Turn"
// Then:  "Attack pile" renders the last 8 of them
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_5_s3_given_computer_attacks_with_10_cards_when_click_end_turn_then_last_8_rendered',
  async () => {
    // GIVEN
    const costs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
    const events = costs.map((cost) => thrown('computer', cost, 'opponent'))
    await openMatch(matchForAlice(), matchForAlice({ events }))

    // WHEN
    await userEvent.click(screen.getByRole('button', { name: 'End Turn' }))

    // THEN
    await screen.findByRole('img', { name: 'Computer played card, 9 mana' })
    expect(heap('Attack pile').map(([label]) => label)).toEqual(
      costs.slice(2).map((cost) => `Computer played card, ${cost} mana`)
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-019.5-S4
// Given: alice has won the match m-1 with a card that lies on "Attack pile"
// When:  she clicks "Rematch" and the new match m-2 is shown
// Then:  both piles are empty
// ---------------------------------------------------------------------------
test(
  'test_game_fe_019_5_s4_given_won_match_with_card_on_pile_when_click_rematch_then_piles_empty',
  async () => {
    // GIVEN
    const won = { ...afterPlayingThreeOn('opponent'), status: 'FINISHED', winner_id: ALICE_ID }
    const tile = await openMatch(matchForAlice(), won)
    await userEvent.click(tile)
    await userEvent.click(screen.getByRole('button', { name: 'Attack for 3' }))
    await screen.findByText('You won')
    expect(heap('Attack pile')).toHaveLength(1)

    // WHEN
    global.fetch.mockResolvedValue(jsonResponse(200, { ...matchForAlice(), match_id: 'm-2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Rematch' }))
    await screen.findByText('Your turn')

    // THEN
    expect(heap('Attack pile')).toEqual([])
    expect(heap('Heal pile')).toEqual([])
  }
)
