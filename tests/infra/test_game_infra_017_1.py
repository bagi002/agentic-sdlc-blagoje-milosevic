"""
GAME-INFRA-017.1-S1 smoke test: the rematch route is reachable through the proxy.

The api and spa images are started on their own network with a free host port
instead of with docker compose. This keeps the test independent of a stack that
may already be bound to port 80.

Skipped automatically when Docker is not available (e.g. inside the kata-tests
container used by CI unit-test jobs and the postToolUse hook).
"""

import json
import shutil
import subprocess
import time
import urllib.error
import urllib.request

import pytest

DOCKER_AVAILABLE = shutil.which("docker") is not None
NAME = "tcg-smoke-game-017"
API = f"{NAME}-api"
SPA = f"{NAME}-spa"
HOST_PORT = 8087
REMATCH_URL = f"http://localhost:{HOST_PORT}/api/matches/unknown-id/rematch"


@pytest.mark.skipif(
    not DOCKER_AVAILABLE, reason="Docker not available in this environment"
)
def test_game_infra_017_1_s1_given_containers_running_when_rematch_posted_without_jwt_then_401_from_the_api():  # noqa: E501
    # GIVEN
    # both containers are running: the api (gunicorn) and the spa (nginx proxy)
    _docker("build", "-q", "-t", API, ".")
    _docker("build", "-q", "-t", SPA, "./frontend")
    _docker("network", "create", NAME)

    try:
        _docker(
            *("run", "-d", "--rm", "--name", API),
            *("--network", NAME, "--network-alias", "api"),
            *("-e", "DATABASE_PATH=/tmp/tcg.db", API),
            *("gunicorn", "--bind=0.0.0.0:5000", "--chdir=/app/src", "wsgi:app"),
        )
        _docker(
            *("run", "-d", "--rm", "--name", SPA),
            *("--network", NAME, "-p", f"{HOST_PORT}:80", SPA),
        )

        # WHEN — POST /api/matches/unknown-id/rematch without a JWT
        response = _post_until_api_answers(REMATCH_URL, timeout=30)

        # THEN — the Flask API answered, not nginx
        assert response is not None, "No response received from the api"
        assert response.status == 401, f"Unexpected HTTP status: {response.status}"
        error = json.loads(response.read())["error"]
        assert error["code"] == "UNAUTHORIZED"
        assert error["message"]

    finally:
        subprocess.run(["docker", "rm", "-f", SPA, API], check=False, timeout=60)
        subprocess.run(["docker", "network", "rm", NAME], check=False, timeout=60)


def _docker(*args: str) -> None:
    subprocess.run(["docker", *args], check=True, timeout=600)


def _post_until_api_answers(url: str, timeout: int):
    """POST to url every second until the api answers or timeout expires."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            request = urllib.request.Request(url, method="POST")
            return urllib.request.urlopen(request, timeout=3)  # nosec B310
        except urllib.error.HTTPError as exc:
            if exc.code != 502:  # 502: nginx is up, the api is not yet
                return exc
        except Exception:  # nosec B110 - spa not accepting connections yet
            pass
        time.sleep(1)
    return None
