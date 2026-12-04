"""Match routes.

GAME-BE-001.4 / 002.2 / 004.4 / 005.3 / 011.2 / 012.1 / 014.1 / 017.1 /
017.4 / 018.2 / 019.3.
"""

from dataclasses import replace
from unittest.mock import MagicMock
from uuid import UUID

import pytest

from game.match import (
    CannotJoinOwnMatchError,
    Card,
    CardPlayed,
    MatchFinishedError,
    MatchFullError,
    MatchNotFinishedError,
    MatchNotFoundError,
    NotParticipantError,
    NotYourTurnError,
    PlayerDamaged,
    TurnEnded,
    WaitingForOpponentError,
    new_match,
    seat_second_player,
    take_card_from_hand,
)
from game.match_blueprint import register_match_blueprint
from game.turn_engine import InsufficientManaError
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


def test_game_be_004_4_s1_given_service_returns_match_with_events_when_post_cards_then_200_with_state_and_events(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    alice, bob = match.players
    match_service.play_card.return_value = replace(
        match,
        phase="PLAY",
        players=(replace(alice, mana=1), replace(bob, health=28)),
        events=(
            CardPlayed(player_id=_ALICE_ID, mana_cost=2),
            PlayerDamaged(player_id=_BOB_ID, damage=2, health=28),
        ),
    )

    # WHEN
    response = client.post(
        "/matches/m-1/cards", json={"card_index": 0}, headers=auth_header
    )

    # THEN
    assert response.status_code == 200
    match_service.play_card.assert_called_once_with("m-1", _ALICE_ID, 0, "opponent")
    body = response.get_json()
    assert body["players"][0]["mana"] == 1
    assert body["players"][1]["health"] == 28
    assert [event["type"] for event in body["events"]] == [
        "CardPlayed",
        "PlayerDamaged",
    ]


def test_game_be_004_4_s2_given_service_raises_insufficient_mana_when_post_cards_then_422_insufficient_mana(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match_service.play_card.side_effect = InsufficientManaError("m-1")

    # WHEN
    response = client.post(
        "/matches/m-1/cards", json={"card_index": 0}, headers=auth_header
    )

    # THEN
    assert response.status_code == 422
    assert response.get_json()["error"]["code"] == "INSUFFICIENT_MANA"


def test_game_be_004_4_s3_given_service_raises_not_your_turn_when_post_cards_then_403_not_your_turn(  # noqa: E501
    bob_client,
):
    # GIVEN
    client, auth_header, match_service = bob_client
    match_service.play_card.side_effect = NotYourTurnError("m-1")

    # WHEN
    response = client.post(
        "/matches/m-1/cards", json={"card_index": 0}, headers=auth_header
    )

    # THEN
    assert response.status_code == 403
    assert response.get_json()["error"]["code"] == "NOT_YOUR_TURN"


def test_game_be_004_4_s4_given_valid_jwt_when_post_cards_with_non_integer_card_index_then_400_naming_card_index(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client

    # WHEN
    response = client.post(
        "/matches/m-1/cards", json={"card_index": "two"}, headers=auth_header
    )

    # THEN
    assert response.status_code == 400
    assert response.get_json()["error"]["field"] == "card_index"
    match_service.play_card.assert_not_called()


def test_game_be_004_4_s5_given_service_raises_match_finished_when_post_cards_then_409_match_finished(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match_service.play_card.side_effect = MatchFinishedError("m-1")

    # WHEN
    response = client.post(
        "/matches/m-1/cards", json={"card_index": 0}, headers=auth_header
    )

    # THEN
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "MATCH_FINISHED"


def test_game_be_005_3_s1_given_service_returns_match_with_turn_ended_when_post_end_turn_then_200_with_turn_ended(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    match_service.end_turn.return_value = replace(
        match,
        phase="PLAY",
        active_player_id=_BOB_ID,
        events=(TurnEnded(player_id=_ALICE_ID),),
    )

    # WHEN
    response = client.post("/matches/m-1/end-turn", headers=auth_header)

    # THEN
    assert response.status_code == 200
    match_service.end_turn.assert_called_once_with("m-1", _ALICE_ID)
    assert [event["type"] for event in response.get_json()["events"]] == ["TurnEnded"]


def test_game_be_005_3_s2_given_service_raises_not_your_turn_when_post_end_turn_then_403_not_your_turn(  # noqa: E501
    bob_client,
):
    # GIVEN
    client, auth_header, match_service = bob_client
    match_service.end_turn.side_effect = NotYourTurnError("m-1")

    # WHEN
    response = client.post("/matches/m-1/end-turn", headers=auth_header)

    # THEN
    assert response.status_code == 403
    assert response.get_json()["error"]["code"] == "NOT_YOUR_TURN"


def test_game_be_011_2_s1_given_bob_holds_cards_5_7_when_alice_gets_match_then_200_and_opponent_has_hand_size_2_and_no_hand(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    alice, bob = match.players
    match_service.get_match.return_value = replace(
        match, players=(alice, replace(bob, hand=(Card(5), Card(7))))
    )

    # WHEN
    response = client.get("/matches/m-1", headers=auth_header)

    # THEN
    assert response.status_code == 200
    match_service.get_match.assert_called_once_with("m-1", _ALICE_ID)
    opponent = next(
        p for p in response.get_json()["players"] if p["player_id"] == _BOB_ID
    )
    assert opponent["hand_size"] == 2
    assert "hand" not in opponent


def test_game_be_012_1_s5_given_service_raises_cannot_join_own_match_when_post_join_then_409_cannot_join_own_match(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match_service.join_match.side_effect = CannotJoinOwnMatchError("m-1")

    # WHEN
    response = client.post("/matches/m-1/join", headers=auth_header)

    # THEN
    assert response.status_code == 409
    error = response.get_json()["error"]
    assert error["code"] == "CANNOT_JOIN_OWN_MATCH"
    assert error["message"]


def test_game_be_014_1_s9_given_finished_match_won_by_alice_when_bob_gets_it_and_plays_in_active_match_then_every_response_has_winner_id(  # noqa: E501
    bob_client,
):
    # GIVEN
    client, auth_header, match_service = bob_client
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    match_service.get_match.return_value = replace(
        match, status="FINISHED", winner_id=_ALICE_ID
    )
    match_service.play_card.return_value = match

    # WHEN
    get_response = client.get("/matches/m-1", headers=auth_header)
    post_response = client.post(
        "/matches/m-2/cards", json={"card_index": 0}, headers=auth_header
    )

    # THEN
    finished = get_response.get_json()
    assert finished["status"] == "FINISHED"
    assert finished["winner_id"] == _ALICE_ID
    assert finished["events"] == []
    assert post_response.get_json()["winner_id"] is None


def test_game_be_018_2_s4_given_service_raises_waiting_for_opponent_when_post_cards_then_409_waiting_for_opponent(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match_service.play_card.side_effect = WaitingForOpponentError("m-1")

    # WHEN
    response = client.post(
        "/matches/m-1/cards", json={"card_index": 0}, headers=auth_header
    )

    # THEN
    assert response.status_code == 409
    error = response.get_json()["error"]
    assert error["code"] == "WAITING_FOR_OPPONENT"
    assert error["message"]


def test_game_be_017_1_s4_given_finished_match_with_rematch_and_active_match_when_get_and_post_cards_then_both_contain_rematch_id(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    match_service.get_match.return_value = replace(
        match, status="FINISHED", winner_id=_ALICE_ID, rematch_id="m-2"
    )
    match_service.play_card.return_value = match

    # WHEN
    get_response = client.get("/matches/m-1", headers=auth_header)
    post_response = client.post(
        "/matches/m-3/cards", json={"card_index": 0}, headers=auth_header
    )

    # THEN
    assert get_response.get_json()["rematch_id"] == "m-2"
    assert post_response.get_json()["rematch_id"] is None


def test_game_be_017_4_s1_given_created_rematch_when_alice_posts_rematch_then_201_with_match_view_for_alice(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    new = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    match_service.rematch.return_value = (new, True)

    # WHEN
    response = client.post("/matches/m-1/rematch", headers=auth_header)

    # THEN
    assert response.status_code == 201
    body = response.get_json()
    assert body["match_id"] == new.match_id
    assert body["winner_id"] is None
    assert body["rematch_id"] is None
    alice, bob = body["players"]
    assert len(alice["hand"]) == 3
    assert "hand" not in bob
    assert bob["hand_size"] == 3
    match_service.rematch.assert_called_once_with("m-1", _ALICE_ID)


def test_game_be_017_4_s2_given_existing_rematch_when_bob_posts_rematch_then_200_with_match_view_for_bob(  # noqa: E501
    bob_client,
):
    # GIVEN
    client, auth_header, match_service = bob_client
    existing = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    match_service.rematch.return_value = (existing, False)

    # WHEN
    response = client.post("/matches/m-1/rematch", headers=auth_header)

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    assert body["match_id"] == existing.match_id
    alice, bob = body["players"]
    assert "hand" not in alice
    assert len(bob["hand"]) == 3


def test_game_be_017_4_s3_given_match_not_finished_error_when_post_rematch_then_409_match_not_finished(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match_service.rematch.side_effect = MatchNotFinishedError("m-1")

    # WHEN
    response = client.post("/matches/m-1/rematch", headers=auth_header)

    # THEN
    assert response.status_code == 409
    error = response.get_json()["error"]
    assert error["code"] == "MATCH_NOT_FINISHED"
    assert error["message"]


_CHARLIE_ID = "cccccccc-cccc-cccc-cccc-cccccccccccc"


@pytest.fixture()
def charlie_client():
    yield from _client_for(_CHARLIE_ID)


def test_game_be_017_4_s4_given_not_participant_and_not_found_errors_when_charlie_posts_rematch_then_403_and_404(  # noqa: E501
    charlie_client,
):
    # GIVEN
    errors = {
        "m-1": NotParticipantError("m-1"),
        "unknown-id": MatchNotFoundError("unknown-id"),
    }

    def raise_error(match_id, _player_id):
        raise errors[match_id]

    client, auth_header, match_service = charlie_client
    match_service.rematch.side_effect = raise_error

    # WHEN
    forbidden = client.post("/matches/m-1/rematch", headers=auth_header)
    missing = client.post("/matches/unknown-id/rematch", headers=auth_header)

    # THEN
    assert forbidden.status_code == 403
    assert forbidden.get_json()["error"]["code"] == "NOT_PARTICIPANT"
    assert missing.status_code == 404
    assert missing.get_json()["error"]["code"] == "MATCH_NOT_FOUND"


def test_game_be_017_4_s5_given_no_authorization_header_when_post_rematch_then_401_and_service_not_called(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, _, match_service = alice_client

    # WHEN
    response = client.post("/matches/m-1/rematch")

    # THEN
    assert response.status_code == 401
    match_service.rematch.assert_not_called()


def test_game_be_004_4_given_card_index_beyond_the_hand_when_post_cards_then_400_naming_card_index(  # noqa: E501
    alice_client,
):
    # GIVEN — the real domain rule: the opening hand has 3 cards
    client, auth_header, match_service = alice_client
    match = new_match(_ALICE_ID, "PvC")
    match_service.play_card.side_effect = lambda _id, _player, index, _target: (
        take_card_from_hand(match, index)
    )

    # WHEN
    response = client.post(
        "/matches/m-1/cards", json={"card_index": 3}, headers=auth_header
    )

    # THEN
    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "INVALID_FIELD"
    assert response.get_json()["error"]["field"] == "card_index"


def test_game_be_019_3_s2_given_valid_jwt_when_post_cards_with_target_both_then_400_invalid_field_target(  # noqa: E501
    alice_client,
):
    # GIVEN
    client, auth_header, match_service = alice_client
    match_service.play_card.return_value = new_match(_ALICE_ID, "PvC")

    # WHEN
    response = client.post(
        "/matches/m-1/cards",
        json={"card_index": 0, "target": "both"},
        headers=auth_header,
    )

    # THEN
    assert response.status_code == 400
    error = response.get_json()["error"]
    assert (error["code"], error["field"]) == ("INVALID_FIELD", "target")
    match_service.play_card.assert_not_called()
