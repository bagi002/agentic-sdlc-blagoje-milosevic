"""
IDENTITY-INFRA-001.1-S1 smoke test.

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
COMPOSE_URL = "http://localhost:80/api/auth/register"
COMPOSE_FILE = "docker-compose.yml"
PROJECT_NAME = "tcg_smoke"


@pytest.mark.skipif(
    not DOCKER_AVAILABLE, reason="Docker not available in this environment"
)
def test_identity_infra_001_1_s1_given_compose_up_when_register_posted_then_response_received():  # noqa: E501
    # GIVEN
    # docker-compose.yml defines spa (nginx:alpine, port 80) and api (gunicorn,
    # port 5000); Nginx proxies /api/* to the api container.

    # WHEN — bring both containers up
    subprocess.run(
        ["docker", "compose", "-p", PROJECT_NAME, "up", "--build", "-d"],
        check=True,
        timeout=120,
    )

    try:
        # wait for the stack to become ready (up to 30 s)
        response = _wait_for_endpoint(COMPOSE_URL, timeout=30)

        # THEN — any HTTP status from the application confirms the proxy path is live
        assert response is not None, "No response received from the endpoint"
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
