import sqlite3


def run_migrations(connection: sqlite3.Connection) -> None:
    """Create the players table if it does not already exist.

    CV-05: explicit migration script.
    """
    connection.execute(
        "CREATE TABLE IF NOT EXISTS players ("
        "player_id TEXT PRIMARY KEY, "
        "username TEXT NOT NULL UNIQUE, "
        "hashed_password TEXT NOT NULL)"
    )
    connection.commit()
