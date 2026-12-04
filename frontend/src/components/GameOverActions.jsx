// GameOverActions (§5.4 MatchPage — game-over actions): what the player can
// do after the match, shown under the game-over banner. With rematchOffered
// the opponent has already started a rematch, which the player can join.
export default function GameOverActions({
  rematchOffered,
  rematchPending,
  onRematch,
  onMainMenu,
}) {
  return (
    <div role="group" aria-label="Game over actions">
      <p aria-live="polite" className="game-over__offer">
        {rematchOffered && 'Your opponent wants a rematch'}
      </p>
      <div className="game-over__buttons">
        <button type="button" onClick={onRematch} disabled={rematchPending}>
          {rematchOffered ? 'Join rematch' : 'Rematch'}
        </button>
        <button type="button" className="button-secondary" onClick={onMainMenu}>
          Main menu
        </button>
      </div>
    </div>
  )
}
