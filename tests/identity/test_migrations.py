import sqlite3

from identity.migrations import run_migrations
from identity.player import Player
from identity.player_repository import PlayerRepository


def test_identity_infra_001_2_s1_given_fresh_db_when_migrate_then_players_table_exists():  # noqa: E501
    # GIVEN
    # a fresh in-memory SQLite database (no tables)
    connection = sqlite3.connect(":memory:")

    # WHEN
    run_migrations(connection)

    # THEN
    # players table exists with the required columns
    columns = {
        row[1]: row  # name -> full row
        for row in connection.execute("PRAGMA table_info(players)").fetchall()
    }
    assert "player_id" in columns
    assert "username" in columns
    assert "hashed_password" in columns

    # UNIQUE constraint exists on username
    indexes = connection.execute("PRAGMA index_list(players)").fetchall()
    unique_indexes = [
        idx for idx in indexes if idx[2] == 1
    ]  # column 2 is 'unique' flag
    indexed_columns = []
    for idx in unique_indexes:
        idx_info = connection.execute(f"PRAGMA index_info('{idx[1]}')").fetchall()
        indexed_columns.extend(row[2] for row in idx_info)
    assert "username" in indexed_columns


def test_identity_infra_001_2_s2_given_table_exists_when_migrate_again_then_no_error():  # noqa: E501
    # GIVEN
    # the players table already exists and contains one row
    connection = sqlite3.connect(":memory:")
    run_migrations(connection)
    connection.execute(
        "INSERT INTO players (player_id, username, hashed_password) "
        "VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'alice', '$2b$12$hash')"
        # pragma: allowlist secret
    )
    connection.commit()

    # WHEN
    # the migration runs again (simulating a container restart)
    run_migrations(connection)

    # THEN
    # no exception is raised and the existing row is still present
    row = connection.execute(
        "SELECT username FROM players WHERE username = 'alice'"
    ).fetchone()
    assert row is not None
    assert row[0] == "alice"


def test_identity_infra_002_2_s1_given_alice_in_players_table_when_find_by_username_then_player_returned():  # noqa: E501
    # GIVEN
    # the players table exists and contains a row for alice (created via registration)
    from uuid import UUID

    connection = sqlite3.connect(":memory:")
    run_migrations(connection)
    alice_id = UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
    repo = PlayerRepository(connection)
    repo.save(
        Player(
            player_id=alice_id,
            username="alice",
            hashed_password="$2b$12$examplehash",  # pragma: allowlist secret
        )
    )

    # WHEN
    # PlayerRepository.find_by_username("alice") is called during login
    result = repo.find_by_username("alice")

    # THEN
    # the matching Player entity is returned without a schema error
    assert result is not None
    assert result.player_id == alice_id
    assert result.username == "alice"
