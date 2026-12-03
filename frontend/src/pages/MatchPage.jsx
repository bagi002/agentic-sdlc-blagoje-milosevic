import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { request } from '../api.js'

// While it is not the player's turn the view polls the match (12 Polling).
const POLL_INTERVAL_MS = 2000

function loadMatch(id) {
  return request('GET', `/matches/${id}`)
}

// The card-play response carries no card values, so the played card is
// removed from the hand that is already on screen.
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
    loadMatch(id).then(setMatch, () => {})
  }, [id])

  const me = match?.players.find((player) => Array.isArray(player.hand))
  const loaded = match !== null
  const isMyTurn = match?.active_player_id === me?.player_id
  const finished = match?.status === 'FINISHED'

  useEffect(() => {
    // A finished match never changes again, so polling stops (QS-U4).
    if (!loaded || isMyTurn || finished) return undefined
    const timer = setInterval(() => loadMatch(id).then(setMatch, () => {}), POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [id, loaded, isMyTurn, finished])

  if (!match) return <p>Loading match…</p>

  const opponent = match.players.find((player) => player !== me)

  async function playCard(cardIndex) {
    try {
      const updated = await request('POST', `/matches/${id}/cards`, { card_index: cardIndex })
      setError(null)
      setMatch(withPlayedCardRemoved(updated, me, cardIndex))
    } catch (apiError) {
      // The 422 message uses the mana values on screen (GAME-FE-004.1-S3).
      if (apiError.status === 422) {
        const cost = me.hand[cardIndex].mana_cost
        setError(`Card costs ${cost} mana but you only have ${me.mana}.`)
      }
    }
  }

  // In PvC the returned state already contains the computer's turn (06 §6.4).
  async function endTurn() {
    try {
      setMatch(await request('POST', `/matches/${id}/end-turn`))
    } catch {
      // End-turn errors are not shown yet (unchanged behaviour).
    }
  }

  return (
    <main>
      <h1>Match</h1>
      {finished ? (
        <p role="status">{match.winner_id === me.player_id ? 'You won' : 'You lost'}</p>
      ) : (
        <p>{isMyTurn ? 'Your turn' : "Opponent's turn"}</p>
      )}
      <p>Health: {me.health}</p>
      <p>Mana: {me.mana}</p>
      <p>Mana slots: {me.mana_slots}</p>
      <p>Opponent health: {opponent.health}</p>
      <p>Opponent hand size: {opponent.hand_size}</p>
      {error && <p role="alert">{error}</p>}
      <ul aria-label="Your hand">
        {me.hand.map((card, index) => (
          <li key={index}>
            <button type="button" onClick={() => playCard(index)} disabled={finished}>
              {card.mana_cost} mana
            </button>
          </li>
        ))}
      </ul>
      {(isMyTurn || finished) && (
        <button type="button" onClick={endTurn} disabled={finished}>
          End Turn
        </button>
      )}
      <ol aria-label="Event log"></ol>
    </main>
  )
}
