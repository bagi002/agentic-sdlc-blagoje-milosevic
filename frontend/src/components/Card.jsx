// Card tile (§5.4 Card, glossary Card Tile): a face-up card showing its mana
// cost as a gem and its power on the face. The power is the damage it deals or
// the health it restores and equals its mana cost; a 0-mana card is a Dud.
export default function Card({
  manaCost,
  label,
  className = '',
  onClick,
  onPointerDown,
  pressed,
  disabled,
  style,
}) {
  const face = (
    <>
      <span className="card__gem" aria-hidden="true">
        {manaCost}
      </span>
      <span className="card__art" aria-hidden="true" />
      <span className="card__power">{manaCost} power</span>
    </>
  )
  const classes = `card card--face ${className}`.trim()
  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        onPointerDown={disabled ? undefined : onPointerDown}
        disabled={disabled}
        style={style}
      >
        {face}
      </button>
    )
  }
  return (
    <div className={classes} role="img" aria-label={label} style={style}>
      {face}
    </div>
  )
}

// Card back (glossary Card Back): a face-down card that carries no value.
export function CardBack({ label = 'Face-down card', className = '' }) {
  return <div className={`card card--back ${className}`.trim()} role="img" aria-label={label} />
}
