import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { request } from '../api.js'
import Card, { CardBack } from '../components/Card.jsx'
import ErrorMessage from '../components/ErrorMessage.jsx'
import GameBoard from '../components/GameBoard.jsx'
import OpponentHand from '../components/OpponentHand.jsx'
import PlayerHand from '../components/PlayerHand.jsx'
import { HealthBar, ManaBar } from '../components/StatBar.jsx'

// While it is not the player's turn the view polls the match (12 Polling).
const POLL_INTERVAL_MS = 2000

function loadMatch(id) {
  return request('GET', `/matches/${id}`)
}

// Event log line per domain event (§8.6 Domain events in the UI); the
// player never sees a raw event type name (QS-U5).
function describeEvent(event, viewerId, mode) {
  const actor = (playerId) => {
    if (playerId === viewerId) return 'You'
    return mode === 'PvC' ? 'Computer' : 'Opponent'
  }
  switch (event.type) {
    case 'CardPlayed':
      if (event.mana_cost === 0) {
        return `${actor(event.player_id)} played a Dud: 0-mana card dealt no damage`
      }
      return `${actor(event.player_id)} played a ${event.mana_cost}-mana card`
    case 'PlayerDamaged':
      return `${actor(event.player_id)} took ${event.damage} damage`
    case 'BleedingOut':
      return `Bleeding Out: ${actor(event.player_id)} took 1 damage from an empty deck`
    case 'CardDiscarded':
      return `Overload: ${actor(event.player_id)} discarded the drawn card`
    case 'TurnEnded':
      return `${actor(event.player_id)} ended the turn`
    case 'GameWon':
      return `${actor(event.winner_id)} won the match`
    default:
      return null
  }
}

// Damage a player took in the latest response; the match state is replaced
// by every response, so the indicator lasts until the next one (§8.6).
// Bleeding Out always costs exactly 1 health (empty deck).
function damageTaken(events = [], playerId) {
  return events
    .filter((event) => event.player_id === playerId)
    .reduce((total, event) => {
      if (event.type === 'PlayerDamaged') return total + event.damage
      if (event.type === 'BleedingOut') return total + 1
      return total
    }, 0)
}

// Cards shown in the play area for the latest response; the next response
// replaces them (§8.6 Game board and animations).
function playAreaCards(events = [], viewerId, mode) {
  const opponent = mode === 'PvC' ? 'Computer' : 'Opponent'
  let revealOrder = 0
  return events
    .filter(
      (event) =>
        event.type === 'CardPlayed' ||
        (event.type === 'CardDiscarded' && event.player_id === viewerId)
    )
    .map((event) => {
      // Overload: the drawn card is shown briefly face down, then fades.
      if (event.type === 'CardDiscarded') {
        return { faceDown: true, label: 'Discarded card', className: 'card--discarded' }
      }
      if (event.player_id === viewerId) {
        return {
          manaCost: event.mana_cost,
          label: `Played card, ${event.mana_cost} mana`,
          className: 'card--played',
        }
      }
      // The opponent's cards are revealed one after another (CSS delay).
      return {
        manaCost: event.mana_cost,
        label: `${opponent} played card, ${event.mana_cost} mana`,
        className: 'card--revealed',
        style: { '--reveal-order': revealOrder++ },
      }
    })
}

// Match view (GAME-FE-004.1 card play; extended by GAME-STORY-011).
// The viewer's own player entry is the one that carries the hand (08 §8.1).
export default function MatchPage() {
  const { id } = useParams()
  const [match, setMatch] = useState(null)
  const [error, setError] = useState(null)
  const [eventLog, setEventLog] = useState([])
  const [cardDrawn, setCardDrawn] = useState(false)
  const handSize = useRef(null)

  // Applies a match state from the API; a hand that grew compared with the
  // previous state marks its newest tile as drawn (§8.6).
  function applyMatch(updated) {
    const size = updated.players.find((player) => Array.isArray(player.hand)).hand.length
    setCardDrawn(handSize.current !== null && size > handSize.current)
    handSize.current = size
    setMatch(updated)
  }

  useEffect(() => {
    loadMatch(id).then(applyMatch, (apiError) => setError(apiError.message))
  }, [id])

  const me = match?.players.find((player) => Array.isArray(player.hand))
  const loaded = match !== null
  const isMyTurn = match?.active_player_id === me?.player_id
  const finished = match?.status === 'FINISHED'

  useEffect(() => {
    // A finished match never changes again, so polling stops (QS-U4).
    if (!loaded || isMyTurn || finished) return undefined
    const timer = setInterval(() => loadMatch(id).then(applyMatch, () => {}), POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [id, loaded, isMyTurn, finished])

  // A failed initial load replaces the loading text, so the page never hangs.
  if (!match) {
    return (
      <main className="match-page">
        {error ? <ErrorMessage message={error} /> : <p>Loading match…</p>}
      </main>
    )
  }

  const opponent = match.players.find((player) => player !== me)

  // Appends the events of an action response to the page-state log.
  function logEvents(updated) {
    const lines = updated.events
      .map((event) => describeEvent(event, me.player_id, updated.mode))
      .filter((line) => line !== null)
    setEventLog((log) => [...log, ...lines])
  }

  async function playCard(cardIndex) {
    try {
      const updated = await request('POST', `/matches/${id}/cards`, { card_index: cardIndex })
      setError(null)
      // The hand returned by the API replaces the hand on screen (TD-07).
      applyMatch(updated)
      logEvents(updated)
    } catch (apiError) {
      // The 422 message uses the mana values on screen (GAME-FE-004.1-S3).
      if (apiError.status === 422) {
        const cost = me.hand[cardIndex].mana_cost
        setError(`Card costs ${cost} mana but you only have ${me.mana}.`)
      } else {
        // Every other error shows the API client's readable message (§8.6).
        setError(apiError.message)
      }
    }
  }

  // In PvC the returned state already contains the computer's turn (06 §6.4).
  async function endTurn() {
    try {
      const updated = await request('POST', `/matches/${id}/end-turn`)
      setError(null)
      applyMatch(updated)
      logEvents(updated)
    } catch (apiError) {
      setError(apiError.message)
    }
  }

  return (
    <main className="match-page">
      <h1>Match</h1>
      <GameBoard
        opponentArea={
          <>
            <div className="board__stats">
              <HealthBar
                label="Opponent health"
                text={`Opponent health: ${opponent.health}`}
                health={opponent.health}
                damage={damageTaken(match.events, opponent.player_id)}
              />
              <p className="board__hand-size">Opponent hand size: {opponent.hand_size}</p>
            </div>
            <OpponentHand handSize={opponent.hand_size} />
          </>
        }
        playArea={
          <>
            {finished ? (
              <p role="status" className="banner banner--game-over">
                {match.winner_id === me.player_id ? 'You won' : 'You lost'}
              </p>
            ) : (
              <p className={`banner ${isMyTurn ? 'banner--your-turn' : 'banner--waiting'}`}>
                {isMyTurn ? 'Your turn' : "Opponent's turn"}
              </p>
            )}
            <div className="play-area__cards">
              {playAreaCards(match.events, me.player_id, match.mode).map((card, index) =>
                card.faceDown ? (
                  <CardBack key={index} label={card.label} className={card.className} />
                ) : (
                  <Card
                    key={index}
                    manaCost={card.manaCost}
                    label={card.label}
                    className={card.className}
                    style={card.style}
                  />
                )
              )}
            </div>
            <ErrorMessage message={error} />
          </>
        }
        yourArea={
          <>
            <PlayerHand
              hand={me.hand}
              disabled={finished || !isMyTurn}
              onPlay={playCard}
              cardDrawn={cardDrawn}
            />
            <div className="board__stats board__stats--you">
              <HealthBar
                label="Your health"
                text={`Health: ${me.health}`}
                health={me.health}
                damage={damageTaken(match.events, me.player_id)}
              />
              <ManaBar mana={me.mana} manaSlots={me.mana_slots} />
              {(isMyTurn || finished) && (
                <button type="button" className="end-turn" onClick={endTurn} disabled={finished}>
                  End Turn
                </button>
              )}
            </div>
          </>
        }
        aside={
          <aside className="event-log">
            <h2>Event log</h2>
            <ol aria-label="Event log">
              {eventLog.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ol>
          </aside>
        }
      />
    </main>
  )
}
