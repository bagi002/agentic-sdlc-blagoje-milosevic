import { Link } from 'react-router-dom'
import { getToken } from '../auth.js'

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
    </main>
  )
}
