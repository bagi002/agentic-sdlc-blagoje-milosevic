import json
import sqlite3
from dataclasses import asdict

from game.match import Match


class MatchRepository:
    """Serialises Match aggregates to JSON in the `matches` table (05 §5.3)."""

    def __init__(self, connection: sqlite3.Connection) -> None:
        self._connection = connection

    def save(self, match: Match) -> None:
        self._connection.execute(
            "INSERT INTO matches (match_id, state) VALUES (?, ?)",
            (match.match_id, json.dumps(asdict(match))),
        )
        self._connection.commit()
