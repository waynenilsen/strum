# Strum

A touch-first Spotify client in [Blood](https://github.com/anomalyco/blood). [Riff](https://github.com/Diegovsky/riff)
was the reference for features and for which API routes to call; none of its code is used.

It's a native Linux app: open the window, press play, and the sound comes from that machine.
**It doesn't talk to Spotify or make sound yet**; it runs on a made-up library while the playback engine is built.

| Folder | What's in it |
| --- | --- |
| `core` | State, behavior, screens, icons and Spotify's request and response shapes. No I/O. |
| `app` | The native Linux app |
| `pkg/ui`, `pkg/abi` | Blood v0.0.21's UI packages (MIT, see their `LICENSE`), extended for touch |

## Building

Needs Blood 0.0.21. It also needs wgpu-native v29, FreeType, HarfBuzz, Fontconfig,
Wayland, XCB and xkbcommon.

```sh
blood build strum.native.main -o target/strum
blood test core/wire_tests.blood
blood test core/reply_tests.blood
```

## Touch

Upstream Blood ignores touchscreens on Wayland. `pkg/ui/linux/touch_linux.c` adds them: a tap taps,
a vertical drag scrolls and flings, a sideways drag reaches the control under it. The Wayland version compiles but hasn't
been run on a touchscreen.
