#!/bin/sh
# The few checks that need real sockets, files, threads and a sound server: everything else is in the
# unit tests (`blood test core play live sim`), which run in memory.
# Needs target/strum-sim and target/strum-cli (see README), and the test music:
#   tests/run.sh MUSIC_DIR
# Playing is checked too when a PulseAudio or PipeWire server is running or `pulseaudio` is installed.
music=${1:?usage: tests/run.sh MUSIC_DIR}
here=$(cd "$(dirname "$0")/.." && pwd)
bin=$here/target
tmp=$(mktemp -d) && cd "$tmp" || exit 1
export XDG_CONFIG_HOME=$tmp/config STRUM_SPOTIFY=http://127.0.0.1:7791
app=57a3e57a3e57a3e57a3e57a3e57a3e00
sim() { "$bin/strum-sim" "$@"; }
sim seed --music "$music" >/dev/null || exit 1
sim serve --port 7791 --ap-port 7792 2>"$tmp/server.log" &
server=$!
trap 'sim stop; wait $server; [ -n "$pulse" ] && kill $pulse; rm -rf "$tmp"' EXIT
sleep 0.5
failed=0
# expect NAME PATTERN TEXT
expect() {
    if printf '%s' "$3" | grep -q "$2"; then echo "ok    $1"; else echo "WRONG $1: wanted '$2' in: $3"; failed=1; fi
}
session=$XDG_CONFIG_HOME/strum/session.json
# signin USER PASSWORD CHOICE [CLIENT] -> what Strum said, then what the browser saw
signin() {
    rm -f out; "$bin/strum-cli" signin ${4:-$app} >out &
    cli=$!
    while ! [ -s out ]; do sleep 0.05; done
    saw=$(sim browse "$(head -n1 out)" "$1" "$2" "$3")
    case $saw in back*) wait $cli ;; *) kill $cli; wait $cli 2>/dev/null ;; esac
    printf '%s | %s' "$(tail -n1 out)" "$saw"
}
get() { "$bin/strum-cli" get "$1"; }
play() { timeout 20 "$bin/strum-cli" play "$@" </dev/null; }

echo "Signing in, over real sockets"
expect "declining" "refused: You chose not to.*back: Strum wasn" "$(signin demo demo cancel)"
expect "agreeing" "signed in | back: You.*re signed in" "$(signin demo demo agree)"
expect "the account is private to this user" "^-rw-------" "$(ls -l "$session")"
expect "an expired token is renewed" '"id":"demo"' "$(sim expire; get /me)"
expect "so it works again after that" '"id":"demo"' "$(sim expire; get /me)"
expect "a change without a body arrives" "^20" "$("$bin/strum-cli" put "/me/library?uris=$(sim tracks "Hungarian" | cut -d' ' -f1)")"

if [ -z "$PULSE_SERVER" ]; then
    command -v pulseaudio >/dev/null || { echo "(no sound server: skipping playback)"; exit $failed; }
    export XDG_RUNTIME_DIR=$tmp/run; mkdir -m 700 "$tmp/run"
    pulseaudio -n --exit-idle-time=-1 --daemonize=no --load="module-null-sink rate=44100" --load=module-native-protocol-unix 2>/dev/null &
    pulse=$!
    sleep 1.5
fi
echo "Playing, to a real sound server"
short=$(sim tracks "Solo Trumpet" | cut -d' ' -f1)
expect "a track, to its end" "playing.* over" "$(play $short | tr '\n' ' ')"
expect "two, without stopping" "turned $short.* over" "$(play $short $short | tr '\n' ' ')"
sim fault ap-drop 1
expect "the access point hanging up" "over" "$(play $short | tr '\n' ' ')"
[ $failed = 0 ] && echo "All good."
exit $failed
