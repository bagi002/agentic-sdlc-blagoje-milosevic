"""GAME-BE-001.3: MatchService.create_match builds and persists a match."""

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
