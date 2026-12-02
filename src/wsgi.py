"""
Gunicorn entry point for the full API.

Reads DATABASE_PATH from the environment (default: /data/tcg.db), runs
migrations on startup, wires the Identity and Game services, and returns the
Flask app.
"""

import os
import sqlite3

from game.match_blueprint import register_match_blueprint
from game.match_repository import MatchRepository
from game.match_service import MatchService
from game.migrations import run_migrations as run_game_migrations
from identity.auth_blueprint import create_app
from identity.auth_service import AuthService
from identity.migrations import run_migrations
from identity.player_repository import PlayerRepository
from identity.token_service import TokenService

database_path = os.environ.get("DATABASE_PATH", "/data/tcg.db")
jwt_secret = os.environ.get("JWT_SECRET", "change-me-in-production")

connection = sqlite3.connect(database_path, check_same_thread=False)
run_migrations(connection)
run_game_migrations(connection)

repository = PlayerRepository(connection)
token_service = TokenService(secret=jwt_secret)
auth_service = AuthService(repository, token_service=token_service)

app = create_app(auth_service=auth_service, token_service=token_service)
register_match_blueprint(app, MatchService(MatchRepository(connection)))
