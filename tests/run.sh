#!/bin/sh
# The few checks that need real sockets, files, threads and programs: everything else is in the unit
# tests (`blood test core diary live sim`), which run in memory.
# Needs target/strum-sim and target/strum-cli (see README). Takes about half a minute.
here=$(cd "$(dirname "$0")/.." && pwd)
bin=$here/target
tmp=$(mktemp -d) && cd "$tmp" || exit 1
export XDG_CONFIG_HOME=$tmp/config XDG_DATA_HOME=$tmp/data STRUM_SPOTIFY=http://127.0.0.1:7791
app=57a3e57a3e57a3e57a3e57a3e57a3e00
sim() { "$bin/strum-sim" "$@"; }
sim seed >/dev/null || exit 1
sim serve --port 7791 2>"$tmp/server.log" &
server=$!
trap 'sim stop; wait $server; rm -rf "$tmp"' EXIT
sleep 0.5
failed=0
# expect NAME PATTERN TEXT
expect() {
    if printf '%s' "$3" | grep -q "$2"; then echo "ok    $1"; else echo "WRONG $1: wanted '$2' in: $3"; failed=1; fi
}
session=$XDG_CONFIG_HOME/strum/session.json
den=$XDG_DATA_HOME/strum-sim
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

echo "Signing in, over real sockets"
expect "declining" "refused: You chose not to.*back: Strum wasn" "$(signin demo demo cancel)"
expect "agreeing" "signed in | back: You.*re signed in" "$(signin demo demo agree)"
expect "the account is private to this user" "^-rw-------" "$(ls -l "$session")"
expect "an expired token is renewed" '"id":"demo"' "$(sim expire; get /me)"
expect "so it works again after that" '"id":"demo"' "$(sim expire; get /me)"
expect "a change without a body arrives" "^20" "$("$bin/strum-cli" put "/me/library?uris=$(sim tracks "Hungarian" | cut -d' ' -f1)")"

# until PATTERN: waits for Strum to say it
until_said() { n=0; until grep -q "$1" log || [ $n -ge 100 ]; do sleep 0.1; n=$((n + 1)); done; }
# strum [URI...]: starts it, listening to fd 3
strum() { rm -f keys; mkfifo keys; : >log; "$bin/strum-cli" play "$@" <keys >log & cli=$!; exec 3>keys; }
leave() { echo quit >&3; exec 3>&-; wait $cli; }
pid() { cat "$den/data/soloist.pid"; }
hungarian=$(sim tracks "Hungarian" | cut -d' ' -f1)
short=$(sim tracks "Solo Trumpet" | cut -d' ' -f1)

echo "Playing, through a program standing in for Soloist"
strum $short $hungarian
until_said "Deck.Key"
echo "key strum-sim-soloist-key" >&3
until_said "Deck.Asking"
expect "asked before fetching, with where to read about it" "Deck.Asking.*documentation/soloist.*spotify.com/terms" "$(cat log)"
expect "nothing fetched before the answer" "none" "$(ls "$den/soloist" 2>/dev/null || echo none)"
echo fetch >&3
until_said "Deck.Pairing"
expect "fetched and started" "Deck.Pairing" "$(cat log)"
expect "the key is private to this user" "^-rw-------" "$(ls -l "$den/data/credentials/api_key")"
sim pair demo
until_said "here | playing"
expect "it plays what was asked for first" "here | playing $(echo $short | cut -d: -f3)" "$(cat log)"
until_said "playing.*Hungarian"
expect "and goes on to the next" "playing.*Hungarian" "$(cat log)"
echo pause >&3; until_said "stopped.*Hungarian"
expect "pausing" "stopped.*Hungarian" "$(tail -n1 log)"
echo resume >&3; sleep 0.5; : >log
kill -9 $(pid); sleep 0.1
until_said "Deck.Ready"
expect "it comes back after being killed" "Deck.Ready" "$(cat log)"
running=$(pid)
leave; sleep 0.3
expect "leaving takes it down too" "gone" "$(grep '(soloist) [^Z]' /proc/$running/stat 2>/dev/null || echo gone)"
sim fault soloist-expired 1
strum $hungarian
until_said "Deck.Asking"
expect "a build that has run out is asked about" "Deck.Asking.*documentation/soloist.*spotify.com/terms.*expired" "$(cat log)"
expect "and gone until there's an answer" "none" "$(ls "$den/soloist" 2>/dev/null || echo none)"
echo fetch >&3
until_said "here | playing"
expect "and then replaced" "Deck.Fetching.*here | playing" "$(tr '\n' ' ' <log)"
kill -9 $cli; wait $cli 2>/dev/null; exec 3>&-
strum $hungarian
until_said "here | playing"
expect "one left behind by a crash is no obstacle" "here | playing" "$(cat log)"
leave
[ $failed = 0 ] && echo "All good."
exit $failed
