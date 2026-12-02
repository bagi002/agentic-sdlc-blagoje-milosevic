from unittest.mock import MagicMock

import pytest

from identity.auth_blueprint import create_app
from identity.errors import InvalidCredentialsError


@pytest.fixture()
def client_ok():
    """Flask test client where AuthService.login returns a JWT string."""
    mock_service = MagicMock()
    mock_service.login.return_value = "header.payload.signature"
    app = create_app(auth_service=mock_service)
    app.config["TESTING"] = True
    with app.test_client() as client:
        yield client


@pytest.fixture()
def client_invalid():
    """Flask test client where AuthService.login raises InvalidCredentialsError."""
    mock_service = MagicMock()
    mock_service.login.side_effect = InvalidCredentialsError()
    app = create_app(auth_service=mock_service)
    app.config["TESTING"] = True
    with app.test_client() as client:
        yield client


def test_identity_be_002_4_s1_given_valid_credentials_when_login_then_200_with_token(
    client_ok,
):
    # GIVEN
    # Flask test client initialised; AuthService.login returns a token string

    # WHEN
    response = client_ok.post(
        "/auth/login",
        json={"username": "alice", "password": "Secret123"},  # pragma: allowlist secret
    )

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    assert body == {"token": "header.payload.signature"}


def test_identity_be_002_4_s2_given_invalid_credentials_when_login_then_401(
    client_invalid,
):
    # GIVEN
    # AuthService.login raises InvalidCredentialsError

    # WHEN
    response = client_invalid.post(
        "/auth/login",
        json={"username": "alice", "password": "WrongPass"},  # pragma: allowlist secret
    )

    # THEN
    assert response.status_code == 401
    body = response.get_json()
    assert body["error"]["code"] == "INVALID_CREDENTIALS"


def test_identity_be_002_4_s3_given_missing_password_when_login_then_400(client_ok):
    # GIVEN
    # the Flask test client is initialised

    # WHEN
    # POST /auth/login with no password field
    response = client_ok.post(
        "/auth/login",
        json={"username": "alice"},
    )

    # THEN
    assert response.status_code == 400
    body = response.get_json()
    assert "password" in str(body).lower()
