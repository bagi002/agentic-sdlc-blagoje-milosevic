"""
IDENTITY-INFRA-004.1-S1 smoke test: a guarded deep link is served by the SPA.

Only the nginx fallback of the spa container is under test, so the spa image
is started on its own on a free host port (the api host name is mapped to the
loopback address so nginx can resolve its proxy upstream). This keeps the test
independent of a stack that may already be bound to port 80.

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
IMAGE = "tcg-spa-smoke-identity-004"
CONTAINER = "tcg-spa-smoke-identity-004"
HOST_PORT = 8084
DEEP_LINK_URL = f"http://localhost:{HOST_PORT}/matches/m-1"


@pytest.mark.skipif(
    not DOCKER_AVAILABLE, reason="Docker not available in this environment"
)
def test_identity_infra_004_1_s1_given_spa_running_when_deep_link_requested_then_spa_index_served():  # noqa: E501
    # GIVEN
    # the spa container (nginx with the built SPA) is running
    subprocess.run(
        ["docker", "build", "-q", "-t", IMAGE, "./frontend"], check=True, timeout=600
    )
    subprocess.run(
        [
            "docker",
            "run",
            "-d",
            "--rm",
            "--name",
            CONTAINER,
            "--add-host",
            "api:127.0.0.1",
            "-p",
            f"{HOST_PORT}:80",
            IMAGE,
        ],
        check=True,
        timeout=60,
    )

    try:
        # WHEN — the guarded deep link is requested directly (browser reload)
        response = _wait_for_spa(DEEP_LINK_URL, timeout=30)

        # THEN — nginx answers with the SPA's index.html, not its own 404
        assert response is not None, "No response received from the spa"
        assert response.status == 200, f"Unexpected HTTP status: {response.status}"
        body = response.read().decode()
        assert '<div id="root">' in body, "Body is not the SPA's index.html"

    finally:
        subprocess.run(["docker", "rm", "-f", CONTAINER], check=False, timeout=60)


def _wait_for_spa(url: str, timeout: int):
    """GET url every second until nginx answers or timeout expires."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            return urllib.request.urlopen(url, timeout=3)  # nosec B310
        except urllib.error.HTTPError as exc:
            # nginx answered (e.g. its own 404): return it for the assertions.
            return exc
        except Exception:  # nosec B110 - spa not accepting connections yet
            time.sleep(1)
    return None
