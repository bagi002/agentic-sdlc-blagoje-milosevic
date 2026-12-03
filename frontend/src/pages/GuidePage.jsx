import { useId } from 'react'
import { Link } from 'react-router-dom'
import { getToken } from '../auth.js'
import Card, { CardBack } from '../components/Card.jsx'

// Mana costs of the 20 cards in every player's deck (kata rules).
const DECK = [0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8]

// One rule of the guide: a region named by its heading.
function Section({ title, children }) {
  const headingId = useId()
  return (
    <section className="guide__section" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {children}
    </section>
  )
}

function CardBacks({ count, label }) {
  return Array.from({ length: count }, (_, index) => <CardBack key={index} label={label} />)
}

// Rules guide (§5.4 GuidePage): a public, static page without API requests.
// The session is read only to choose the back link.
export default function GuidePage() {
  return (
    <main className="guide">
      {getToken() === null ? (
        <Link to="/login">Back to login</Link>
      ) : (
        <Link to="/menu">Back to main menu</Link>
      )}
      <h1>How to play</h1>
      <Section title="Goal">
        <p>Both players start with 30 health.</p>
        <p>Bring your opponent's health to 0 to win.</p>
      </Section>
      <Section title="Your deck">
        <p>Each player has a deck of 20 cards.</p>
        <p>A card's mana cost is also the damage it deals.</p>
        <ul aria-label="Deck of 20 cards">
          {DECK.map((manaCost, index) => (
            <li key={index}>
              <Card manaCost={manaCost} label={`Card, ${manaCost} mana`} />
            </li>
          ))}
        </ul>
      </Section>
      <Section title="The start">
        <CardBacks count={3} label="Starting card" />
        <p>Each player starts with 3 cards in hand and 0 mana slots.</p>
      </Section>
      <Section title="Each turn">
        <p>You get one more mana slot, up to 10.</p>
        <p>Your mana is refilled to your number of mana slots.</p>
        <CardBack label="Drawn card" />
        <p>You draw one card from your deck.</p>
      </Section>
      <Section title="Playing cards">
        <Card manaCost={3} label="Card, 3 mana" />
        <p>Play a card by paying its mana cost; it deals that much damage to your opponent.</p>
        <p>Play as many cards as your mana allows, then end your turn.</p>
      </Section>
      <Section title="Bleeding Out">
        <div className="guide__empty-deck" role="img" aria-label="Empty deck" />
        <p>If your deck is empty when you have to draw, you take 1 damage instead.</p>
      </Section>
      <Section title="Overload">
        <CardBacks count={5} label="Card in hand" />
        <CardBack label="Discarded card" />
        <p>If you already hold 5 cards, the card you draw is discarded.</p>
      </Section>
      <Section title="Dud">
        <Card manaCost={0} label="Card, 0 mana" />
        <p>A 0-mana card costs nothing and deals no damage.</p>
      </Section>
      <Section title="Winning">
        <p>When a player's health drops to 0 or below, the other player wins the match.</p>
      </Section>
      <Section title="Player vs Computer and Player vs Player">
        <p>
          <strong>Player vs Computer:</strong> the computer takes its turn right after you end
          yours and keeps playing the most expensive card it can afford until none is left.
        </p>
        <p>
          <strong>Player vs Player:</strong> create a match and share its match ID, or join a
          friend's match with its ID.
        </p>
      </Section>
    </main>
  )
}
