#!/usr/bin/env bash
# Install what the Trading Card Game needs on this computer:
# Docker with Docker Compose v2, and curl. Python, Node and Nginx are not
# needed, they run inside the containers. Safe to run more than once.
set -euo pipefail

has() { command -v "$1" >/dev/null 2>&1; }
has_compose() { has docker && docker compose version >/dev/null 2>&1; }
as_root() { if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi; }

install_packages() {
    if has apt-get; then
        as_root apt-get update -q && as_root apt-get install -y -q "$@"
    elif has dnf; then
        as_root dnf install -y -q "$@"
    elif has pacman; then
        as_root pacman -S --needed --noconfirm "$@"
    else
        echo "Install these packages and run ./setup.sh again: $*" >&2
        exit 1
    fi
}

if [ "$(uname -s)" != "Linux" ]; then
    if has_compose && has curl; then
        echo "Everything is installed. Start the game with ./start.sh"
        exit 0
    fi
    echo "Install Docker Desktop, start it, and then run ./start.sh:" >&2
    echo "https://docs.docker.com/get-docker/" >&2
    exit 1
fi

if ! has curl; then
    echo "Installing curl..."
    install_packages curl ca-certificates
fi

if ! has docker; then
    echo "Installing Docker..."
    if has pacman; then
        install_packages docker docker-compose docker-buildx
    else
        # Official Docker installation script (Engine, Buildx and Compose).
        script="$(mktemp)"
        curl -fsSL https://get.docker.com -o "$script"
        as_root sh "$script"
        rm -f "$script"
    fi
elif ! has_compose; then
    echo "Installing Docker Compose v2..."
    install_packages docker-compose-plugin || install_packages docker-compose-v2 ||
        install_packages docker-compose
fi

if has systemctl && [ -d /run/systemd/system ]; then
    as_root systemctl enable --now docker
fi

if [ "$(id -u)" -ne 0 ] && ! grep -qw docker <<<"$(id -nG "$(id -un)")"; then
    echo "Allowing $(id -un) to use Docker without sudo..."
    as_root usermod -aG docker "$(id -un)"
fi

has_compose || { echo "Docker Compose v2 could not be installed." >&2; exit 1; }
echo "Everything is installed. Start the game with ./start.sh"
