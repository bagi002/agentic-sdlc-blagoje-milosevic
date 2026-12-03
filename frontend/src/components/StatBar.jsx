// HealthBar / ManaBar (§5.4): a role="meter" bar whose fill width is the value
// as a percentage of the maximum; the number stays visible as text (§8.6).
function StatBar({ label, text, value, max, variant }) {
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
    </div>
  )
}

export const MAX_HEALTH = 30
export const MAX_MANA_SLOTS = 10

export function HealthBar({ label, text, health }) {
  return <StatBar label={label} text={text} value={health} max={MAX_HEALTH} variant="health" />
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
