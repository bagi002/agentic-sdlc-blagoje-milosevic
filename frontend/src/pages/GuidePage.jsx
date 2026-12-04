import { useId } from 'react'
import { Link } from 'react-router-dom'
import { getToken } from '../auth.js'
import Card, { CardBack } from '../components/Card.jsx'

// Mana costs of the 20 cards in every player's deck (kata rules).
const DECK = [0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8]
const DEAL_INTERVAL_MS = 50

// One rule of the guide: a region named by its heading.
function Section({ title, variant, children }) {
  const headingId = useId()
  return (
    <section
      className={`guide__section guide__section--${variant}`}
      aria-labelledby={headingId}
    >
      <h2 id={headingId}>{title}</h2>
      {children}
    </section>
  )
}

function CardBacks({ count, label }) {
  return Array.from({ length: count }, (_, index) => <CardBack key={index} label={label} />)
}

// The elements below only decorate the sentence next to them, so they are
// hidden from assistive technology.

function Gem({ children }) {
  return (
    <span className="card__gem guide__gem" aria-hidden="true">
      {children}
    </span>
  )
}

function Hit({ damage }) {
  return (
    <span className="guide__hit" aria-hidden="true">
      −{damage}
    </span>
  )
}

function Arrow() {
  return (
    <span className="guide__arrow" aria-hidden="true">
      →
    </span>
  )
}

// Two players facing each other; the computer is drawn as a screen.
const PERSON = 'M12 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM3 21a9 7.5 0 0 1 18 0z'
const COMPUTER = 'M2 4h20v13h-8v2h4v2H6v-2h4v-2H2zM6 8v3h3V8zM15 8v3h3V8z'

function Opponents({ left, right }) {
  return (
    <div className="guide__picture" aria-hidden="true">
      <svg className="guide__player" viewBox="0 0 24 24">
        <path d={left} />
      </svg>
      vs
      <svg className="guide__player" viewBox="0 0 24 24">
        <path d={right} fillRule="evenodd" />
      </svg>
    </div>
  )
}

// The health bars of both players, as on the board.
function Duel({ you, opponent }) {
  return (
    <div className="guide__duel" aria-hidden="true">
      {[
        ['You', you],
        ['Opponent', opponent],
      ].map(([player, health]) => (
        <div key={player} className="bar bar--health">
          <div className="bar__fill" style={{ width: `${(health * 100) / 30}%` }} />
          <span className="bar__text">
            {player}: {health}
          </span>
        </div>
      ))}
    </div>
  )
}

// Rules guide (§5.4 GuidePage): a public, static page without API requests.
// The session is read only to choose the back link.
export default function GuidePage() {
  return (
    <main className="guide">
      {getToken() === null ? (
        <Link to="/login" className="guide__back">
          Back to login
        </Link>
      ) : (
        <Link to="/menu" className="guide__back">
          Back to main menu
        </Link>
      )}
      <h1>How to play</h1>

      <Section title="Goal" variant="wide">
        <Duel you={30} opponent={30} />
        <p>Both players start with 30 health.</p>
        <p>Bring your opponent's health to 0 to win.</p>
      </Section>

      <Section title="Your deck" variant="table">
        <p>Each player has a deck of 20 cards.</p>
        <p>A card's mana cost is also the damage it deals or the health it restores.</p>
        <ul className="guide__deck" aria-label="Deck of 20 cards">
          {DECK.map((manaCost, index) => (
            <li key={index}>
              <Card
                manaCost={manaCost}
                label={`Card, ${manaCost} mana`}
                style={{ animationDelay: `${index * DEAL_INTERVAL_MS}ms` }}
              />
            </li>
          ))}
        </ul>
      </Section>

      <Section title="The start" variant="third">
        <div className="guide__picture guide__picture--fan">
          <CardBacks count={3} label="Starting card" />
        </div>
        <p>Each player starts with 3 random cards in hand and 0 mana slots.</p>
        <p>A random player takes the first turn.</p>
      </Section>

      <Section title="Each turn" variant="two-thirds">
        <ol className="guide__steps">
          <li>
            <div className="guide__picture">
              <Gem>+1</Gem>
            </div>
            <p>You get one more mana slot, up to 10.</p>
          </li>
          <li>
            <div className="guide__picture">
              <Gem />
              <Gem />
              <Gem />
            </div>
            <p>
              You gain 3 mana, but never more than your number of mana slots. Unspent mana is kept.
            </p>
          </li>
          <li>
            <div className="guide__picture">
              <CardBack label="Drawn card" />
            </div>
            <p>You draw one random card from your deck.</p>
          </li>
        </ol>
      </Section>

      <Section title="Playing cards" variant="table">
        <div className="guide__picture">
          <Gem />
          <Gem />
          <Gem />
          <Arrow />
          <Card manaCost={3} label="Card, 3 mana" />
          <Arrow />
          <Hit damage={3} />
        </div>
        <p>
          Pay a card's mana cost to attack your opponent for that much damage or to heal yourself by
          that much, up to 30 health.
        </p>
        <p>
          Throw the card onto the Attack pile or the Heal pile, or click the card and then a pile.
        </p>
        <p>Play as many cards as your mana allows, then end your turn.</p>
      </Section>

      <Section title="Bleeding Out" variant="quarter">
        <div className="guide__picture">
          <div className="guide__empty-deck" role="img" aria-label="Empty deck" />
          <Hit damage={1} />
        </div>
        <p>If your deck is empty when you have to draw, you take 1 damage instead.</p>
      </Section>

      <Section title="Overload" variant="half">
        <div className="guide__picture guide__picture--fan">
          <CardBacks count={5} label="Card in hand" />
          <CardBack label="Discarded card" className="guide__discarded" />
        </div>
        <p>If you already hold 5 cards, the card you draw is discarded.</p>
      </Section>

      <Section title="Dud" variant="quarter">
        <div className="guide__picture">
          <Card manaCost={0} label="Card, 0 mana" />
        </div>
        <p>A 0-mana card costs nothing and does nothing.</p>
      </Section>

      <Section title="Winning" variant="wide">
        <Duel you={12} opponent={0} />
        <p>When a player's health drops to 0 or below, the other player wins the match.</p>
      </Section>

      <Section title="Player vs Computer and Player vs Player" variant="modes">
        <div>
          <Opponents left={PERSON} right={COMPUTER} />
          <p>
            <strong>Player vs Computer:</strong> the computer takes its turn right after you end
            yours and uses as much mana as it can. It heals itself only when it has 6 health or less
            and cannot win at once.
          </p>
        </div>
        <div>
          <Opponents left={PERSON} right={PERSON} />
          <p>
            <strong>Player vs Player:</strong> create a match and share its match ID, or join a
            friend's match with its ID.
          </p>
        </div>
      </Section>
    </main>
  )
}
