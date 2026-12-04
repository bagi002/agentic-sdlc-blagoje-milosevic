// HealthBar / ManaBar (§5.4): a role="meter" bar whose fill width is the value
// as a percentage of the maximum; the number stays visible as text (§8.6).
function StatBar({ label, text, value, max, variant, damage = 0, healing = 0 }) {
  const percent = max > 0 ? Math.min(100, Math.max(0, (value * 100) / max)) : 0
  return (
    <div className={`stat stat--${variant}`}>
      <div
        className={`bar bar--${variant}`}
        role="meter"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <div className="bar__fill" style={{ width: `${percent}%` }} />
        <span className="bar__text">{text}</span>
      </div>
      {damage > 0 && (
        <span className="damage-indicator" aria-hidden="true">
          −{damage}
        </span>
      )}
      {healing > 0 && (
        <span className="heal-indicator" aria-hidden="true">
          +{healing}
        </span>
      )}
    </div>
  )
}

export const MAX_HEALTH = 30
export const MAX_MANA_SLOTS = 10

// A −N damage or +N healing indicator is shown over the bar of a player hit or
// healed in the latest response (§8.6 Game board and animations).
export function HealthBar({ label, text, health, damage, healing }) {
  return (
    <StatBar
      label={label}
      text={text}
      value={health}
      max={MAX_HEALTH}
      variant="health"
      damage={damage}
      healing={healing}
    />
  )
}

export function ManaBar({ mana, manaSlots }) {
  return (
    <>
      <StatBar
        label="Your mana"
        text={`Mana: ${mana}`}
        value={mana}
        max={manaSlots}
        variant="mana"
      />
      <StatBar
        label="Your mana slots"
        text={`Mana slots: ${manaSlots}`}
        value={manaSlots}
        max={MAX_MANA_SLOTS}
        variant="slots"
      />
    </>
  )
}
