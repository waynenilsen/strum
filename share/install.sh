#!/bin/sh
# Puts target/strum, its menu entry and its icon under ~/.local, or under PREFIX.
here=$(cd "$(dirname "$0")" && pwd)
to=${PREFIX:-$HOME/.local}
install -Dm755 "$here/../target/strum" "$to/bin/strum" &&
install -Dm644 "$here/strum.desktop" "$to/share/applications/strum.desktop" &&
install -Dm644 "$here/strum.svg" "$to/share/icons/hicolor/scalable/apps/strum.svg" &&
echo "Installed to $to"
