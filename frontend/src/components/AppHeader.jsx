import { useNavigate } from 'react-router-dom'
import { clearSession, getUsername } from '../auth.js'

// App Header (§5.4): shown above every authenticated page. Logout only
// forgets the session in the SPA; the JWT is not revoked on the server (R-02).
export default function AppHeader() {
  const navigate = useNavigate()

  function logout() {
    clearSession()
    navigate('/login', { replace: true })
  }

  return (
    <header className="app-header">
      <p>Signed in as {getUsername()}</p>
      <button type="button" className="button-secondary" onClick={logout}>
        Logout
      </button>
    </header>
  )
}
