"""
Gunicorn entry point for the full API.

Reads DATABASE_PATH from the environment (default: /data/tcg.db), runs
migrations on startup, wires the Identity services, and returns the Flask app.
"""

import os
import sqlite3

from identity.auth_blueprint import create_app
from identity.auth_service import AuthService
from identity.migrations import run_migrations
from identity.player_repository import PlayerRepository
from identity.token_service import TokenService

database_path = os.environ.get("DATABASE_PATH", "/data/tcg.db")
jwt_secret = os.environ.get("JWT_SECRET", "change-me-in-production")

connection = sqlite3.connect(database_path, check_same_thread=False)
run_migrations(connection)

repository = PlayerRepository(connection)
token_service = TokenService(secret=jwt_secret)
auth_service = AuthService(repository, token_service=token_service)

app = create_app(auth_service=auth_service)
