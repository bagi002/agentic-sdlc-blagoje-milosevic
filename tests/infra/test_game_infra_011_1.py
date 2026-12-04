"""
GAME-INFRA-011.1-S1 smoke test: match state endpoint reachable through the proxy.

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
BASE_URL = "http://localhost:80/api"
MATCH_URL = f"{BASE_URL}/matches/m-unknown"
PROJECT_NAME = "tcg_smoke_game_011"
_PASSWORD = "Secret123"  # pragma: allowlist secret
CREDENTIALS = {"username": "smoke-alice", "password": _PASSWORD}


@pytest.mark.skipif(
    not DOCKER_AVAILABLE, reason="Docker not available in this environment"
)
def test_game_infra_011_1_s1_given_containers_running_when_get_match_with_jwt_then_response_received():  # noqa: E501
    # GIVEN
    # both spa and api containers are running (per IDENTITY-INFRA-001.1)
    subprocess.run(
        ["docker", "compose", "-p", PROJECT_NAME, "up", "--build", "-d"],
        check=True,
        timeout=300,
    )

    try:
        _wait_for_api(timeout=30)
        _post(f"{BASE_URL}/auth/register", CREDENTIALS)
        token = json.loads(_post(f"{BASE_URL}/auth/login", CREDENTIALS).read())["token"]

        # WHEN — GET /api/matches/{id} with a Bearer JWT
        response = _get(MATCH_URL, {"Authorization": f"Bearer {token}"})

        # THEN — the application answered through the proxy: the token was
        # accepted and the match route reported the unknown match.
        assert response.status == 404, f"Unexpected HTTP status: {response.status}"
        body = json.loads(response.read())
        assert body["error"]["code"] == "MATCH_NOT_FOUND"

    finally:
        subprocess.run(
            ["docker", "compose", "-p", PROJECT_NAME, "down", "--volumes"],
            check=False,
            timeout=60,
        )


def _post(url: str, body: dict, headers: dict | None = None):
    """POST a JSON body; return the response, or the HTTPError for 4xx/5xx."""
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", **(headers or {})},
        method="POST",
    )
    try:
        return urllib.request.urlopen(req, timeout=5)  # nosec B310
    except urllib.error.HTTPError as exc:
        return exc


def _get(url: str, headers: dict):
    """GET url; return the response, or the HTTPError for 4xx/5xx."""
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        return urllib.request.urlopen(req, timeout=5)  # nosec B310
    except urllib.error.HTTPError as exc:
        return exc


def _wait_for_api(timeout: int) -> None:
    """Poll the login route until the api answers behind the proxy."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            response = _post(f"{BASE_URL}/auth/login", {})
            if response.status not in (502, 503, 504):
                return
        except Exception:  # nosec B110 - proxy not accepting connections yet
            pass
        time.sleep(1)
    raise AssertionError("The api did not answer through the proxy in time")
