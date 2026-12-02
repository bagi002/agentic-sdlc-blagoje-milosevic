import { useState } from 'react'
import { getToken } from '../auth.js'

export default function MatchesPage() {
  const [mode, setMode] = useState('PvP')

  async function handleCreate(e) {
    e.preventDefault()
    await fetch('/api/matches', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify({ mode }),
    })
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
