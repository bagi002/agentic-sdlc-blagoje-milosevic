import json
import sqlite3


def run_migrations(connection: sqlite3.Connection) -> None:
    """Apply the Game context's explicit, idempotent migrations (CV-05).

    The whole Match aggregate is stored as JSON text in `state`
    (05 §5.3 MatchRepository).
    """
    connection.execute(
        "CREATE TABLE IF NOT EXISTS matches ("
        "match_id TEXT PRIMARY KEY, "
        "state TEXT NOT NULL)"
    )
    _fill_winner_id_of_finished_matches(connection)
    connection.commit()


def _fill_winner_id_of_finished_matches(connection: sqlite3.Connection) -> None:
    """ADR-008: FINISHED rows written before winner_id existed get the player
    whose opponent's health is 0 or below as winner."""
    rows = connection.execute("SELECT match_id, state FROM matches").fetchall()
    for match_id, state_json in rows:
        state = json.loads(state_json)
        if state.get("status") != "FINISHED" or state.get("winner_id"):
            continue
        first, second = state["players"]
        winner = first if second["health"] <= 0 else second
        state["winner_id"] = winner["player_id"]
        connection.execute(
            "UPDATE matches SET state = ? WHERE match_id = ?",
            (json.dumps(state), match_id),
        )
