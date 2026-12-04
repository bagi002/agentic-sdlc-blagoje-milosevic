import { CardBack } from './Card.jsx'

// OpponentHand (§5.4, 08 §8.1 Hand visibility): one face-down card back per
// card of the opponent's hand_size; the API never sends the card values.
export default function OpponentHand({ handSize }) {
  return (
    <ul className="opponent-hand" aria-label="Opponent's hand">
      {Array.from({ length: handSize }, (_, index) => (
        <li key={index} className="opponent-hand__slot">
          <CardBack />
        </li>
      ))}
    </ul>
  )
}
