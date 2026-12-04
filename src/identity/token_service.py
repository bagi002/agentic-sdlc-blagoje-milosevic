import time
from uuid import UUID

import jwt


class TokenService:
    """Issues HS256-signed JWTs for authenticated players (ADR-003)."""

    def __init__(self, secret: str) -> None:
        self._secret = secret

    def issue_token(self, player_id: UUID) -> str:
        now = int(time.time())
        payload = {
            "sub": str(player_id),
            "iat": now,
            "exp": now + 24 * 3600,
        }
        return jwt.encode(payload, self._secret, algorithm="HS256")

    def verify_token(self, token: str) -> str:
        """Return the `sub` claim (player_id); raise jwt.InvalidTokenError."""
        payload = jwt.decode(token, self._secret, algorithms=["HS256"])
        return payload["sub"]
