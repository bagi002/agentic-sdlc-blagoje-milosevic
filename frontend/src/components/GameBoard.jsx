// GameBoard (§5.4, 08 §8.6 Board layout): the match view as a card table in
// three regions, opponent at the top, play area in the centre, the viewer at
// the bottom. The event log is placed beside the board.
export default function GameBoard({ opponentArea, playArea, yourArea, aside }) {
  return (
    <div className="match-layout">
      <div className="board">
        <section className="board__area board__area--opponent" aria-label="Opponent area">
          {opponentArea}
        </section>
        <section className="board__area board__area--play" aria-label="Play area">
          {playArea}
        </section>
        <section className="board__area board__area--you" aria-label="Your area">
          {yourArea}
        </section>
      </div>
      {aside}
    </div>
  )
}
