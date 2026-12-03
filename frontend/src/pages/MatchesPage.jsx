import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { request } from '../api.js'

export default function MatchesPage() {
  const navigate = useNavigate()
  const [mode, setMode] = useState('PvP')

  async function handleCreate(e) {
    e.preventDefault()
    try {
      const data = await request('POST', '/matches', { mode })
      navigate(`/matches/${data.match_id}`)
    } catch {
      // Create errors are not shown on this page yet (unchanged behaviour).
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
