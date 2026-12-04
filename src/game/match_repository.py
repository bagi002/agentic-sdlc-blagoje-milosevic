import json
import sqlite3
from dataclasses import asdict

from game.match import Card, Match, MatchNotFoundError, PlayerState


class MatchRepository:
    """Serialises Match aggregates to JSON in the `matches` table (05 §5.3)."""

    def __init__(self, connection: sqlite3.Connection) -> None:
        self._connection = connection

    def save(self, match: Match) -> None:
        self._connection.execute(
            "INSERT INTO matches (match_id, state) VALUES (?, ?) "
            "ON CONFLICT(match_id) DO UPDATE SET state = excluded.state",
            (match.match_id, _state_json(match)),
        )
        self._connection.commit()

    def link_rematch(self, finished_match_id: str, rematch: Match) -> str:
        """Insert the rematch and link it on the finished match (ADR-009).

        Both writes are one transaction. Return the match_id of the linked
        rematch. If another request linked a rematch first, that link is kept
        and the new match is not stored (QS-C9).
        """
        with self._connection:  # commit, or roll back both writes on an error
            update = self._connection.execute(
                "UPDATE matches SET state = json_set(state, '$.rematch_id', ?) "
                "WHERE match_id = ? AND json_extract(state, '$.rematch_id') IS NULL",
                (rematch.match_id, finished_match_id),
            )
            if update.rowcount == 1:
                self._connection.execute(
                    "INSERT INTO matches (match_id, state) VALUES (?, ?)",
                    (rematch.match_id, _state_json(rematch)),
                )
                return rematch.match_id
        return self.load(finished_match_id).rematch_id

    def load(self, match_id: str) -> Match:
        row = self._connection.execute(
            "SELECT state FROM matches WHERE match_id = ?", (match_id,)
        ).fetchone()
        if row is None:
            raise MatchNotFoundError(match_id)
        state = json.loads(row[0])
        players = tuple(_player_from_dict(p) for p in state.pop("players"))
        return Match(**state, players=players)


def _state_json(match: Match) -> str:
    state = asdict(match)
    del state["events"]  # domain events are transient (08 §8.5)
    return json.dumps(state)


def _player_from_dict(data: dict) -> PlayerState:
    return PlayerState(
        player_id=data["player_id"],
        health=data["health"],
        mana_slots=data["mana_slots"],
        mana=data["mana"],
        deck=tuple(Card(**card) for card in data["deck"]),
        hand=tuple(Card(**card) for card in data["hand"]),
    )
