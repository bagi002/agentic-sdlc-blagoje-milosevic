import sqlite3

from identity.player import Player


class PlayerRepository:
    """Maps between `players` rows and Player entities; the only SQL in Identity."""

    def __init__(self, connection: sqlite3.Connection) -> None:
        self._connection = connection

    def save(self, player: Player) -> None:
        self._connection.execute(
            "INSERT INTO players (player_id, username, hashed_password) "
            "VALUES (?, ?, ?)",
            (str(player.player_id), player.username, player.hashed_password),
        )
        self._connection.commit()

    def exists_by_username(self, username: str) -> bool:
        row = self._connection.execute(
            "SELECT 1 FROM players WHERE username = ?", (username,)
        ).fetchone()
        return row is not None
