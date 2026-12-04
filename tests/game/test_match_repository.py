"""MatchRepository: GAME-INFRA-001.2 / GAME-BE-004.2 / 014.1 / 017.1 / 017.2."""

import json
import sqlite3
from dataclasses import replace

import pytest

from game.match import MatchNotFoundError, new_match, seat_second_player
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


_BOB_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


def _repository_on_memory_db() -> tuple[sqlite3.Connection, MatchRepository]:
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    return conn, MatchRepository(conn)


def test_game_be_004_2_s1_given_active_match_in_play_phase_when_save_then_load_then_aggregate_round_trips():  # noqa: E501
    # GIVEN
    _, repository = _repository_on_memory_db()
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    alice, bob = match.players
    match = replace(
        match,
        phase="PLAY",
        players=(replace(alice, mana_slots=3, mana=2), replace(bob, health=27)),
    )

    # WHEN
    repository.save(match)
    loaded = repository.load(match.match_id)

    # THEN
    assert loaded.match_id == match.match_id
    assert loaded.status == "ACTIVE"
    assert loaded.phase == "PLAY"
    assert loaded.players == match.players


def test_game_be_004_2_s2_given_match_saved_with_health_30_when_mutated_and_saved_again_then_health_28_in_one_row():  # noqa: E501
    # GIVEN
    conn, repository = _repository_on_memory_db()
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    repository.save(match)

    # WHEN
    alice, bob = match.players
    repository.save(replace(match, players=(alice, replace(bob, health=28))))

    # THEN
    assert repository.load(match.match_id).players[1].health == 28
    count = conn.execute(
        "SELECT COUNT(*) FROM matches WHERE match_id = ?", (match.match_id,)
    ).fetchone()[0]
    assert count == 1


def test_game_be_004_2_s3_given_no_row_for_match_id_when_load_then_match_not_found_error():  # noqa: E501
    # GIVEN
    _, repository = _repository_on_memory_db()

    # WHEN / THEN
    with pytest.raises(MatchNotFoundError):
        repository.load("unknown-match-id")


def test_game_be_014_1_s5_given_finished_match_with_winner_alice_when_save_then_load_then_winner_round_trips():  # noqa: E501
    # GIVEN
    conn, repository = _repository_on_memory_db()
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    match = replace(match, status="FINISHED", winner_id=_ALICE_ID)

    # WHEN
    repository.save(match)
    loaded = repository.load(match.match_id)

    # THEN
    assert loaded.status == "FINISHED"
    assert loaded.winner_id == _ALICE_ID
    (state_json,) = conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match.match_id,)
    ).fetchone()
    state = json.loads(state_json)
    assert "winner_id" in state
    assert "events" not in state


def test_game_be_014_1_s6_given_row_written_without_winner_id_when_load_then_winner_id_none():  # noqa: E501
    # GIVEN
    conn, repository = _repository_on_memory_db()
    match = new_match(_ALICE_ID, "PvC")
    repository.save(match)
    (state_json,) = conn.execute("SELECT state FROM matches").fetchone()
    old_state = json.loads(state_json)
    del old_state["winner_id"]
    conn.execute("UPDATE matches SET state = ?", (json.dumps(old_state),))
    conn.commit()

    # WHEN
    loaded = repository.load(match.match_id)

    # THEN
    assert loaded.winner_id is None


def _state_of(conn: sqlite3.Connection, match_id: str) -> str:
    return conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match_id,)
    ).fetchone()[0]


def _finished_match(rematch_id: str | None = None):
    """A PvP match of alice and bob that alice has won."""
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    return replace(match, status="FINISHED", winner_id=_ALICE_ID, rematch_id=rematch_id)


def test_game_be_017_1_s2_given_finished_match_with_rematch_id_when_save_then_load_then_rematch_id_round_trips():  # noqa: E501
    # GIVEN
    conn, repository = _repository_on_memory_db()
    match = _finished_match(rematch_id="m-2")

    # WHEN
    repository.save(match)
    loaded = repository.load(match.match_id)

    # THEN
    assert loaded.rematch_id == "m-2"
    assert loaded.status == "FINISHED"
    assert loaded.winner_id == _ALICE_ID
    assert '"rematch_id": "m-2"' in _state_of(conn, match.match_id)


def _save_without_rematch_id(conn: sqlite3.Connection, match) -> None:
    """Write the match as a row from before GAME-STORY-017 (no rematch_id key)."""
    MatchRepository(conn).save(match)
    state = json.loads(_state_of(conn, match.match_id))
    del state["rematch_id"]
    conn.execute(
        "UPDATE matches SET state = ? WHERE match_id = ?",
        (json.dumps(state), match.match_id),
    )
    conn.commit()


def test_game_be_017_1_s3_given_rows_written_without_rematch_id_when_load_then_rematch_id_none():  # noqa: E501
    # GIVEN
    conn, repository = _repository_on_memory_db()
    finished = _finished_match()
    active = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    _save_without_rematch_id(conn, finished)
    _save_without_rematch_id(conn, active)

    # WHEN
    loaded = [repository.load(finished.match_id), repository.load(active.match_id)]

    # THEN
    assert [match.rematch_id for match in loaded] == [None, None]


def test_game_be_017_2_s1_given_unlinked_finished_match_when_link_rematch_then_rematch_inserted_and_linked():  # noqa: E501
    # GIVEN
    _, repository = _repository_on_memory_db()
    finished = _finished_match()
    repository.save(finished)
    rematch = seat_second_player(new_match(_BOB_ID, "PvP"), _ALICE_ID)

    # WHEN
    linked_id = repository.link_rematch(finished.match_id, rematch)

    # THEN
    assert linked_id == rematch.match_id
    assert repository.load(rematch.match_id) == rematch
    assert repository.load(finished.match_id) == replace(
        finished, rematch_id=rematch.match_id
    )


def test_game_be_017_2_s2_given_finished_match_already_linked_when_link_rematch_then_existing_link_kept_and_no_row_added():  # noqa: E501
    # GIVEN
    conn, repository = _repository_on_memory_db()
    finished = _finished_match(rematch_id="m-2")
    repository.save(finished)
    late_rematch = seat_second_player(new_match(_BOB_ID, "PvP"), _ALICE_ID)

    # WHEN
    linked_id = repository.link_rematch(finished.match_id, late_rematch)

    # THEN
    assert linked_id == "m-2"
    assert conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0] == 1
    with pytest.raises(MatchNotFoundError):
        repository.load(late_rematch.match_id)
    assert repository.load(finished.match_id).rematch_id == "m-2"


def test_game_be_017_2_s3_given_finished_row_without_rematch_id_key_when_link_rematch_then_linked():  # noqa: E501
    # GIVEN
    conn, repository = _repository_on_memory_db()
    finished = _finished_match()
    _save_without_rematch_id(conn, finished)
    rematch = seat_second_player(new_match(_BOB_ID, "PvP"), _ALICE_ID)

    # WHEN
    linked_id = repository.link_rematch(finished.match_id, rematch)

    # THEN
    assert linked_id == rematch.match_id
    assert repository.load(finished.match_id).rematch_id == rematch.match_id


def test_game_be_017_2_s4_given_rematch_with_existing_match_id_when_link_rematch_then_integrity_error_and_link_rolled_back():  # noqa: E501
    # GIVEN
    _, repository = _repository_on_memory_db()
    finished = _finished_match()
    existing = seat_second_player(new_match(_BOB_ID, "PvP"), _ALICE_ID)
    repository.save(finished)
    repository.save(existing)

    # WHEN
    with pytest.raises(sqlite3.IntegrityError):
        repository.link_rematch(finished.match_id, existing)

    # THEN
    assert repository.load(finished.match_id).rematch_id is None
