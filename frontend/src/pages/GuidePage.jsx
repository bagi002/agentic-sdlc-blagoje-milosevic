import { useId } from 'react'
import { Link } from 'react-router-dom'
import { getToken } from '../auth.js'
import { CardBack } from '../components/Card.jsx'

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
      <Section title="Your deck" />
      <Section title="The start">
        <CardBack label="Starting card" />
        <CardBack label="Starting card" />
        <CardBack label="Starting card" />
        <p>Each player starts with 3 cards in hand and 0 mana slots.</p>
      </Section>
      <Section title="Each turn">
        <p>You get one more mana slot, up to 10.</p>
        <p>Your mana is refilled to your number of mana slots.</p>
        <CardBack label="Drawn card" />
        <p>You draw one card from your deck.</p>
      </Section>
      <Section title="Playing cards" />
      <Section title="Bleeding Out" />
      <Section title="Overload" />
      <Section title="Dud" />
      <Section title="Winning" />
      <Section title="Player vs Computer and Player vs Player" />
    </main>
  )
}
