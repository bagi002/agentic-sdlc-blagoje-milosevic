from functools import wraps

import jwt
from flask import Blueprint, Flask, current_app, g, jsonify, request

from identity.auth_service import AuthService
from identity.errors import InvalidCredentialsError, UsernameTakenError

auth_bp = Blueprint("auth", __name__)

_EXT_KEY = "identity.auth_service"
_JWT_EXT_KEY = "identity.jwt_service"


def create_app(auth_service: AuthService, token_service=None) -> Flask:
    """Application factory — stores the services in app.extensions."""
    app = Flask(__name__)
    app.extensions[_EXT_KEY] = auth_service
    app.extensions[_JWT_EXT_KEY] = token_service
    app.register_blueprint(auth_bp)
    return app


def require_auth(view):
    """Reject the request with 401 unless it carries a valid Bearer JWT (08 §8.1)."""

    @wraps(view)
    def wrapper(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return _unauthorized()
        token_service = current_app.extensions[_JWT_EXT_KEY]
        try:
            g.player_id = token_service.verify_token(header.removeprefix("Bearer "))
        except jwt.InvalidTokenError:
            return _unauthorized()
        return view(*args, **kwargs)

    return wrapper


def _unauthorized():
    return (
        jsonify(
            {
                "error": {
                    "code": "UNAUTHORIZED",
                    "message": "A valid bearer token is required.",
                }
            }
        ),
        401,
    )


@auth_bp.route("/auth/register", methods=["POST"])
def register():
    auth_service: AuthService = current_app.extensions[_EXT_KEY]
    body = request.get_json(silent=True) or {}

    username = body.get("username")
    password = body.get("password")

    if not username or not username.strip():
        return (
            jsonify({"error": {"code": "MISSING_FIELD", "field": "username"}}),
            400,
        )

    if not password:
        return (
            jsonify({"error": {"code": "MISSING_FIELD", "field": "password"}}),
            400,
        )

    try:
        auth_service.register(username, password)
    except UsernameTakenError:
        return (
            jsonify(
                {
                    "error": {
                        "code": "USERNAME_TAKEN",
                        "message": f"Username '{username}' is already taken.",
                    }
                }
            ),
            409,
        )

    return jsonify({}), 201


@auth_bp.route("/auth/login", methods=["POST"])
def login():
    auth_service: AuthService = current_app.extensions[_EXT_KEY]
    body = request.get_json(silent=True) or {}

    username = body.get("username")
    password = body.get("password")

    if not password:
        return (
            jsonify({"error": {"code": "MISSING_FIELD", "field": "password"}}),
            400,
        )

    try:
        token = auth_service.login(username, password)
    except InvalidCredentialsError:
        return (
            jsonify(
                {
                    "error": {
                        "code": "INVALID_CREDENTIALS",
                        "message": "Invalid username or password.",
                    }
                }
            ),
            401,
        )

    return jsonify({"token": token}), 200
