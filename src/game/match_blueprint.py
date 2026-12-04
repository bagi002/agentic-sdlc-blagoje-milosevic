from dataclasses import asdict

from flask import Blueprint, Flask, current_app, g, jsonify, request

from game.match import (
    CannotJoinOwnMatchError,
    CardNotInHandError,
    Match,
    MatchFinishedError,
    MatchFullError,
    MatchNotFinishedError,
    MatchNotFoundError,
    NotParticipantError,
    NotYourTurnError,
    PlayerState,
    WaitingForOpponentError,
)
from game.match_service import MatchService
from game.turn_engine import InsufficientManaError
from identity.auth_blueprint import require_auth

match_bp = Blueprint("matches", __name__)

_EXT_KEY = "game.match_service"
_MODES = ("PvP", "PvC")
_TARGETS = ("opponent", "self")


def register_match_blueprint(app: Flask, match_service: MatchService) -> None:
    """Store the MatchService in app.extensions and mount the Match Blueprint."""
    app.extensions[_EXT_KEY] = match_service
    app.register_blueprint(match_bp)


@match_bp.route("/matches", methods=["POST"])
@require_auth
def create_match():
    match_service: MatchService = current_app.extensions[_EXT_KEY]
    body = request.get_json(silent=True) or {}
    mode = body.get("mode")
    if mode not in _MODES:
        return _invalid_field("mode", "mode must be 'PvP' or 'PvC'.")
    match = match_service.create_match(g.player_id, mode)
    return jsonify(_match_view(match, g.player_id)), 201


@match_bp.route("/matches/<match_id>", methods=["GET"])
@require_auth
def get_match(match_id: str):
    match_service: MatchService = current_app.extensions[_EXT_KEY]
    match = match_service.get_match(match_id, g.player_id)
    return jsonify(_match_view(match, g.player_id)), 200


@match_bp.route("/matches/<match_id>/join", methods=["POST"])
@require_auth
def join_match(match_id: str):
    match_service: MatchService = current_app.extensions[_EXT_KEY]
    match = match_service.join_match(match_id, g.player_id)
    return jsonify(_match_view(match, g.player_id)), 200


@match_bp.route("/matches/<match_id>/cards", methods=["POST"])
@require_auth
def play_card(match_id: str):
    match_service: MatchService = current_app.extensions[_EXT_KEY]
    body = request.get_json(silent=True) or {}
    card_index = body.get("card_index")
    if not _is_non_negative_int(card_index):
        return _invalid_field(
            "card_index", "card_index must be a non-negative integer."
        )
    target = body.get("target", "opponent")
    if target not in _TARGETS:
        return _invalid_field("target", "target must be 'opponent' or 'self'.")
    match = match_service.play_card(match_id, g.player_id, card_index, target)
    return jsonify(_match_view(match, g.player_id)), 200


def _is_non_negative_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


@match_bp.route("/matches/<match_id>/end-turn", methods=["POST"])
@require_auth
def end_turn(match_id: str):
    match_service: MatchService = current_app.extensions[_EXT_KEY]
    match = match_service.end_turn(match_id, g.player_id)
    return jsonify(_match_view(match, g.player_id)), 200


@match_bp.route("/matches/<match_id>/rematch", methods=["POST"])
@require_auth
def rematch(match_id: str):
    match_service: MatchService = current_app.extensions[_EXT_KEY]
    match, created = match_service.rematch(match_id, g.player_id)
    return jsonify(_match_view(match, g.player_id)), 201 if created else 200


@match_bp.errorhandler(MatchNotFoundError)
def _match_not_found(_error: MatchNotFoundError):
    return _error_response("MATCH_NOT_FOUND", "No match exists with this id.", 404)


@match_bp.errorhandler(MatchFullError)
def _match_full(_error: MatchFullError):
    return _error_response("MATCH_FULL", "The match already has two players.", 409)


@match_bp.errorhandler(CannotJoinOwnMatchError)
def _cannot_join_own_match(_error: CannotJoinOwnMatchError):
    return _error_response(
        "CANNOT_JOIN_OWN_MATCH", "You are already a player in this match.", 409
    )


@match_bp.errorhandler(MatchFinishedError)
def _match_finished(_error: MatchFinishedError):
    return _error_response("MATCH_FINISHED", "The match is already finished.", 409)


@match_bp.errorhandler(MatchNotFinishedError)
def _match_not_finished(_error: MatchNotFinishedError):
    return _error_response("MATCH_NOT_FINISHED", "The match is not finished yet.", 409)


@match_bp.errorhandler(NotParticipantError)
def _not_participant(_error: NotParticipantError):
    return _error_response(
        "NOT_PARTICIPANT", "You are not a participant of this match.", 403
    )


@match_bp.errorhandler(WaitingForOpponentError)
def _waiting_for_opponent(_error: WaitingForOpponentError):
    return _error_response(
        "WAITING_FOR_OPPONENT", "No opponent has joined this match yet.", 409
    )


@match_bp.errorhandler(NotYourTurnError)
def _not_your_turn(_error: NotYourTurnError):
    return _error_response("NOT_YOUR_TURN", "It is not your turn.", 403)


@match_bp.errorhandler(CardNotInHandError)
def _card_not_in_hand(_error: CardNotInHandError):
    return _invalid_field("card_index", "No card in your hand has this index.")


@match_bp.errorhandler(InsufficientManaError)
def _insufficient_mana(_error: InsufficientManaError):
    return _error_response(
        "INSUFFICIENT_MANA", "Not enough mana to play this card.", 422
    )


def _invalid_field(field: str, message: str):
    """400 envelope naming the offending field (08 §8.4)."""
    error = {"code": "INVALID_FIELD", "field": field, "message": message}
    return jsonify({"error": error}), 400


def _error_response(code: str, message: str, status: int):
    return jsonify({"error": {"code": code, "message": message}}), status


def _match_view(match: Match, viewer_id: str) -> dict:
    """Serialise the match for the requesting player (08 §8.1 Hand visibility)."""
    return {
        "match_id": match.match_id,
        "mode": match.mode,
        "status": match.status,
        "phase": match.phase,
        "active_player_id": match.active_player_id,
        "winner_id": match.winner_id,
        "rematch_id": match.rematch_id,
        "players": [_player_view(player, viewer_id) for player in match.players],
        "events": [_event_view(event) for event in match.events],
    }


def _event_view(event) -> dict:
    """Domain events are returned in the response, never persisted (08 §8.5)."""
    return {"type": type(event).__name__, **asdict(event)}


def _player_view(player: PlayerState, viewer_id: str) -> dict:
    """Only the viewer's own hand card values are exposed; the opponent's
    hand is reduced to its size (08 §8.1)."""
    view = {
        "player_id": player.player_id,
        "health": player.health,
        "mana_slots": player.mana_slots,
        "mana": player.mana,
        "hand_size": len(player.hand),
        "deck_size": len(player.deck),
    }
    if player.player_id == viewer_id:
        view["hand"] = [{"mana_cost": card.mana_cost} for card in player.hand]
    return view
