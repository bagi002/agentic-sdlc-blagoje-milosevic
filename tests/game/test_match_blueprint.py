"""GAME-BE-001.4 / GAME-BE-002.2: Match Blueprint — POST /matches and join."""

from unittest.mock import MagicMock
from uuid import UUID

import pytest

from game.match import MatchFullError, new_match, seat_second_player
from game.match_blueprint import register_match_blueprint
from identity.auth_blueprint import create_app
from identity.token_service import TokenService

_JWT_SECRET = "match-blueprint-test-secret"  # pragma: allowlist secret
_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"


def _client_for(player_id: str):
    """Yield a Flask test client holding a valid JWT for player_id.

    MatchService is mocked; create_match builds a real new match.
    """
    token_service = TokenService(secret=_JWT_SECRET)
    match_service = MagicMock()
    match_service.create_match.side_effect = new_match
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    register_match_blueprint(app, match_service)
    app.config["TESTING"] = True
    token = token_service.issue_token(UUID(player_id))
    with app.test_client() as client:
        yield client, {"Authorization": f"Bearer {token}"}, match_service


@pytest.fixture()
def alice_client():
    yield from _client_for(_ALICE_ID)


def test_game_be_001_4_s1_given_valid_jwt_when_post_matches_pvc_then_201_for_authenticated_player(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client

    # WHEN
    response = client.post("/matches", json={"mode": "PvC"}, headers=auth_header)

    # THEN
    assert response.status_code == 201
    match_service.create_match.assert_called_once_with(_ALICE_ID, "PvC")
    assert response.get_json()["match_id"]


def test_game_be_001_4_s2_given_valid_jwt_when_post_matches_unknown_mode_then_400(
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client

    # WHEN
    response = client.post("/matches", json={"mode": "solo"}, headers=auth_header)

    # THEN
    assert response.status_code == 400
    assert response.get_json()["error"]["field"] == "mode"
    match_service.create_match.assert_not_called()


_BOB_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


@pytest.fixture()
def bob_client():
    yield from _client_for(_BOB_ID)


def test_game_be_002_2_s1_given_valid_jwt_for_bob_when_post_join_then_200_and_service_called(  # noqa: E501
    bob_client,
):
    # GIVEN
    client, auth_header, match_service = bob_client
    match_service.join_match.return_value = seat_second_player(
        new_match(_ALICE_ID, "PvP"), _BOB_ID
    )

    # WHEN
    response = client.post("/matches/m-1/join", headers=auth_header)

    # THEN
    assert response.status_code == 200
    match_service.join_match.assert_called_once_with("m-1", _BOB_ID)


def test_game_be_002_2_s2_given_service_raises_match_full_when_post_join_then_409_match_full(  # noqa: E501
    bob_client,
):
    # GIVEN
    client, auth_header, match_service = bob_client
    match_service.join_match.side_effect = MatchFullError("m-1")

    # WHEN
    response = client.post("/matches/m-1/join", headers=auth_header)

    # THEN
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "MATCH_FULL"
