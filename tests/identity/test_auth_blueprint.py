from unittest.mock import MagicMock

import pytest

from identity.auth_blueprint import create_app
from identity.errors import UsernameTakenError


@pytest.fixture()
def client_ok():
    """Flask test client where AuthService.register succeeds."""
    mock_service = MagicMock()
    mock_service.register.return_value = None
    app = create_app(auth_service=mock_service)
    app.config["TESTING"] = True
    with app.test_client() as client:
        yield client


@pytest.fixture()
def client_taken():
    """Flask test client where AuthService.register raises UsernameTakenError."""
    mock_service = MagicMock()
    mock_service.register.side_effect = UsernameTakenError("alice")
    app = create_app(auth_service=mock_service)
    app.config["TESTING"] = True
    with app.test_client() as client:
        yield client


def test_identity_be_001_3_s1_given_valid_body_when_register_then_201(client_ok):
    # GIVEN
    # Flask test client initialised; AuthService.register succeeds (no duplicate)

    # WHEN
    response = client_ok.post(
        "/auth/register",
        json={"username": "alice", "password": "Secret123"},  # pragma: allowlist secret
    )

    # THEN
    assert response.status_code == 201
    assert response.get_json() == {}


def test_identity_be_001_3_s2_given_username_taken_when_register_then_409(client_taken):
    # GIVEN
    # AuthService.register raises UsernameTakenError

    # WHEN
    response = client_taken.post(
        "/auth/register",
        json={"username": "alice", "password": "Secret123"},  # pragma: allowlist secret
    )

    # THEN
    assert response.status_code == 409
    body = response.get_json()
    assert body["error"]["code"] == "USERNAME_TAKEN"


def test_identity_be_001_3_s3_given_missing_password_when_register_then_400(client_ok):
    # GIVEN
    # the Flask test client is initialised

    # WHEN
    # POST /auth/register with no password field
    response = client_ok.post(
        "/auth/register",
        json={"username": "alice"},
    )

    # THEN
    assert response.status_code == 400
    body = response.get_json()
    assert "password" in str(body).lower()


@pytest.mark.parametrize("body", [{}, {"username": ""}, {"username": "  "}])
def test_identity_be_001_3_given_missing_or_blank_username_when_register_then_400(
    client_ok, body
):
    # GIVEN
    # a registration body without a usable username

    # WHEN
    response = client_ok.post(
        "/auth/register",
        json={**body, "password": "Secret123"},  # pragma: allowlist secret
    )

    # THEN
    assert response.status_code == 400
    assert response.get_json()["error"] == {
        "code": "MISSING_FIELD",
        "field": "username",
    }
