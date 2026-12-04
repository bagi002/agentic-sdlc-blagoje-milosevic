import sqlite3
from uuid import UUID

from identity.migrations import run_migrations
from identity.player import Player
from identity.player_repository import PlayerRepository


def _make_db() -> sqlite3.Connection:
    """Return an in-memory SQLite connection with the players table (via migration)."""
    connection = sqlite3.connect(":memory:")
    run_migrations(connection)
    return connection


def test_identity_be_001_1_s1_given_new_player_when_save_then_row_exists():
    # GIVEN
    connection = _make_db()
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


def test_identity_be_001_1_s2_given_alice_exists_when_exists_by_username_then_true():
    # GIVEN
    # the players table contains a row for alice
    connection = _make_db()
    player = Player(
        player_id=UUID("11111111-1111-1111-1111-111111111111"),
        username="alice",
        hashed_password="$2b$12$examplehash",  # pragma: allowlist secret
    )
    repository = PlayerRepository(connection)
    repository.save(player)

    # WHEN
    result = repository.exists_by_username("alice")

    # THEN
    assert result is True


def test_identity_be_001_1_s3_given_empty_table_when_exists_by_username_then_false():
    # GIVEN
    # the players table is empty
    connection = _make_db()
    repository = PlayerRepository(connection)

    # WHEN
    result = repository.exists_by_username("alice")

    # THEN
    assert result is False


def test_identity_be_002_1_s1_given_alice_row_when_find_by_username_then_player_returned():  # noqa: E501
    # GIVEN
    # the players table contains a row with username="alice"
    connection = _make_db()
    alice_id = UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
    player = Player(
        player_id=alice_id,
        username="alice",
        hashed_password="$2b$12$examplehash",  # pragma: allowlist secret
    )
    repository = PlayerRepository(connection)
    repository.save(player)

    # WHEN
    result = repository.find_by_username("alice")

    # THEN
    assert result is not None
    assert result.player_id == alice_id
    assert result.username == "alice"
    assert result.hashed_password == "$2b$12$examplehash"  # pragma: allowlist secret


def test_identity_be_002_1_s2_given_unknown_username_when_find_by_username_then_none():  # noqa: E501
    # GIVEN
    # the players table contains no row for "unknown_user"
    connection = _make_db()
    repository = PlayerRepository(connection)

    # WHEN
    result = repository.find_by_username("unknown_user")

    # THEN
    assert result is None
