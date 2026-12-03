import { getUsername } from '../auth.js'

// App Header (§5.4): shown above every authenticated page.
export default function AppHeader() {
  return (
    <header>
      <p>Signed in as {getUsername()}</p>
      <button type="button">Logout</button>
    </header>
  )
}
