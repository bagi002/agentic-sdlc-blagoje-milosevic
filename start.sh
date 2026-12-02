#!/usr/bin/env bash
# Start, stop or inspect the Trading Card Game locally with Docker Compose.
#
#   ./start.sh          build and start the game (spa + api), then open http://localhost
#   ./start.sh stop     stop the containers (the SQLite data on the tcg_data volume is kept)
#   ./start.sh logs     follow the container logs
#   ./start.sh status   show the container status
set -euo pipefail

cd "$(dirname "$0")"

URL="http://localhost"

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

jwt_secret() {
    # The signing key is injected at runtime and never committed (architecture §7.3, §8.1).
    if [ -z "${JWT_SECRET:-}" ]; then
        JWT_SECRET="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
        echo "JWT_SECRET not set: generated a random one for this run."
    fi
    export JWT_SECRET
}

start() {
    require
    jwt_secret
    echo "Building and starting the containers (spa, api)..."
    docker compose up --build -d

    echo -n "Waiting for the game to answer on $URL "
    for _ in $(seq 1 60); do
        if curl -fs -o /dev/null "$URL"; then
            echo
            echo "The Trading Card Game is running: $URL"
            echo "Register, log in, create a match (vs. Computer or vs. Player) and play."
            echo "Stop it with: ./start.sh stop"
            return 0
        fi
        echo -n "."
        sleep 1
    done
    echo
    echo "The game did not answer within 60 seconds. Check the logs: ./start.sh logs" >&2
    exit 1
}

case "${1:-start}" in
    start) start ;;
esac

# stop / logs / status do not need the signing key; set a placeholder so
# Docker Compose does not warn about the unset variable.
export JWT_SECRET="${JWT_SECRET:-unused}"

case "${1:-start}" in
    start) ;;
    stop) require; docker compose down ;;
    logs) require; docker compose logs -f ;;
    status) require; docker compose ps ;;
    *)
        echo "Usage: $0 [start|stop|logs|status]" >&2
        exit 2
        ;;
esac
