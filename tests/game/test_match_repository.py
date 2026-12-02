"""GAME-INFRA-001.2: matches table and MatchRepository persistence."""

import sqlite3

from game.match import new_match
from game.match_repository import MatchRepository
from game.migrations import run_migrations

_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"


def test_game_infra_001_2_s1_given_empty_matches_table_when_match_created_then_exactly_one_row():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    assert conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0] == 0
    repository = MatchRepository(conn)

    # WHEN
    match = new_match(_ALICE_ID, "PvC")
    repository.save(match)

    # THEN
    rows = conn.execute("SELECT match_id FROM matches").fetchall()
    assert rows == [(match.match_id,)]
