from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class Player:
    """Identity entity: a registered player (05 §5.2)."""

    player_id: UUID
    username: str
    hashed_password: str
