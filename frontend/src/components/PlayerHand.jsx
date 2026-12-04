import Card from './Card.jsx'

// PlayerHand (§5.4): the viewer's hand from the API as the list "Your hand",
// one Card tile per card; a click selects the card. A drawn card is the newest (last) tile.
export default function PlayerHand({ hand, disabled, selected, onSelect, cardDrawn = false }) {
  return (
    <ul className="hand" aria-label="Your hand">
      {hand.map((card, index) => (
        <li key={index} className="hand__slot">
          <Card
            manaCost={card.mana_cost}
            label={`Play card, ${card.mana_cost} mana`}
            pressed={index === selected}
            onClick={() => onSelect(index)}
            disabled={disabled}
            className={cardDrawn && index === hand.length - 1 ? 'card--drawn' : ''}
          />
        </li>
      ))}
    </ul>
  )
}
