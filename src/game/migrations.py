import sqlite3


def run_migrations(connection: sqlite3.Connection) -> None:
    """Create the matches table if it does not already exist.

    CV-05: explicit migration script. The whole Match aggregate is stored
    as JSON text in `state` (05 §5.3 MatchRepository).
    """
    connection.execute(
        "CREATE TABLE IF NOT EXISTS matches ("
        "match_id TEXT PRIMARY KEY, "
        "state TEXT NOT NULL)"
    )
    connection.commit()
