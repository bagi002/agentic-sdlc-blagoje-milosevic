import Card from './Card.jsx'

// CardPile (§5.4, 08 §8.6 Playing a card): the Attack or the Heal pile in the
// centre of the board with the cards of the latest response. While a card is selected the pile offers to play it.
const PILES = {
  opponent: {
    name: 'Attack',
    icon: 'M22 2l-1 5-9 9 2 2-2 2-3-3-4 4-2-2 4-4-3-3 2-2 2 2 9-9z',
  },
  self: {
    name: 'Heal',
    icon: 'M12 21C5 15.5 2 12 2 8.3a5 5 0 0 1 10-1.5 5 5 0 0 1 10 1.5C22 12 19 15.5 12 21z',
  },
}

// Cards below these are completely covered.
const VISIBLE_CARDS = 8

// A thrown card lands untidily. Its place depends only on its number, so it
// never moves again.
function throwPosition(number) {
  const direction = number * 2.4
  const x = Math.round(Math.cos(direction) * 14)
  const y = Math.round(Math.sin(direction) * 8)
  return `translate(${x}px, ${y}px) rotate(${((number * 17) % 37) - 16}deg)`
}

export default function CardPile({ target, selectedCard, onChoose, cards }) {
  const { name, icon } = PILES[target]
  const hidden = Math.max(0, cards.length - VISIBLE_CARDS)
  return (
    <div
      className={`pile pile--${target}${selectedCard ? ' pile--open' : ''}`}
      role="group"
      aria-label={`${name} pile`}
      data-target={target}
    >
      <svg className="pile__icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d={icon} />
      </svg>
      <div className="pile__cards">
        {cards.slice(hidden).map((card, index, visible) => (
          <div
            key={hidden + index}
            className="pile__card"
            style={{ transform: throwPosition(hidden + index) }}
            aria-hidden={index < visible.length - 1 || undefined}
          >
            <Card
              manaCost={card.manaCost}
              label={card.label}
              className={card.className}
              style={card.style}
            />
          </div>
        ))}
      </div>
      {selectedCard ? (
        <button type="button" className="pile__action" onClick={onChoose}>
          {name} for {selectedCard.mana_cost}
        </button>
      ) : (
        <span className="pile__name">{name}</span>
      )}
    </div>
  )
}
