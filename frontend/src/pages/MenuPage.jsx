import { Link } from 'react-router-dom'

// Main menu (§5.4 MenuPage): the player's starting point after login.
export default function MenuPage() {
  return (
    <main className="page menu">
      <p className="menu__game-title">Trading Card Game</p>
      <h1>Main menu</h1>
      <div className="menu__entries">
        <button type="button" className="menu__entry">
          Play vs Computer
        </button>
        <Link to="/matches" className="menu__entry">
          Play vs Player
        </Link>
        <Link to="/guide" className="menu__entry">
          Guide
        </Link>
        <button type="button" className="menu__entry button-secondary">
          Log out
        </button>
      </div>
    </main>
  )
}
