"""GAME-BE-001.3 / GAME-BE-002.1: MatchService create_match and join_match."""

import sqlite3

from game.match_repository import MatchRepository
from game.match_service import MatchService
from game.migrations import run_migrations

_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"


def test_game_be_001_3_s1_given_service_with_repository_when_create_match_then_saved_and_returned():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    repository = MatchRepository(conn)
    service = MatchService(repository)

    # WHEN
    match = service.create_match(_ALICE_ID, "PvC")

    # THEN
    assert repository.load(match.match_id) == match


_BOB_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


def test_game_be_002_1_s1_given_open_pvp_match_when_join_match_then_bob_is_second_participant():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    repository = MatchRepository(conn)
    service = MatchService(repository)
    created = service.create_match(_ALICE_ID, "PvP")

    # WHEN
    joined = service.join_match(created.match_id, _BOB_ID)

    # THEN
    assert joined.players[1].player_id == _BOB_ID
    assert repository.load(created.match_id) == joined
