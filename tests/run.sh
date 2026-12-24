#!/bin/sh
# Drives Strum's own sign-in and player against strum-sim, a stand-in for Spotify, and says what broke.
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

echo "Signing in"
expect "without a sign-in there is nothing" "^401" "$(get /me)"
expect "declining" "refused: You chose not to.*back: Strum wasn" "$(signin demo demo cancel)"
expect "a wrong password goes no further" "stopped at the form: Incorrect" "$(signin demo nope agree)"
expect "an app Spotify doesn't know" "stopped at the consent page: INVALID_CLIENT" "$(signin demo demo agree not-an-app)"
expect "nothing is kept from those" "^401" "$(get /me)"
sim fault token-error 1
expect "Spotify failing at the last step" "couldn't reach Spotify" "$(signin demo demo agree)"
expect "agreeing" "signed in | back: You.*re signed in" "$(signin demo demo agree)"
expect "the account is private to this user" "^-rw-------" "$(ls -l "$session")"
expect "asking who it is" '"id":"demo"' "$(get /me)"

echo "Staying signed in"
before=$(cat "$session")
sim expire
expect "an expired token is renewed" '"id":"demo"' "$(get /me)"
expect "and the new refresh token is kept" "changed" "$([ "$before" = "$(cat "$session")" ] || echo changed)"
expect "so it works again after that" '"id":"demo"' "$(sim expire; get /me)"
sim expire; sim fault token-error 1
expect "a hiccup while renewing doesn't sign out" '^0' "$(get /me)"
expect "and is over next time" '"id":"demo"' "$(get /me)"
sim fault rate-limit 1
expect "being told to slow down" '"id":"demo"' "$(get /me)"
sim fault server-error 1
expect "a server error" '"id":"demo"' "$(get /me)"
echo "Driving another speaker"
call() { "$bin/strum-cli" "$@" | cut -c1-3; }
kitchen=$(get /me/player/devices | sed 's/.*"id":"\([^"]*\)".*/\1/')
any=$(sim tracks "Hungarian" | cut -d' ' -f1)
expect "playing there" "^20" "$(call put "/me/player/play?device_id=$kitchen" "{\"uris\":[\"$any\"],\"position_ms\":4000}")"
expect "it plays" '"playing":true' "$(sim now demo)"
for c in "put /me/player/pause" "put /me/player/play" "put /me/player/seek?position_ms=9000" "put /me/player/volume?volume_percent=30" \
    "put /me/player/shuffle?state=true" "put /me/player/repeat?state=context" "post /me/player/queue?uri=$any" "post /me/player/next" "post /me/player/previous" \
    "delete /me/library?uris=$any" "put /me/library?uris=$any"; do
    expect "${c%%\?*}" "^20" "$(call $c)"
done
echo "Losing access"
sim revoke
expect "access taken back signs out" "signed out: Spotify has signed you out" "$(get /me)"
expect "for good" "^401" "$(get /me)"
expect "an account the app doesn't list" "signed in" "$(signin outsider outsider agree)"
expect "is told so" "^403 User not registered" "$(get /me)"

if [ -z "$PULSE_SERVER" ]; then
    command -v pulseaudio >/dev/null || { echo "(no sound server: skipping playback)"; exit $failed; }
    export XDG_RUNTIME_DIR=$tmp/run; mkdir -m 700 "$tmp/run"
    pulseaudio -n --exit-idle-time=-1 --daemonize=no --load="module-null-sink rate=44100" --load=module-native-protocol-unix 2>/dev/null &
    pulse=$!
    sleep 1.5
fi
echo "Playing"
short=$(sim tracks "Solo Trumpet" | cut -d' ' -f1)
other=$(sim tracks "Hungarian" | cut -d' ' -f1)
expect "without Premium" "trouble Playing here needs Spotify Premium" "$(signin free free agree >/dev/null; play $short)"
expect "signing in again" "signed in" "$(signin demo demo agree)"
expect "a track, to its end" "playing.* over" "$(play $short | tr '\n' ' ')"
expect "two, without stopping" "turned $short.* over" "$(play $short $short | tr '\n' ' ')"
sim lock $short
expect "one that's gone, then the next" "bad $short.* at $other 0 playing" "$(timeout 2 "$bin/strum-cli" play $short $other </dev/null | tr '\n' ' ')"
sim unlock $short
for f in puzzle cdn-error cdn-cut spclient-error slow; do
    sim fault $f 1
    expect "through $f" "over" "$(play $short | tr '\n' ' ')"
done
sim fault key-refused 1
expect "a key refused" "bad $short Spotify wouldn" "$(play $short)"
sim fault ap-drop 1
expect "the access point hanging up" "over" "$(play $short | tr '\n' ' ')"
sim fault own-app-refused 9
"$bin/strum-cli" signout
expect "signed in afresh" "signed in" "$(signin demo demo agree)"
expect "when only a playback sign-in will do" "needs a playback sign-in" "$(play $short)"
expect "making one" "signed in" "$(signin demo demo agree "x --playback")"
expect "and playing with it" "over" "$(play $short | tr '\n' ' ')"
expect "which doesn't replace the first" '"id":"demo"' "$(get /me)"
[ $failed = 0 ] && echo "All good."
exit $failed
