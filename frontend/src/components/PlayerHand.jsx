import Card from './Card.jsx'

// PlayerHand (§5.4): the viewer's hand from the API as the list "Your hand",
// one playable Card tile per card.
export default function PlayerHand({ hand, disabled, onPlay }) {
  return (
    <ul className="hand" aria-label="Your hand">
      {hand.map((card, index) => (
        <li key={index} className="hand__slot">
          <Card
            manaCost={card.mana_cost}
            label={`Play card, ${card.mana_cost} mana`}
            onClick={() => onPlay(index)}
            disabled={disabled}
          />
        </li>
      ))}
    </ul>
  )
}
