import sqlite3
from uuid import UUID

from identity.player import Player
from identity.player_repository import PlayerRepository


def test_identity_be_001_1_s1_given_new_player_when_save_then_row_exists():
    # GIVEN
    connection = sqlite3.connect(":memory:")
    connection.execute(
        "CREATE TABLE players ("
        "player_id TEXT PRIMARY KEY, "
        "username TEXT NOT NULL UNIQUE, "
        "hashed_password TEXT NOT NULL)"
    )
    player = Player(
        player_id=UUID("11111111-1111-1111-1111-111111111111"),
        username="alice",
        hashed_password="$2b$12$examplehash",  # pragma: allowlist secret
    )
    repository = PlayerRepository(connection)

    # WHEN
    repository.save(player)

    # THEN
    row = connection.execute(
        "SELECT player_id, username, hashed_password FROM players"
    ).fetchone()
    assert row == (
        "11111111-1111-1111-1111-111111111111",
        "alice",
        "$2b$12$examplehash",  # pragma: allowlist secret
    )
