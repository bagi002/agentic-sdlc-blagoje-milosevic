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

database_path = os.environ.get("DATABASE_PATH", "/data/tcg.db")

connection = sqlite3.connect(database_path, check_same_thread=False)
run_migrations(connection)

repository = PlayerRepository(connection)
auth_service = AuthService(repository)

app = create_app(auth_service=auth_service)
