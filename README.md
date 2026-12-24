# Strum

A touch-first Spotify player for Linux, written in [Blood](https://github.com/anomalyco/blood). It's one native
program of about 4 MB: open the window at any size, press play, and the sound comes from that computer.

Everything is Blood and its own standard, `http` and `ui` packages. The Spotify protocol, encryption, Vorbis and
JPEG decoding, and the connection to PipeWire or PulseAudio are written here, with no other libraries.

> **Tested against a simulated Spotify, not yet with a real account.** Playback uses Spotify's unofficial protocol,
> as librespot does. Spotify doesn't support that, can break it at any time, and its terms may not allow it.
> It needs Premium. Songs are streamed and never saved.

## Building and installing

Needs Blood 0.0.21, wgpu-native v29, FreeType, HarfBuzz, Fontconfig, Wayland, XCB and xkbcommon.

```sh
blood build strum.native.main -o target/strum --release --opt s --lto thin
sh share/install.sh        # to ~/.local
```

## Signing in

1. At [developer.spotify.com](https://developer.spotify.com/dashboard), create an app with the redirect URI
   `http://127.0.0.1:8898/login`, exactly so. Tick "Web API".
2. If the app belongs to someone else, they add your account under User Management.
3. Open Strum, type the app's Client ID and press "Sign in with Spotify". Your browser opens; agree there. Strum never sees your password.

Spotify may not accept that sign-in for playing on this computer. If so, Strum asks for a second one, for playback only,
which goes through Spotify's own desktop app ID.

The sign-in is kept in `~/.config/strum/session.json`, readable only by you. "Sign out of Spotify", at the end of the Library, forgets it.

`strum --demo` looks around a made-up library without an account or sound.

## How it's divided

| Folder | What's in it |
| --- | --- |
| `core` | State, behavior, screens and the Web API's shapes. No I/O. |
| `play` | Spotify's playback protocol, encryption, Vorbis and the PulseAudio protocol. Bytes in, bytes out; no I/O. |
| `live` | The threads: signing in, web requests, loading tracks, sounding them. What they share is private to this package. |
| `app` | The window, joining `core` to `live` |
| `cli` | `strum-cli`: the same without a window, for scripts and trying things out |
| `sim` | `strum-sim`: a stand-in for Spotify |
| `pkg` | Blood 0.0.21's UI packages (MIT, see their `LICENSE`), extended for touch |

## Testing

```sh
blood test core play live sim
```

These run in memory. Playing is tested from the order to the samples that reach the sound card, with a simulated Spotify,
sound server, browser and clock in place of the real ones (`live/world_tests.blood`), so nothing waits or opens a socket.

A few checks need real sockets, threads and a sound server:

```sh
blood build strum.sim.main -o target/strum-sim
blood build strum.cli.main -o target/strum-cli
sh tests/music.sh music
sh tests/run.sh "$PWD/music"
```

### The simulated Spotify

`strum-sim` has the sign-in pages, the Web API, the access point, track keys and encrypted audio, over one database file
(`strum-sim.db`) that the command line can change while it runs. Run it without arguments for the full list.

```sh
target/strum-sim seed --music "$PWD/music"
target/strum-sim serve &
STRUM_SPOTIFY=http://127.0.0.1:7777 target/strum     # Client ID 57a3e57a3e57a3e57a3e57a3e57a3e00, account demo, password demo
target/strum-sim fault rate-limit 3                  # the next three requests are told to slow down
```

Accounts: `demo`, `free` (no Premium) and `outsider` (not on the app's list), each with its name as the password.
The access point's private key in `sim/keys.blood` is a throwaway made for this.

## Good to know

- The encryption and TLS haven't been audited, neither Strum's nor Blood's.
- Upstream Blood ignores touchscreens on Wayland. `pkg/ui/linux/touch_linux.c` adds them: a tap taps, a vertical drag
  scrolls and flings, a sideways drag reaches the control under it. It compiles but hasn't been run on a touchscreen.
- Web playlists you don't own may be closed to your app; that's Spotify's rule for new apps.

## Credits

`play` is ported from [librespot](https://github.com/librespot-org/librespot) (MIT, see `play/LICENSE-librespot`).
[Riff](https://github.com/Diegovsky/riff) was the reference for features and API routes; none of its code is used.

The test recordings, fetched by `tests/music.sh` from [librosa's collection](https://github.com/librosa/data), are:
"Vibe Ace" and "Dance of the Sugar Plum Fairy" by Kevin MacLeod, "Solo Trumpet 06" by Mihai Sorohan, "Jesu geh voran" by
Stefan Balke, "Accelerating Snare" by Brian McFee and "Bird Whistling, Robin" by InspectorJ (all CC BY 4.0), and Hungarian
Dance No. 5 by the US Army Strings and "Glacier Bay" by the National Park Service (public domain).
`live/fixtures/sweep.ogg` was made for the tests.
