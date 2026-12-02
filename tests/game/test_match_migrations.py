"""GAME-INFRA-004.2: explicit migration for the matches table."""

import sqlite3

from game.migrations import run_migrations
from identity.migrations import run_migrations as run_identity_migrations

_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"


def test_game_infra_004_2_s1_given_db_with_only_players_table_when_migration_runs_then_matches_table_created_and_players_unaffected():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_identity_migrations(conn)
    conn.execute(
        "INSERT INTO players (player_id, username, hashed_password) "
        "VALUES (?, 'alice', '$2b$12$hash')",  # pragma: allowlist secret
        (_ALICE_ID,),
    )
    conn.commit()

    # WHEN
    run_migrations(conn)

    # THEN
    columns = {row[1] for row in conn.execute("PRAGMA table_info(matches)")}
    assert {"match_id", "state"} <= columns
    players = conn.execute("SELECT player_id, username FROM players").fetchall()
    assert players == [(_ALICE_ID, "alice")]
