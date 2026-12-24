#!/bin/sh
# Inside the container: a screen without a monitor, XFCE on it, Strum, and the web page that shows them.
export DISPLAY=:37 HOME=/root XDG_RUNTIME_DIR=/tmp/run
rm -rf /tmp/run /tmp/vnc.sock /tmp/open-url /tmp/.X37-lock; mkdir -p -m 700 /tmp/run
trap 'kill 0' TERM INT
Xtigervnc :37 -geometry 1280x800 -depth 24 -rfbport -1 -rfbunixpath /tmp/vnc.sock -SecurityTypes None -AlwaysShared -desktop Strum >/tmp/screen.log 2>&1 &
until [ -S /tmp/vnc.sock ]; do sleep 0.1; done
if [ -z "$PULSE_SERVER" ]; then
    # No sound from the host: it's collected here and played by the page.
    pulseaudio --daemonize=no --exit-idle-time=-1 --disallow-exit -n \
        -L 'module-native-protocol-unix auth-anonymous=1 socket=/tmp/pulse.sock' -L 'module-null-sink sink_name=page' >/tmp/sound.log 2>&1 &
    export PULSE_SERVER=unix:/tmp/pulse.sock
    touch /tmp/page-sound
else rm -f /tmp/page-sound; fi
# Spotify's sign-in comes back to 127.0.0.1:8898, where Strum listens. Without the host's network it has to be passed on.
[ -z "$FORWARD" ] || socat "TCP-LISTEN:8898,bind=$(hostname -i | cut -d' ' -f1),fork,reuseaddr" TCP:127.0.0.1:8898 &
mkdir -p /root/Desktop
for w in "Strum|strum" "Strum Car|strum --car"; do
    f="/root/Desktop/${w%%|*}.desktop"
    printf '[Desktop Entry]\nType=Application\nName=%s\nExec=%s\nIcon=audio-x-generic\n' "${w%%|*}" "${w#*|}" > "$f"; chmod +x "$f"
done
dbus-run-session -- sh -c 'xfce4-session >/tmp/xfce.log 2>&1 & sleep 4; strum >/tmp/strum.log 2>&1 & wait' &
python3 /opt/desktop/server.py &
wait
