"""
GAME-INFRA-001.1-S1 smoke test: create-match endpoint reachable through the proxy.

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
MATCHES_URL = "http://localhost:80/api/matches"
PROJECT_NAME = "tcg_smoke_game_001"


@pytest.mark.skipif(
    not DOCKER_AVAILABLE, reason="Docker not available in this environment"
)
def test_game_infra_001_1_s1_given_containers_running_when_post_matches_then_response_received():  # noqa: E501
    # GIVEN
    # both spa and api containers are running (per IDENTITY-INFRA-001.1)
    subprocess.run(
        ["docker", "compose", "-p", PROJECT_NAME, "up", "--build", "-d"],
        check=True,
        timeout=300,
    )

    try:
        # WHEN — POST /api/matches with a JSON body (no token)
        response = _wait_for_endpoint(MATCHES_URL, timeout=30)

        # THEN — the application answered through the proxy: the match route
        # exists and require_auth rejected the token-less request.
        assert response is not None, "No response received from /api/matches"
        assert response.status == 401, f"Unexpected HTTP status: {response.status}"
        body = json.loads(response.read())
        assert body["error"]["code"] == "UNAUTHORIZED"

    finally:
        subprocess.run(
            ["docker", "compose", "-p", PROJECT_NAME, "down", "--volumes"],
            check=False,
            timeout=60,
        )


def _wait_for_endpoint(url: str, timeout: int):
    """POST to url every second until the application responds or timeout expires."""
    deadline = time.monotonic() + timeout
    payload = b'{"mode": "PvC"}'
    headers = {"Content-Type": "application/json"}
    while time.monotonic() < deadline:
        try:
            req = urllib.request.Request(
                url, data=payload, headers=headers, method="POST"
            )
            with urllib.request.urlopen(req, timeout=3) as resp:
                return resp
        except urllib.error.HTTPError as exc:
            if exc.code in (502, 503, 504):  # proxy up, api not ready yet
                time.sleep(1)
                continue
            return exc
        except Exception:
            time.sleep(1)
    return None
