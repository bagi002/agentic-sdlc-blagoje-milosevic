"""GAME-INFRA-004.2 / 017.2 / GAME-BE-014.1: migrations for the matches table."""

import json
import sqlite3
from dataclasses import replace

from game.match import Match, new_match, seat_second_player
from game.match_repository import MatchRepository
from game.migrations import run_migrations
from identity.migrations import run_migrations as run_identity_migrations

_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
_BOB_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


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


def test_game_infra_004_2_s2_given_matches_table_with_one_row_when_migration_runs_again_then_row_kept_and_no_error():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    conn.execute("INSERT INTO matches (match_id, state) VALUES ('m-1', '{}')")
    conn.commit()

    # WHEN
    run_migrations(conn)

    # THEN
    rows = conn.execute("SELECT match_id, state FROM matches").fetchall()
    assert rows == [("m-1", "{}")]


def _store_without_winner_id(conn: sqlite3.Connection, match: Match) -> None:
    """Write the match as a row from before GAME-BE-014.1 (no winner_id key)."""
    MatchRepository(conn).save(match)
    (state_json,) = conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match.match_id,)
    ).fetchone()
    state = json.loads(state_json)
    del state["winner_id"]
    conn.execute(
        "UPDATE matches SET state = ? WHERE match_id = ?",
        (json.dumps(state), match.match_id),
    )
    conn.commit()


def _state_of(conn: sqlite3.Connection, match_id: str) -> str:
    return conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match_id,)
    ).fetchone()[0]


def test_game_be_014_1_s7_given_finished_and_active_rows_without_winner_id_when_migration_runs_then_only_finished_row_gets_winner():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    pvp = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    alice, bob = pvp.players
    finished = replace(
        pvp,
        status="FINISHED",
        players=(replace(alice, health=12), replace(bob, health=0)),
    )
    active = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    _store_without_winner_id(conn, finished)
    _store_without_winner_id(conn, active)
    active_state_before = _state_of(conn, active.match_id)

    # WHEN
    run_migrations(conn)

    # THEN
    assert json.loads(_state_of(conn, finished.match_id))["winner_id"] == _ALICE_ID
    assert _state_of(conn, active.match_id) == active_state_before
    assert MatchRepository(conn).load(active.match_id).winner_id is None


def test_game_be_014_1_s8_given_winner_migration_already_ran_when_migration_runs_again_then_no_error_and_states_identical():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    pvp = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    alice, bob = pvp.players
    finished = replace(
        pvp,
        status="FINISHED",
        players=(replace(alice, health=12), replace(bob, health=0)),
    )
    _store_without_winner_id(conn, finished)
    _store_without_winner_id(conn, new_match(_ALICE_ID, "PvC"))
    run_migrations(conn)
    states_after_first_run = conn.execute(
        "SELECT match_id, state FROM matches ORDER BY match_id"
    ).fetchall()

    # WHEN
    run_migrations(conn)

    # THEN
    states_after_second_run = conn.execute(
        "SELECT match_id, state FROM matches ORDER BY match_id"
    ).fetchall()
    assert states_after_second_run == states_after_first_run


def _store_without_rematch_id(conn: sqlite3.Connection, match: Match) -> None:
    """Write the match as a row from before GAME-STORY-017 (no rematch_id key)."""
    MatchRepository(conn).save(match)
    state = json.loads(_state_of(conn, match.match_id))
    state.pop("rematch_id", None)
    conn.execute(
        "UPDATE matches SET state = ? WHERE match_id = ?",
        (json.dumps(state), match.match_id),
    )
    conn.commit()


def test_game_infra_017_2_s2_given_finished_and_active_rows_without_rematch_id_when_migration_runs_then_rows_and_schema_unchanged():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    active = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    finished = replace(
        seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID),
        status="FINISHED",
        winner_id=_ALICE_ID,
    )
    _store_without_rematch_id(conn, active)
    _store_without_rematch_id(conn, finished)
    rows_before = conn.execute("SELECT match_id, state FROM matches").fetchall()

    # WHEN
    run_migrations(conn)

    # THEN
    rows = conn.execute("SELECT match_id, state FROM matches").fetchall()
    assert rows == rows_before
    assert all("rematch_id" not in json.loads(state) for _, state in rows)
    columns = [row[1] for row in conn.execute("PRAGMA table_info(matches)")]
    assert columns == ["match_id", "state"]
