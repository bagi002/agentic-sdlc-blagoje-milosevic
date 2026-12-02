"""
IDENTITY-INFRA-002.1-S1 smoke test.

Skipped automatically when Docker is not available (e.g. inside the kata-tests
container used by CI unit-test jobs and the postToolUse hook).
"""

import shutil
import subprocess
import time
import urllib.error
import urllib.request

import pytest

DOCKER_AVAILABLE = shutil.which("docker") is not None
LOGIN_URL = "http://localhost:80/api/auth/login"
COMPOSE_FILE = "docker-compose.yml"
PROJECT_NAME = "tcg_smoke_002"


@pytest.mark.skipif(
    not DOCKER_AVAILABLE, reason="Docker not available in this environment"
)
def test_identity_infra_002_1_s1_given_containers_running_when_login_posted_then_response_received():  # noqa: E501
    # GIVEN
    # both spa and api containers are running (per IDENTITY-INFRA-001.1)

    # WHEN — bring both containers up and POST to the login endpoint
    subprocess.run(
        ["docker", "compose", "-p", PROJECT_NAME, "up", "--build", "-d"],
        check=True,
        timeout=120,
    )

    try:
        # wait for the stack to become ready (up to 30 s)
        response = _wait_for_endpoint(LOGIN_URL, timeout=30)

        # THEN — any HTTP status from the application confirms the proxy path is live
        assert response is not None, "No response received from the login endpoint"
        assert response.status < 600, f"Unexpected HTTP status: {response.status}"

    finally:
        subprocess.run(
            ["docker", "compose", "-p", PROJECT_NAME, "down", "--volumes"],
            check=False,
            timeout=60,
        )


def _wait_for_endpoint(url: str, timeout: int):
    """POST to url every second until it responds or timeout expires."""
    deadline = time.monotonic() + timeout
    payload = (
        b'{"username": "probe", "password": "Probe123"}'  # pragma: allowlist secret
    )
    headers = {"Content-Type": "application/json"}
    while time.monotonic() < deadline:
        try:
            req = urllib.request.Request(
                url, data=payload, headers=headers, method="POST"
            )
            with urllib.request.urlopen(req, timeout=3) as resp:
                return resp
        except urllib.error.HTTPError as exc:
            # An HTTP error from the app (4xx/5xx) is still a valid application
            # response — the proxy path is live.
            return exc
        except Exception:
            time.sleep(1)
    return None
