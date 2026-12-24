#!/bin/sh
# Fetches the eight openly licensed recordings strum-sim plays (about 6 MB) into DIR:
#   tests/music.sh DIR
# They come from github.com/librosa/data at a fixed commit. Credits are in the README.
dir=${1:?usage: tests/music.sh DIR}
from=https://raw.githubusercontent.com/librosa/data/d151e0470d92f6bd3c8822e0f255e4376bdf6184/audio
mkdir -p "$dir" && cd "$dir" || exit 1
for name in "Kevin_MacLeod_-_Vibe_Ace" "Kevin_MacLeod_-_P_I_Tchaikovsky_Dance_of_the_Sugar_Plum_Fairy" \
    "Hungarian_Dance_number_5_-_Allegro_in_F_sharp_minor_(string_orchestra)" "sorohanro_-_solo-trumpet-06" "drese-tempo" \
    "glacier-bay-humpback" "snare-accelerate" "456440__inspectorj__bird-whistling-robin-single-13"; do
    for ending in .ogg .hq.ogg; do
        [ -s "$name$ending" ] || curl -fsSL -o "$name$ending" "$from/$name$ending" || { echo "couldn't fetch $name$ending"; exit 1; }
    done
done
# This one is a link in the repository, which arrives as the name it points to.
cp snare-accelerate.ogg snare-accelerate.hq.ogg
