import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getToken } from '../auth.js'

// While it is not the player's turn the view polls the match (12 Polling).
const POLL_INTERVAL_MS = 2000

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  }
}

// The card-play response carries no card values, so the played card is
// removed from the hand that is already on screen.
function loadMatch(id) {
  return fetch(`/api/matches/${id}`, { headers: authHeaders() }).then((response) =>
    response.json()
  )
}

function withPlayedCardRemoved(updated, me, cardIndex) {
  const hand = me.hand.filter((_, index) => index !== cardIndex)
  return {
    ...updated,
    players: updated.players.map((player) =>
      player.player_id === me.player_id ? { ...player, hand } : player
    ),
  }
}

// Match view (GAME-FE-004.1 card play; extended by GAME-STORY-011).
// The viewer's own player entry is the one that carries the hand (08 §8.1).
export default function MatchPage() {
  const { id } = useParams()
  const [match, setMatch] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    loadMatch(id).then(setMatch)
  }, [id])

  const me = match?.players.find((player) => Array.isArray(player.hand))
  const loaded = match !== null
  const isMyTurn = match?.active_player_id === me?.player_id

  useEffect(() => {
    if (!loaded || isMyTurn) return undefined
    const timer = setInterval(() => loadMatch(id).then(setMatch), POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [id, loaded, isMyTurn])

  if (!match) return <p>Loading match…</p>

  const opponent = match.players.find((player) => player !== me)

  async function playCard(cardIndex) {
    const response = await fetch(`/api/matches/${id}/cards`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ card_index: cardIndex }),
    })
    if (response.ok) {
      setError(null)
      setMatch(withPlayedCardRemoved(await response.json(), me, cardIndex))
    } else if (response.status === 422) {
      const cost = me.hand[cardIndex].mana_cost
      setError(`Card costs ${cost} mana but you only have ${me.mana}.`)
    }
  }

  // In PvC the returned state already contains the computer's turn (06 §6.4).
  async function endTurn() {
    const response = await fetch(`/api/matches/${id}/end-turn`, {
      method: 'POST',
      headers: authHeaders(),
    })
    if (response.ok) setMatch(await response.json())
  }

  return (
    <main>
      <h1>Match</h1>
      <p>{isMyTurn ? 'Your turn' : "Opponent's turn"}</p>
      <p>Health: {me.health}</p>
      <p>Mana: {me.mana}</p>
      <p>Mana slots: {me.mana_slots}</p>
      <p>Opponent health: {opponent.health}</p>
      <p>Opponent hand size: {opponent.hand_size}</p>
      {error && <p role="alert">{error}</p>}
      <ul aria-label="Your hand">
        {me.hand.map((card, index) => (
          <li key={index}>
            <button type="button" onClick={() => playCard(index)}>
              {card.mana_cost} mana
            </button>
          </li>
        ))}
      </ul>
      {isMyTurn && (
        <button type="button" onClick={endTurn}>
          End Turn
        </button>
      )}
    </main>
  )
}
