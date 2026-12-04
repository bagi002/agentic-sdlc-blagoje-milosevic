import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { request } from '../api.js'
import Card, { CardBack } from '../components/Card.jsx'
import CardPile from '../components/CardPile.jsx'
import ErrorMessage from '../components/ErrorMessage.jsx'
import GameBoard from '../components/GameBoard.jsx'
import GameOverActions from '../components/GameOverActions.jsx'
import MatchInvite from '../components/MatchInvite.jsx'
import OpponentHand from '../components/OpponentHand.jsx'
import PlayerHand from '../components/PlayerHand.jsx'
import { HealthBar, ManaBar } from '../components/StatBar.jsx'
import useCardDrag from '../useCardDrag.js'

// While the player cannot act (opponent's turn or waiting for an opponent) the
// view polls the match (12 Polling).
const POLL_INTERVAL_MS = 2000

// A finished match is polled less often, only for the opponent's rematch.
const REMATCH_POLL_INTERVAL_MS = 5000

function loadMatch(id) {
  return request('GET', `/matches/${id}`)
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

// Health a player restored in the latest response (§8.6).
function healthRestored(events = [], playerId) {
  return events
    .filter((event) => event.type === 'PlayerHealed' && event.player_id === playerId)
    .reduce((total, event) => total + event.amount, 0)
}

// Cards shown on the piles for the latest response; the next response replaces
// them (§8.6 Game board and animations).
function playedCards(events = [], viewerId, mode) {
  const opponent = mode === 'PvC' ? 'Computer' : 'Opponent'
  return events
    .filter((event) => event.type === 'CardPlayed')
    .map(({ target = 'opponent', ...event }, order) =>
      event.player_id === viewerId
        ? {
            target,
            manaCost: event.mana_cost,
            label: `Played card, ${event.mana_cost} mana`,
            className: 'card--played',
          }
        : {
            target,
            manaCost: event.mana_cost,
            owner: opponent,
            label: `${opponent} played card, ${event.mana_cost} mana`,
            className: 'card--revealed',
            // The opponent's cards are revealed one after another (CSS delay).
            style: { '--reveal-order': order },
          }
    )
}

// Match view (GAME-FE-004.1 card play; extended by GAME-STORY-011).
// The viewer's own player entry is the one that carries the hand (08 §8.1).
function MatchView({ id }) {
  const navigate = useNavigate()
  const [match, setMatch] = useState(null)
  const [error, setError] = useState(null)
  const [cardDrawn, setCardDrawn] = useState(false)
  // Index of the selected card; it is played by choosing a pile (08 §8.6).
  const [selected, setSelected] = useState(null)
  const [rematchPending, setRematchPending] = useState(false)
  const handSize = useRef(null)
  const cardDrag = useCardDrag({
    onStart: setSelected,
    onDrop: playCard,
    onMiss: () => setSelected(null),
  })

  function clearSelection() {
    setSelected(null)
    cardDrag.cancel()
  }

  // Applies a match state from the API; a hand that grew compared with the
  // previous state marks its newest tile as drawn (§8.6).
  function applyMatch(updated) {
    const size = updated.players.find((player) => Array.isArray(player.hand)).hand.length
    setCardDrawn(handSize.current !== null && size > handSize.current)
    handSize.current = size
    clearSelection()
    setMatch(updated)
  }

  useEffect(() => {
    loadMatch(id).then(applyMatch, (apiError) => setError(apiError.message))
  }, [id])

  const me = match?.players.find((player) => Array.isArray(player.hand))
  const opponent = match?.players.find((player) => player !== me)
  const loaded = match !== null
  const isMyTurn = match?.active_player_id === me?.player_id
  const finished = match?.status === 'FINISHED'
  // The second seat of a PvP match is empty until somebody joins (§5.3).
  const waiting = opponent?.player_id === null
  // Overload: the drawn card is shown briefly face down, then fades.
  const discarded = match?.events?.some(
    (event) => event.type === 'CardDiscarded' && event.player_id === me.player_id
  )
  const canAct = isMyTurn && !waiting && !finished

  // A finished match changes only once, when a rematch is linked to it, so the
  // turn polling stops (QS-U4) and the rematch polling takes over (QS-U11).
  // The computer never asks for one, so a finished PvC match is not polled.
  const awaitingRematch = finished && match.mode === 'PvP' && match.rematch_id === null
  const polling = finished ? awaitingRematch : loaded && !canAct
  const pollInterval = finished ? REMATCH_POLL_INTERVAL_MS : POLL_INTERVAL_MS

  useEffect(() => {
    if (!polling) return undefined
    const timer = setInterval(() => loadMatch(id).then(applyMatch, () => {}), pollInterval)
    return () => clearInterval(timer)
  }, [id, polling, pollInterval])

  useEffect(() => {
    if (selected === null) return undefined
    const cancelOnEscape = (event) => event.key === 'Escape' && clearSelection()
    window.addEventListener('keydown', cancelOnEscape)
    return () => window.removeEventListener('keydown', cancelOnEscape)
  }, [selected])

  // A failed initial load replaces the loading text, so the page never hangs.
  if (!match) {
    return (
      <main className="match-page">
        {error ? <ErrorMessage message={error} /> : <p>Loading match…</p>}
      </main>
    )
  }

  async function playCard(cardIndex, target) {
    clearSelection()
    try {
      const updated = await request('POST', `/matches/${id}/cards`, {
        card_index: cardIndex,
        target,
      })
      setError(null)
      // The hand returned by the API replaces the hand on screen (TD-07).
      applyMatch(updated)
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
    } catch (apiError) {
      setError(apiError.message)
    }
  }

  // Opens the rematch, whether this request created it (201) or the opponent
  // was first (200) (06 §6.6).
  async function rematch() {
    setRematchPending(true)
    try {
      const { match_id: rematchId } = await request('POST', `/matches/${id}/rematch`)
      navigate(`/matches/${rematchId}`)
    } catch (apiError) {
      setError(apiError.message)
      setRematchPending(false)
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
                healing={healthRestored(match.events, opponent.player_id)}
              />
              <p className="board__hand-size">Opponent hand size: {opponent.hand_size}</p>
            </div>
            <OpponentHand handSize={opponent.hand_size} />
          </>
        }
        playArea={
          <div className="play-area__center">
            {finished ? (
              <div className="game-over">
                <p role="status" className="banner banner--game-over">
                  {match.winner_id === me.player_id ? 'You won' : 'You lost'}
                </p>
                <GameOverActions
                  rematchOffered={match.mode === 'PvP' && match.rematch_id !== null}
                  rematchPending={rematchPending}
                  onRematch={rematch}
                  onMainMenu={() => navigate('/menu')}
                />
              </div>
            ) : waiting ? (
              <>
                <p className="banner banner--waiting">Waiting for an opponent</p>
                <MatchInvite matchId={match.match_id} />
              </>
            ) : (
              <p className={`banner ${isMyTurn ? 'banner--your-turn' : 'banner--waiting'}`}>
                {isMyTurn ? 'Your turn' : "Opponent's turn"}
              </p>
            )}
            {discarded && <CardBack label="Discarded card" className="card--discarded" />}
            <ErrorMessage message={error} />
          </div>
        }
        piles={['opponent', 'self'].map((target) => (
          <CardPile
            key={target}
            target={target}
            selectedCard={me.hand[selected]}
            onChoose={() => playCard(selected, target)}
          >
            {playedCards(match.events, me.player_id, match.mode)
              .filter((card) => card.target === target)
              .map((card, index) => (
                <div key={index} className="pile__card" data-owner={card.owner}>
                  <Card
                    manaCost={card.manaCost}
                    label={card.label}
                    className={card.className}
                    style={card.style}
                  />
                </div>
              ))}
          </CardPile>
        ))}
        yourArea={
          <>
            <PlayerHand
              hand={me.hand}
              disabled={!canAct}
              selected={selected}
              drag={cardDrag.drag}
              onPress={cardDrag.press}
              onSelect={(index) => setSelected(index === selected ? null : index)}
              cardDrawn={cardDrawn}
            />
            <div className="board__stats board__stats--you">
              <HealthBar
                label="Your health"
                text={`Health: ${me.health}`}
                health={me.health}
                damage={damageTaken(match.events, me.player_id)}
                healing={healthRestored(match.events, me.player_id)}
              />
              <ManaBar mana={me.mana} manaSlots={me.mana_slots} />
              {(isMyTurn || finished) && (
                <button type="button" className="end-turn" onClick={endTurn} disabled={!canAct}>
                  End Turn
                </button>
              )}
            </div>
          </>
        }
      />
    </main>
  )
}

// The key gives every match ID its own view, so a rematch starts with fresh
// state and nothing of the finished match is shown in it (06 §6.6).
export default function MatchPage() {
  const { id } = useParams()
  return <MatchView key={id} id={id} />
}
