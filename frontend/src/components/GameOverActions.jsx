// GameOverActions (§5.4 MatchPage — game-over actions): what the player can
// do after the match, shown under the game-over banner.
export default function GameOverActions({ rematchPending, onRematch }) {
  return (
    <div role="group" aria-label="Game over actions">
      <div className="game-over__buttons">
        <button type="button" onClick={onRematch} disabled={rematchPending}>
          Rematch
        </button>
        <button type="button" className="button-secondary">
          Main menu
        </button>
      </div>
    </div>
  )
}
