import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { request } from '../api.js'
import ErrorMessage from '../components/ErrorMessage.jsx'

export default function MatchesPage() {
  const navigate = useNavigate()
  const [mode, setMode] = useState('PvP')
  const [matchId, setMatchId] = useState('')
  const [error, setError] = useState(null)

  async function handleCreate(e) {
    e.preventDefault()
    try {
      const data = await request('POST', '/matches', { mode })
      navigate(`/matches/${data.match_id}`)
    } catch {
      // Create errors are not shown on this page yet (unchanged behaviour).
    }
  }

  async function handleJoin(e) {
    e.preventDefault()
    const id = matchId.trim()
    if (id === '') {
      setError('Match ID is required')
      return
    }
    try {
      await request('POST', `/matches/${id}/join`)
      navigate(`/matches/${id}`)
    } catch (err) {
      // The API client maps the error code to a readable message (§8.6).
      setError(err.message)
    }
  }

  return (
    <main className="page">
      <form className="panel" onSubmit={handleCreate}>
        <h1>Create a match</h1>
        <div className="choice">
          <input
            id="mode-pvp"
            type="radio"
            name="mode"
            value="PvP"
            checked={mode === 'PvP'}
            onChange={() => setMode('PvP')}
          />
          <label htmlFor="mode-pvp">Player vs Player</label>
        </div>
        <div className="choice">
          <input
            id="mode-pvc"
            type="radio"
            name="mode"
            value="PvC"
            checked={mode === 'PvC'}
            onChange={() => setMode('PvC')}
          />
          <label htmlFor="mode-pvc">Player vs Computer</label>
        </div>
        <button type="submit">Create</button>
      </form>
      <form className="panel" onSubmit={handleJoin}>
        <h2>Join a match</h2>
        <div>
          <label htmlFor="join-match-id">Match ID</label>
          <input
            id="join-match-id"
            type="text"
            value={matchId}
            onChange={(e) => setMatchId(e.target.value)}
          />
        </div>
        <button type="submit">Join</button>
        <ErrorMessage message={error} />
      </form>
    </main>
  )
}
