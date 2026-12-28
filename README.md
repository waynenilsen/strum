# Strum

An unofficial touch-first Spotify player for Linux, written in [Blood](https://github.com/anomalyco/blood). It's one native
program of about 10 MB: open the window at any size, press play, and the sound comes from that computer.
Strum isn't made, endorsed or supported by Spotify.

The sound is made by [Soloist](https://developer.spotify.com/documentation/soloist), Spotify's own player without a
screen, which Strum fetches from Spotify once you agree, starts, drives and stops. Everything else is Blood and its own standard, `http`
and `ui` packages, with no other libraries.
What you play is remembered in Blood's own SQLite.

> **New to real accounts.** Signing in, setting up Soloist and playing a song have worked with one, on an ARM phone running
> Linux. The rest of playing has been tested against a stand-in. It needs Premium. Soloist is closed source and Spotify's to
> hand out, so it isn't in this repository or in what Strum builds.

<p align="center">
  <img src="docs/screenshots/listen.png" width="260" alt="The Listen front page showing half-finished podcasts, new episodes, I have half an hour, Go on with Never played, and the mini-player bar">
  <img src="docs/screenshots/now-playing.png" width="260" alt="The Now Playing screen with album artwork, track info, progress scrubber, playback controls, sleep timer, and This device picker">
  <img src="docs/screenshots/library.png" width="260" alt="The Library screen with Music, Podcasts, and Books filter tabs, Most used, Recent, and A–Z sort pills, and a two-column playlists grid">
</p>

## Building and installing

Needs Blood 0.0.21, clang 19 or newer, wgpu-native v29, FreeType, HarfBuzz, Fontconfig, Wayland, XCB and xkbcommon.

```sh
blood build strum.native.main -o target/strum --release --opt s --lto thin
sh share/install.sh        # to ~/.local
```

On ARM, set `BLOOD_CPU` for anything that also has to run on older cores, or it may stop with an illegal instruction there. For a
Cortex-A55 without dot products, as in the Exynos 850: `BLOOD_CPU="-mcpu=cortex-a55+nodotprod"`.

On Arch and Omamobile, [`packaging/arch/PKGBUILD`](packaging/arch/PKGBUILD) builds a package, for x86_64 or aarch64. It brings
its own Blood and wgpu-native, by checksum:

```sh
cd packaging/arch && makepkg -si
```

## Signing in

Press "Sign in with Spotify". Your browser opens; agree there. Strum never sees your password.

While Strum's Spotify app is in development mode, Spotify lets in only accounts that its owner has added under User Management.
To use an app of your own, create one at [developer.spotify.com](https://developer.spotify.com/dashboard) with "Web API" and the
redirect URI `http://127.0.0.1:8898/login`, exactly so, and start Strum with `STRUM_CLIENT` set to its Client ID.

### Playing on this computer, once

1. Strum asks for a Soloist key: "Open Spotify's page", create one there, and paste it.
2. Strum asks before it downloads Soloist (about 15 MB), with links to [Spotify's page about it](https://developer.spotify.com/documentation/soloist)
   and [Spotify's terms](https://developer.spotify.com/terms). Agree, and it's fetched from Spotify and started.
3. In Spotify on a phone or laptop on the same Wi-Fi, play something and choose "Strum" in the list of devices.

While Strum plays songs that aren't in an album or a playlist (Liked Songs, a search, a podcast), Spotify's own apps grey out
the other devices. Pause for five seconds and they can be picked again, or choose the speaker in Strum.

Soloist, its key and its cache (500 MB at most) are in `~/.local/share/strum`. It wants glibc 2.38 or newer. Each build
of it works for 90 days; after that Strum asks again before it fetches the next one.

The sign-in is kept in `~/.config/strum/session.json`, readable only by you. "Sign out of Spotify", at the end of the Library, forgets it and the key.

## What it remembers

Strum keeps a diary in `~/.local/share/strum/diary.db`: every play, skip and minute. It never leaves the computer, and
"Forget all of this" under "Your listening" empties it. From it come:

- a front page with what you're likely to want at this hour and on this day, your pins, and "Go on with…"
- a library sorted by use, search that answers at once from what you know, and play counts
- lists that write themselves: current obsessions, most played, forgotten favorites, on this day, never played
- three ways to shuffle, songs that start where you like or are always skipped, a sleep timer, and undo
- hours, top songs and a calendar, for any span

Spotify sends your whole history if you ask at spotify.com/account/privacy. Save it in Downloads, then Library → ⋮ →
"Bring in your Spotify history". Ten years of it take seconds, and about 10 MB.

## Podcasts and books

Every episode and book keeps its own place, written down every few seconds and kept through songs, crashes and signing out.
Half-finished ones lead the front page. In the Library, podcasts have an inbox of new episodes, seasons and filters, and
books a shelf with chapters, time left and a likely finish date. The player skips by seconds (15 back and 30 ahead, or as
you like), knows chapters, reads them out of show notes where there are any, and keeps bookmarks that can be saved as text.
Speech has a queue and totals of its own, and never counts toward songs.

Media keys, headphone buttons and lock screens reach Strum over D-Bus (MPRIS). A Bluetooth headset that goes away pauses it.

What Soloist and Spotify don't let Strum do: set the speed, trim silence, boost voices, download for offline, or tell how
many audiobook hours a plan has left. Unplugging wired headphones can't be noticed. Spotify has audiobooks only in the US,
the UK, Canada, Ireland, Australia and New Zealand. Accounts signed in before podcasts came must sign in once more before
Spotify shares places from other devices.

## The car screen

`strum --car` opens a second window with large buttons and a few things to play, by one tap each. Strum stays one program:
started again, it hands the request to the one that's running.

<p align="center">
  <img src="docs/screenshots/car.png" width="640" alt="The strum --car landscape car screen with large touch playback controls and one-tap cards">
</p>

| Command | |
| --- | --- |
| `strum` | open the main window |
| `strum --car` | open the car screen |
| `strum --car-off` | close it |

Closing either window leaves the other playing; closing both ends Strum. It never places its windows. A compositor can tell
them apart by app id on Wayland, `strum` and `strum-car`, or on X11 by the instance in `WM_CLASS`. The titles are "Strum" and
"Strum Car". It isn't Android Auto: a car's own screen takes that only from an Android phone.

`strum --demo` looks around a made-up library without an account or sound; add `--car` for the car screen.

## Trying it in a container

`desktop/` has XFCE with Strum in it, shown in a browser tab by noVNC. It needs Podman or Docker, and a built Strum in
`desktop/strum`: the program and `libwgpu_native.so` in `strum/lib`, and a script `strum/strum` that starts it with
`LD_LIBRARY_PATH` set to that folder.

```sh
sh desktop/run.sh          # prints the address to open; --lan for a phone too, --stop, --forget
```

On Linux with Podman the sound goes to the computer's own speakers; elsewhere the page plays it, two or three seconds late.
Links that Strum opens show up on the page, so signing in happens in the browser you already use. Elsewhere than on Linux,
Spotify's apps may not find Strum in their list of devices, because the container isn't on your network itself.

## How it's divided

| Folder | What's in it |
| --- | --- |
| `core` | State, behavior, screens and the Web API's shapes. No I/O. |
| `diary` | What was played, in SQLite, and what follows from it |
| `live` | The threads: signing in, web requests, and looking after Soloist. What they share is private to this package. |
| `app` | The windows, joining `core` to `live` |
| `cli` | `strum-cli`: the same without a window, for scripts and trying things out |
| `sim` | `strum-sim`: a stand-in for Spotify, and for Soloist |
| `pkg` | Blood 0.0.21's UI packages (MIT, see their `LICENSE`), extended for touch |

## Testing

```sh
blood test core diary live sim
```

These run in memory: the whole of Strum but its window, with a simulated Spotify, Soloist, browser and clock in place of the
real ones (`live/world_tests.blood`), so nothing waits or opens a socket.

A few checks need real sockets, threads and programs:

```sh
blood build strum.sim.main -o target/strum-sim
blood build strum.cli.main -o target/strum-cli
sh tests/run.sh
```

### The simulated Spotify

`strum-sim` has the sign-in pages, the Web API, covers and Soloist's download, over one database file (`strum-sim.db`) that
the command line can change while it runs. The Soloist it hands out is itself: under that name it takes the same
arguments, writes the same files and log lines, and speaks the same messages as the real one, but only keeps time.
Run it without arguments for the full list.

```sh
target/strum-sim seed
target/strum-sim serve &
STRUM_SPOTIFY=http://127.0.0.1:7777 target/strum     # account demo, password demo
                                                     # Soloist key strum-sim-soloist-key
target/strum-sim pair demo                           # chooses "Strum" in the listener's Spotify app
target/strum-sim fault rate-limit 3                  # the next three requests are told to slow down
```

Accounts: `demo`, `free` (no Premium) and `outsider` (not on the app's list), each with its name as the password.

## Good to know

- TLS is Blood's own, and hasn't been audited.
- Upstream Blood ignores touchscreens on Wayland. `pkg/ui/linux/touch_linux.c` adds them: a tap taps, a vertical drag
  scrolls and flings, a sideways drag reaches the control under it. Taps have
  been tried on a real touchscreen; scrolling, flinging and dragging haven't.
- With `STRUM_VOLUME=system` Strum plays at full level on this computer and hides its own slider, for phones and desktops
  whose volume buttons already set each program's level. Otherwise the two multiply, and half of half is very quiet.
- Web playlists you don't own may be closed to your app; that's Spotify's rule for new apps.

## License

MIT, see [`LICENSE`](LICENSE). `pkg` has licenses of its own, also MIT. Soloist is Spotify's, under Spotify's terms.

## Credits

[Riff](https://github.com/Diegovsky/riff) was the reference for features and API routes; none of its code is used.
The simulator's library names real recordings by Kevin MacLeod, Mihai Sorohan, Stefan Balke, Brian McFee, InspectorJ, the US
Army Strings and the National Park Service, but holds none of them.
