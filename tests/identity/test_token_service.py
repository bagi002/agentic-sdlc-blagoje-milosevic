import time
from uuid import UUID

import jwt
import pytest

from identity.token_service import TokenService

_SECRET = "test-secret"  # pragma: allowlist secret
_PLAYER_ID = UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")


def test_identity_be_002_2_s1_given_player_id_when_issue_token_then_valid_jwt_with_claims():  # noqa: E501
    # GIVEN
    # JWT_SECRET is a non-empty string; player_id is a known UUID
    service = TokenService(secret=_SECRET)

    # WHEN
    before = int(time.time())
    token = service.issue_token(_PLAYER_ID)
    after = int(time.time())

    # THEN
    # the returned string is a valid HS256 JWT decodable with the same secret
    payload = jwt.decode(token, _SECRET, algorithms=["HS256"])

    # sub equals str(player_id)
    assert payload["sub"] == str(_PLAYER_ID)

    # exp is approximately 24 hours after iat (within a 5-second window for test timing)
    assert payload["iat"] >= before
    assert payload["iat"] <= after
    expected_exp = payload["iat"] + 24 * 3600
    assert abs(payload["exp"] - expected_exp) <= 5


def test_identity_be_002_2_s2_given_wrong_secret_when_decode_then_signature_error():  # noqa: E501
    # GIVEN
    # a token was issued with the correct secret
    service = TokenService(secret="correct-secret")  # pragma: allowlist secret
    token = service.issue_token(_PLAYER_ID)

    # WHEN / THEN
    # decoding with a wrong secret raises a PyJWT signature error
    with pytest.raises(jwt.exceptions.InvalidSignatureError):
        jwt.decode(
            token, "wrong-secret", algorithms=["HS256"]
        )  # pragma: allowlist secret
