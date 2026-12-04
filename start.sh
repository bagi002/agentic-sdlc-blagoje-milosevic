#!/usr/bin/env bash
# Start, stop or inspect the Trading Card Game locally with Docker Compose.
#
#   ./start.sh          build and start the game (spa + api) and print its link
#   ./start.sh stop     stop the containers (the SQLite data on the tcg_data volume is kept)
#   ./start.sh logs     follow the container logs
#   ./start.sh status   show the container status
#
# Missing Docker? ./setup.sh installs it; ./start.sh offers to run it.
set -euo pipefail

cd "$(dirname "$0")"

URL="http://localhost"
BUILD_LOG="${TMPDIR:-/tmp}/tcg-start.log"
COMMAND="${1:-start}"

require() {
    if ! command -v docker >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1 ||
        ! docker compose version >/dev/null 2>&1; then
        echo "Docker, Docker Compose or curl is missing."
        if [ ! -t 0 ]; then
            echo "Install them with ./setup.sh" >&2
            exit 1
        fi
        read -r -p "Install what is missing now? [Y/n] " answer
        case "$answer" in
            [nN]*) exit 1 ;;
        esac
        ./setup.sh
    fi
    if ! docker info >/dev/null 2>&1; then
        # Right after ./setup.sh this terminal does not have the docker group yet.
        if [ -z "${TCG_REEXEC:-}" ] && command -v sg >/dev/null 2>&1 &&
            grep -qw docker <<<"$(id -nG "$(id -un)")"; then
            TCG_REEXEC=1 exec sg docker -c "./start.sh $COMMAND"
        fi
        echo "Docker is installed but not available. Start Docker, or log out and in again." >&2
        exit 1
    fi
}

progress() {
    # Overwrite the same terminal line, so only the final message stays on screen.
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

    Open in the browser:  $URL
    Stop the game:        ./start.sh stop

EOF
            return 0
        fi
        progress "Waiting for the game to answer on $URL ... ${i}s"
        sleep 1
    done
    fail "The game did not answer within 60 seconds."
}

case "$COMMAND" in
    start)
        start
        exit 0
        ;;
esac

# stop / logs / status do not need the signing key; set a placeholder so
# Docker Compose does not warn about the unset variable.
export JWT_SECRET="${JWT_SECRET:-unused}"

case "$COMMAND" in
    stop) require; docker compose down ;;
    logs) require; docker compose logs -f ;;
    status) require; docker compose ps ;;
    *)
        echo "Usage: $0 [start|stop|logs|status]" >&2
        exit 2
        ;;
esac
