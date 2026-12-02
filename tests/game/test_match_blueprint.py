"""GAME-BE-001.4: Match Blueprint — POST /matches."""

from unittest.mock import MagicMock
from uuid import UUID

import pytest

from game.match import new_match
from game.match_blueprint import register_match_blueprint
from identity.auth_blueprint import create_app
from identity.token_service import TokenService

_JWT_SECRET = "match-blueprint-test-secret"  # pragma: allowlist secret
_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"


@pytest.fixture()
def alice_client():
    """Flask test client holding a valid JWT for alice; MatchService is mocked."""
    token_service = TokenService(secret=_JWT_SECRET)
    match_service = MagicMock()
    match_service.create_match.side_effect = new_match
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    register_match_blueprint(app, match_service)
    app.config["TESTING"] = True
    token = token_service.issue_token(UUID(_ALICE_ID))
    with app.test_client() as client:
        yield client, {"Authorization": f"Bearer {token}"}, match_service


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
