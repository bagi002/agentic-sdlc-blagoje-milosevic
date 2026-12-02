#!/usr/bin/env bash
# Start, stop or inspect the Trading Card Game locally with Docker Compose.
#
#   ./start.sh          build and start the game (spa + api) and print the links
#   ./start.sh stop     stop the containers (the SQLite data on the tcg_data volume is kept)
#   ./start.sh logs     follow the container logs
#   ./start.sh status   show the container status
set -euo pipefail

cd "$(dirname "$0")"

URL="http://localhost"
DOCS_URL="https://bagi002.github.io/agentic-sdlc-blagoje-milosevic/"
BUILD_LOG="${TMPDIR:-/tmp}/tcg-start.log"

require() {
    if ! command -v docker >/dev/null 2>&1; then
        echo "Docker is not installed: https://docs.docker.com/get-docker/" >&2
        exit 1
    fi
    if ! docker compose version >/dev/null 2>&1; then
        echo "Docker Compose v2 is not available (docker compose)." >&2
        exit 1
    fi
}

progress() {
    # Overwrite the same terminal line, so only the final links stay on screen.
    printf '\r\033[K%s' "$1"
}

fail() {
    printf '\r\033[K'
    echo "$1" >&2
    echo "Build and start log: $BUILD_LOG" >&2
    tail -n 20 "$BUILD_LOG" >&2 || true
    exit 1
}

start() {
    require

    # The signing key is injected at runtime and never committed (architecture §7.3, §8.1).
    if [ -z "${JWT_SECRET:-}" ]; then
        JWT_SECRET="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
    fi
    export JWT_SECRET

    progress "Building and starting the Trading Card Game (this can take a minute)..."
    docker compose up --build -d >"$BUILD_LOG" 2>&1 || fail "Docker Compose could not build or start the game."

    for i in $(seq 1 60); do
        if curl -fs -o /dev/null "$URL"; then
            printf '\r\033[K'
            cat <<EOF

  Trading Card Game is running

    Play        $URL
    Register    $URL/register
    Log in      $URL/login
    Matches     $URL/matches      (after logging in)
    API         $URL/api
    Docs        $DOCS_URL

  Stop it with ./start.sh stop

EOF
            return 0
        fi
        progress "Waiting for the game to answer on $URL ... ${i}s"
        sleep 1
    done
    fail "The game did not answer within 60 seconds."
}

case "${1:-start}" in
    start)
        start
        exit 0
        ;;
esac

# stop / logs / status do not need the signing key; set a placeholder so
# Docker Compose does not warn about the unset variable.
export JWT_SECRET="${JWT_SECRET:-unused}"

case "${1:-start}" in
    stop) require; docker compose down ;;
    logs) require; docker compose logs -f ;;
    status) require; docker compose ps ;;
    *)
        echo "Usage: $0 [start|stop|logs|status]" >&2
        exit 2
        ;;
esac
