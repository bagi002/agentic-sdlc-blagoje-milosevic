import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getToken } from '../auth.js'

export default function MatchesPage() {
  const navigate = useNavigate()
  const [mode, setMode] = useState('PvP')

  async function handleCreate(e) {
    e.preventDefault()
    const response = await fetch('/api/matches', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify({ mode }),
    })
    if (response.status === 201) {
      const data = await response.json()
      navigate(`/matches/${data.match_id}`)
    }
  }

  return (
    <form onSubmit={handleCreate}>
      <h1>Create a match</h1>
      <div>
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
      <div>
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
  )
}
