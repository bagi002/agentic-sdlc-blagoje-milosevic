// GameBoard (§5.4, 08 §8.6 Board layout): the match view as a card table in
// three regions, opponent at the top, play area with the two card piles in the
// centre, the viewer at the bottom.
export default function GameBoard({ opponentArea, playArea, piles, yourArea }) {
  return (
    <div className="match-layout">
      <div className="board">
        <section className="board__area board__area--opponent" aria-label="Opponent area">
          {opponentArea}
        </section>
        <section className="board__area board__area--play" aria-label="Play area">
          {playArea}
          {piles}
        </section>
        <section className="board__area board__area--you" aria-label="Your area">
          {yourArea}
        </section>
      </div>
    </div>
  )
}
