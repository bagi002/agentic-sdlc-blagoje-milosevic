from flask import Blueprint, Flask, current_app, jsonify, request

from identity.auth_service import AuthService
from identity.errors import InvalidCredentialsError, UsernameTakenError

auth_bp = Blueprint("auth", __name__)

_EXT_KEY = "identity.auth_service"


def create_app(auth_service: AuthService) -> Flask:
    """Application factory — stores the service in app.extensions."""
    app = Flask(__name__)
    app.extensions[_EXT_KEY] = auth_service
    app.register_blueprint(auth_bp)
    return app


@auth_bp.route("/auth/register", methods=["POST"])
def register():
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
