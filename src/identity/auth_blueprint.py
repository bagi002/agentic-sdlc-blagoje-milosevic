from flask import Blueprint, Flask, jsonify, request

from identity.auth_service import AuthService
from identity.errors import UsernameTakenError

auth_bp = Blueprint("auth", __name__)
_auth_service: AuthService | None = None


def create_app(auth_service: AuthService) -> Flask:
    """Application factory — wires the auth blueprint to a service instance."""
    global _auth_service
    _auth_service = auth_service
    app = Flask(__name__)
    app.register_blueprint(auth_bp)
    return app


@auth_bp.route("/auth/register", methods=["POST"])
def register():
    body = request.get_json(silent=True) or {}

    username = body.get("username")
    password = body.get("password")

    if not password:
        return (
            jsonify({"error": {"code": "MISSING_FIELD", "field": "password"}}),
            400,
        )

    try:
        _auth_service.register(username, password)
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
