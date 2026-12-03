import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { request } from '../api.js'
import { clearSession } from '../auth.js'
import ErrorMessage from '../components/ErrorMessage.jsx'

// Main menu (§5.4 MenuPage): the player's starting point after login.
export default function MenuPage() {
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  async function playVsComputer() {
    setCreating(true)
    setError('')
    try {
      const match = await request('POST', '/matches', { mode: 'PvC' })
      navigate(`/matches/${match.match_id}`)
    } catch (apiError) {
      setError(apiError.message)
      setCreating(false)
    }
  }

  function logOut() {
    clearSession()
    navigate('/login', { replace: true })
  }

  return (
    <main className="page menu">
      <p className="menu__game-title">Trading Card Game</p>
      <h1>Main menu</h1>
      <div className="menu__entries">
        <button
          type="button"
          className="menu__entry"
          disabled={creating}
          onClick={playVsComputer}
        >
          Play vs Computer
        </button>
        <Link to="/matches" className="menu__entry">
          Play vs Player
        </Link>
        <Link to="/guide" className="menu__entry">
          Guide
        </Link>
        <button type="button" className="menu__entry button-secondary" onClick={logOut}>
          Log out
        </button>
      </div>
      <ErrorMessage message={error} />
    </main>
  )
}
