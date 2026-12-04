class UsernameTakenError(Exception):
    """Raised when a registration attempt uses an already-taken username."""


class InvalidCredentialsError(Exception):
    """Raised when login credentials are invalid."""
