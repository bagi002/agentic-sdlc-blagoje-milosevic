from flask import Blueprint, Flask, current_app, g, jsonify, request

from game.match_service import MatchService
from identity.auth_blueprint import require_auth

match_bp = Blueprint("matches", __name__)

_EXT_KEY = "game.match_service"


def register_match_blueprint(app: Flask, match_service: MatchService) -> None:
    """Store the MatchService in app.extensions and mount the Match Blueprint."""
    app.extensions[_EXT_KEY] = match_service
    app.register_blueprint(match_bp)


@match_bp.route("/matches", methods=["POST"])
@require_auth
def create_match():
    match_service: MatchService = current_app.extensions[_EXT_KEY]
    body = request.get_json(silent=True) or {}
    match = match_service.create_match(g.player_id, body.get("mode"))
    return jsonify({"match_id": match.match_id}), 201
