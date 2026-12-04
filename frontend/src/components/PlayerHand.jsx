import Card from './Card.jsx'

// PlayerHand (§5.4): the viewer's hand from the API as the list "Your hand",
// one Card tile per card; a click selects the card, dragging throws it. A drawn card is the newest (last) tile.
export default function PlayerHand({
  hand,
  disabled,
  selected,
  onSelect,
  drag,
  onPress,
  cardDrawn = false,
}) {
  return (
    <ul className="hand" aria-label="Your hand">
      {hand.map((card, index) => (
        <li
          key={index}
          className={`hand__slot${drag?.index === index ? ' hand__slot--dragged' : ''}`}
          style={
            drag?.index === index ? { transform: `translate(${drag.x}px, ${drag.y}px)` } : undefined
          }
        >
          <Card
            manaCost={card.mana_cost}
            label={`Play card, ${card.mana_cost} mana`}
            pressed={index === selected}
            onClick={() => onSelect(index)}
            onPointerDown={(event) => onPress(index, event)}
            disabled={disabled}
            className={cardDrawn && index === hand.length - 1 ? 'card--drawn' : ''}
          />
        </li>
      ))}
    </ul>
  )
}
