#!/bin/sh
# Strum on XFCE, in a container, shown in your browser.
#   sh run.sh          for this computer only
#   sh run.sh --lan    also for a phone on the same network
#   sh run.sh --stop   stops it; the sign-in is kept
#   sh run.sh --forget stops it and deletes the sign-in and everything else it kept
cd "$(dirname "$0")" || exit 1
box=$(command -v podman || command -v docker) || { echo "This needs podman or docker."; exit 1; }
stop() { "$box" rm -f strum-xfce >/dev/null 2>&1; }
case $1 in
    --stop) stop; echo "Stopped."; exit ;;
    --forget) stop; "$box" volume rm strum-xfce >/dev/null 2>&1; echo "Stopped, and forgotten."; exit ;;
    ""|--lan) ;;
    *) sed -n '2,6s/^# *//p' "$0"; exit 1 ;;
esac
[ -x strum/lib/strum ] || { echo "The strum folder is missing: see desktop/ in the README."; exit 1; }
"$box" build --platform linux/amd64 -t strum-xfce -f Containerfile $BUILD_FLAGS . || exit 1
stop
key=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
port=${PORT:-6080}
set -- "${1:-}" -d --name strum-xfce --platform linux/amd64 --security-opt label=disable --shm-size 256m --init -v strum-xfce:/root -e KEY="$key"
lan=$1; shift
# For trying it with target/strum-sim instead of Spotify.
[ -z "$STRUM_SPOTIFY" ] || set -- "$@" -e STRUM_SPOTIFY="$STRUM_SPOTIFY"
if [ "$(uname)" = Linux ]; then
    # The host's own network, so that Spotify on a phone finds Strum in its list of devices.
    set -- "$@" --network host -e PORT="$port" -e LISTEN="$([ "$lan" ] && echo 0.0.0.0 || echo 127.0.0.1)"
    pulse=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/pulse/native
    # Its own speakers too. Docker's root is another user to the sound server, so there the page plays it.
    case $box in *podman) [ -S "$pulse" ] && [ "$(id -u)" != 0 ] && set -- "$@" -v "$pulse:/tmp/host-pulse" -e PULSE_SERVER=unix:/tmp/host-pulse ;; esac
else
    set -- "$@" -p "$([ "$lan" ] || echo 127.0.0.1:)$port:6080" -p 127.0.0.1:8898:8898 -e LISTEN=0.0.0.0 -e FORWARD=1
fi
"$box" run "$@" strum-xfce >/dev/null || exit 1
url=http://localhost:$port/$key/
echo
echo "Open this:  $url"
if [ "$lan" ]; then
    ip=$(hostname -I 2>/dev/null | cut -d' ' -f1); [ "$ip" ] || ip=$(ipconfig getifaddr en0 2>/dev/null)
    echo "On a phone: http://${ip:-ADDRESS-OF-THIS-COMPUTER}:$port/$key/"
fi
echo "Whoever has the address can use this desktop. Stop it with: sh run.sh --stop"
{ xdg-open "$url" || open "$url"; } >/dev/null 2>&1 || true
