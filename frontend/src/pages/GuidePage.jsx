import { useId } from 'react'
import { Link } from 'react-router-dom'
import { getToken } from '../auth.js'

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
      <Section title="Goal" />
      <Section title="Your deck" />
      <Section title="The start" />
      <Section title="Each turn" />
      <Section title="Playing cards" />
      <Section title="Bleeding Out" />
      <Section title="Overload" />
      <Section title="Dud" />
      <Section title="Winning" />
      <Section title="Player vs Computer and Player vs Player" />
    </main>
  )
}
