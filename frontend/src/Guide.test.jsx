import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import App from './App.jsx'
import { clearSession, getToken, setSession } from './auth.js'
import Card, { CardBack } from './components/Card.jsx'
import { expectGuideMotionOff, readSource, reducedMotionBlock } from './test-stylesheet.js'

// GAME-STORY-016 (Rules Guide), verified as App-level integration tests:
// <App> in a MemoryRouter, fetch replaced by a spy that must not be called.

const TOKEN = 'header.payload.signature'

// The sections of the guide in reading order.
const SECTIONS = [
  'Goal',
  'Your deck',
  'The start',
  'Each turn',
  'Playing cards',
  'Bleeding Out',
  'Overload',
  'Dud',
  'Winning',
  'Player vs Computer and Player vs Player',
]

const KATA_MANA_COSTS = [0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8]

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

function section(name) {
  return screen.getByRole('region', { name })
}

function expectSectionsInOrder(regions) {
  expect(regions).toHaveLength(SECTIONS.length)
  SECTIONS.forEach((name, index) => {
    expect(regions[index]).toHaveAccessibleName(name)
    expect(within(regions[index]).getByRole('heading', { level: 2, name })).toBeInTheDocument()
  })
}

function expectKataDeckTiles(deck) {
  const tiles = within(deck).getAllByRole('img')
  expect(tiles.map((tile) => tile.getAttribute('aria-label'))).toEqual(
    KATA_MANA_COSTS.map((cost) => `Card, ${cost} mana`)
  )
  KATA_MANA_COSTS.forEach((cost, index) => {
    expect(tiles[index]).toHaveTextContent(`${cost} damage`)
  })
}

function expectSpecialRulesExplained() {
  const bleedingOut = section('Bleeding Out')
  expect(bleedingOut).toHaveTextContent(
    'If your deck is empty when you have to draw, you take 1 damage instead.'
  )
  expect(within(bleedingOut).getAllByRole('img', { name: 'Empty deck' })).toHaveLength(1)

  const overload = section('Overload')
  expect(overload).toHaveTextContent(
    'If you already hold 5 cards, the card you draw is discarded.'
  )
  expect(within(overload).getAllByRole('img', { name: 'Card in hand' })).toHaveLength(5)
  expect(within(overload).getAllByRole('img', { name: 'Discarded card' })).toHaveLength(1)

  const dud = section('Dud')
  expect(dud).toHaveTextContent('A 0-mana card costs nothing and does nothing.')
  expect(within(dud).getByRole('img', { name: 'Card, 0 mana' })).toHaveTextContent('0 damage')
}

beforeEach(() => {
  clearSession()
  global.fetch = vi.fn()
})

afterEach(() => {
  delete window.matchMedia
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

// ---------------------------------------------------------------------------
// GAME-FE-016.1-S3
// Given: the visitor is on /login
// When:  the visitor clicks the link "Guide"
// Then:  the heading "How to play" is shown; the links "Register" and "Guide"
//        are both present on the login page before the click
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_1_s3_given_visitor_on_login_when_click_guide_then_guide_shown',
  async () => {
    // GIVEN
    renderApp('/login')
    expect(screen.getByRole('link', { name: 'Register' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Guide' })).toBeInTheDocument()

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Guide' }))

    // THEN
    expect(screen.getByRole('heading', { name: 'How to play' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.2-S1
// Given: <App> is rendered at /guide
// When:  the regions of the page are queried by role
// Then:  the ten regions are present in the order of SECTIONS, each with an
//        <h2> of the same name
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_2_s1_given_guide_when_regions_queried_then_ten_sections_in_order_with_headings',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN
    const regions = screen.getAllByRole('region')

    // THEN
    expectSectionsInOrder(regions)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.2-S2
// Given: <App> is rendered at /guide
// When:  the sections "Goal", "The start" and "Each turn" are read
// Then:  each contains its sentences with the numbers of the kata; "The start"
//        has exactly 3 images "Starting card" and "Each turn" one image "Drawn
//        card"
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_2_s2_given_guide_when_goal_start_and_turn_read_then_kata_numbers_and_card_backs_shown',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN
    const goal = section('Goal')
    const start = section('The start')
    const turn = section('Each turn')

    // THEN
    expect(goal).toHaveTextContent('Both players start with 30 health.')
    expect(goal).toHaveTextContent("Bring your opponent's health to 0 to win.")
    expect(start).toHaveTextContent(
      'Each player starts with 3 random cards in hand and 0 mana slots.'
    )
    expect(within(start).getAllByRole('img', { name: 'Starting card' })).toHaveLength(3)
    expect(turn).toHaveTextContent('You get one more mana slot, up to 10.')
    expect(turn).toHaveTextContent('You gain 3 mana, but never more than your number of mana slots. Unspent mana is kept.')
    expect(turn).toHaveTextContent('You draw one random card from your deck.')
    expect(within(turn).getAllByRole('img', { name: 'Drawn card' })).toHaveLength(1)
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.2-S3
// Given: <App> is rendered at /guide
// When:  the list "Deck of 20 cards" is read
// Then:  it has 20 list items whose images are named "Card, <N> mana" with the
//        kata's mana costs in order; the section contains its two sentences
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_2_s3_given_guide_when_deck_list_read_then_20_kata_mana_costs_in_order',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN
    const deck = screen.getByRole('list', { name: 'Deck of 20 cards' })

    // THEN
    expect(within(deck).getAllByRole('listitem')).toHaveLength(20)
    expectKataDeckTiles(deck)
    expect(section('Your deck')).toHaveTextContent('Each player has a deck of 20 cards.')
    expect(section('Your deck')).toHaveTextContent(
      "A card's mana cost is also the damage it deals or the health it restores."
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.2-S4
// Given: <App> is rendered at /guide
// When:  the sections "Playing cards" and "Winning" are read
// Then:  "Playing cards" contains its two sentences and the image "Card, 3
//        mana" containing "3 damage"; "Winning" contains its sentence
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_2_s4_given_guide_when_playing_and_winning_read_then_rules_and_3_mana_card_shown',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN
    const playing = section('Playing cards')
    const winning = section('Winning')

    // THEN
    expect(playing).toHaveTextContent(
      "Pay a card's mana cost to attack your opponent for that much damage or to heal yourself by that much, up to 30 health."
    )
    expect(playing).toHaveTextContent(
      'Play as many cards as your mana allows, then end your turn.'
    )
    expect(within(playing).getByRole('img', { name: 'Card, 3 mana' })).toHaveTextContent(
      '3 damage'
    )
    expect(winning).toHaveTextContent(
      "When a player's health drops to 0 or below, the other player wins the match."
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.2-S5
// Given: <App> is rendered at /guide
// When:  the sections "Bleeding Out", "Overload" and "Dud" are read
// Then:  each contains its sentence; "Bleeding Out" has one image "Empty
//        deck", "Overload" exactly 5 images "Card in hand" and 1 "Discarded
//        card", "Dud" one image "Card, 0 mana" containing "0 damage"; no
//        element in the guide is a button
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_2_s5_given_guide_when_special_rules_read_then_sentences_and_illustrations_shown_without_buttons',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN / THEN
    expectSpecialRulesExplained()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.2-S6
// Given: <App> is rendered at /guide
// When:  the section "Player vs Computer and Player vs Player" is read
// Then:  it contains the sentence about each game mode
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_2_s6_given_guide_when_game_modes_read_then_both_modes_described',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN
    const modes = section('Player vs Computer and Player vs Player')

    // THEN
    expect(modes).toHaveTextContent(
      'Player vs Computer: the computer takes its turn right after you end yours and uses as much mana as it can. It heals itself only when it has 6 health or less and cannot win at once.'
    )
    expect(modes).toHaveTextContent(
      "Player vs Player: create a match and share its match ID, or join a friend's match with its ID."
    )
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-016.3-S3
// Given: <App> is rendered at /guide
// When:  the image "Card, 3 mana" in "Playing cards" and the image "Drawn card"
//        in "Each turn" are inspected
// Then:  they are rendered exactly as the shared Card (showing "3 damage") and
//        the shared CardBack (showing no mana value)
// ---------------------------------------------------------------------------
test(
  'test_game_fe_016_3_s3_given_guide_when_illustrations_inspected_then_shared_card_and_card_back_tiles',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN
    const card = within(section('Playing cards')).getByRole('img', { name: 'Card, 3 mana' })
    const drawnCard = within(section('Each turn')).getByRole('img', { name: 'Drawn card' })

    // THEN
    const shared = render(
      <>
        <Card manaCost={3} label="Card, 3 mana" />
        <CardBack label="Drawn card" />
      </>
    ).container
    expect(card.outerHTML).toBe(shared.children[0].outerHTML)
    expect(card).toHaveTextContent('3 damage')
    expect(drawnCard.outerHTML).toBe(shared.children[1].outerHTML)
    expect(drawnCard).toBeEmptyDOMElement()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-016-S1
// Given: the SPA holds no session and the visitor is on /login
// When:  the visitor clicks the link "Guide"
// Then:  the current route is /guide and the heading "How to play" is shown;
//        the ten regions are shown in order (QS-U10); fetch was not called;
//        the link "Back to login" is shown
// ---------------------------------------------------------------------------
test(
  'test_game_story_016_s1_given_no_session_on_login_when_click_guide_then_all_sections_shown_without_request',
  async () => {
    // GIVEN
    clearSession()
    renderApp('/login')

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Guide' }))

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/guide')
    expect(screen.getByRole('heading', { name: 'How to play' })).toBeInTheDocument()
    expectSectionsInOrder(screen.getAllByRole('region'))
    expect(global.fetch).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Back to login' })).toBeInTheDocument()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-016-S2
// Given: the visitor is on /guide
// When:  the visitor reads the section "Your deck"
// Then:  the list "Deck of 20 cards" contains exactly 20 images, named "Card,
//        <N> mana" with the kata's mana costs in order; each tile shows its
//        damage on the face
// ---------------------------------------------------------------------------
test(
  'test_game_story_016_s2_given_visitor_on_guide_when_deck_section_read_then_20_card_tiles_with_damage_shown',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN
    const deck = within(section('Your deck')).getByRole('list', { name: 'Deck of 20 cards' })

    // THEN
    expectKataDeckTiles(deck)
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-016-S3
// Given: alice is signed in and on /menu
// When:  alice clicks the menu link "Guide", then the link "Back to main menu"
// Then:  after the first click the heading "How to play" is shown, without a
//        "Logout" button and without a fetch call; after the second click the
//        route is /menu and the heading "Main menu" is shown; the session is
//        unchanged
// ---------------------------------------------------------------------------
test(
  'test_game_story_016_s3_given_alice_on_menu_when_open_guide_and_go_back_then_menu_shown_and_session_unchanged',
  async () => {
    // GIVEN
    setSession(TOKEN, 'alice')
    renderApp('/menu')

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Guide' }))

    // THEN
    expect(screen.getByRole('heading', { name: 'How to play' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()

    // WHEN
    await userEvent.click(screen.getByRole('link', { name: 'Back to main menu' }))

    // THEN
    expect(screen.getByTestId('current-path')).toHaveTextContent('/menu')
    expect(screen.getByRole('heading', { name: 'Main menu' })).toBeInTheDocument()
    expect(getToken()).toBe(TOKEN)
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-016-S4
// Given: the visitor is on /guide
// When:  the visitor reads the sections "Bleeding Out", "Overload" and "Dud"
// Then:  each contains its sentence and its illustrations: "Empty deck"; five
//        "Card in hand" and one "Discarded card"; "Card, 0 mana" showing
//        "0 damage"
// ---------------------------------------------------------------------------
test(
  'test_game_story_016_s4_given_visitor_on_guide_when_special_rules_read_then_explained_with_illustrations',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN / THEN
    expectSpecialRulesExplained()
  }
)

// ---------------------------------------------------------------------------
// GAME-STORY-016-S5
// Given: window.matchMedia('(prefers-reduced-motion: reduce)') matches
// When:  the visitor opens /guide
// Then:  the same headings, regions, texts and images as in GAME-STORY-016-S1
//        and S2 are shown (QS-U8); the stylesheet's reduced-motion block
//        switches animation and transition off for .guide and its card tiles
// ---------------------------------------------------------------------------
test(
  'test_game_story_016_s5_given_reduced_motion_when_open_guide_then_same_content_and_animation_off',
  () => {
    // GIVEN
    window.matchMedia = vi.fn((query) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))

    // WHEN
    renderApp('/guide')

    // THEN
    expect(screen.getByRole('heading', { name: 'How to play' })).toBeInTheDocument()
    expectSectionsInOrder(screen.getAllByRole('region'))
    expectKataDeckTiles(screen.getByRole('list', { name: 'Deck of 20 cards' }))
    expectGuideMotionOff(reducedMotionBlock(readSource('./styles.css')))
  }
)

// ---------------------------------------------------------------------------
// GAME-FE-018.3-S1
// Given: <App> is rendered at /guide
// When:  the sections "The start" and "Each turn" are read
// Then:  both say that the cards are random
// ---------------------------------------------------------------------------
test(
  'test_game_fe_018_3_s1_given_guide_when_read_start_and_turn_then_cards_are_random',
  () => {
    // GIVEN
    renderApp('/guide')

    // WHEN
    const start = section('The start')
    const turn = section('Each turn')

    // THEN
    expect(start).toHaveTextContent(
      'Each player starts with 3 random cards in hand and 0 mana slots.'
    )
    expect(turn).toHaveTextContent('You draw one random card from your deck.')
  }
)
