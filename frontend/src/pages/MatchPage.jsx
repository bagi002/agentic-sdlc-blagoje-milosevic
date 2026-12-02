import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getToken } from '../auth.js'

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  }
}

// Match view (GAME-FE-004.1 card play; extended by GAME-STORY-011).
// The viewer's own player entry is the one that carries the hand (08 §8.1).
export default function MatchPage() {
  const { id } = useParams()
  const [match, setMatch] = useState(null)

  useEffect(() => {
    fetch(`/api/matches/${id}`, { headers: authHeaders() })
      .then((response) => response.json())
      .then(setMatch)
  }, [id])

  if (!match) return <p>Loading match…</p>

  const me = match.players.find((player) => Array.isArray(player.hand))

  async function playCard(cardIndex) {
    await fetch(`/api/matches/${id}/cards`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ card_index: cardIndex }),
    })
  }

  return (
    <main>
      <h1>Match</h1>
      <ul aria-label="Your hand">
        {me.hand.map((card, index) => (
          <li key={index}>
            <button type="button" onClick={() => playCard(index)}>
              {card.mana_cost} mana
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}
