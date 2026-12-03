import { Link } from 'react-router-dom'
import { getUsername } from '../auth.js'
import { useLogout } from '../useLogout.js'

// App Header (§5.4): shown above every authenticated page.
export default function AppHeader() {
  const logout = useLogout()

  return (
    <header className="app-header">
      <Link to="/menu">Main menu</Link>
      <p>Signed in as {getUsername()}</p>
      <button type="button" className="button-secondary" onClick={logout}>
        Logout
      </button>
    </header>
  )
}
