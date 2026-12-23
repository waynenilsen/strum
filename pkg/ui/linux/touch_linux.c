// Strum addition: wl_touch for the Wayland host. Included by wayland_linux.c.
//
// One finger drives the scene; later fingers are ignored until it lifts. A press goes down at once so
// controls light up under the finger. Once it has travelled past the slop its axis is locked:
//   vertical    the press is cancelled (EV_BLUR) and the content scrolls 1:1, then flings on release
//   horizontal  it stays an ordinary pointer drag, so seek bars and swipes (View.on_drag) work
// A still finger that lifts is a tap.
#define TOUCH_SLOP_PT      10.0
#define TOUCH_STALE_NS     80000000uLL // a finger that rested this long before lifting does not fling
#define TOUCH_FLING_MIN    60.0        // pt/s
#define TOUCH_FLING_MAX    6000.0
#define TOUCH_FLING_TAU    0.325       // s; velocity falls by 1/e in this time
#define TOUCH_FLING_NS     8000000uLL
#define TOUCH_WHEEL_PRECISE 0x00400000u
enum { TOUCH_NONE, TOUCH_PRESSED, TOUCH_DRAG, TOUCH_SCROLL, TOUCH_DEAD };

static void touch_scroll(LinuxShell *s, double dy) {
    // Carry what 1/16 pt cannot hold, or a slow finger would drift off its content.
    dy += s->touch_rest;
    int32_t fp = (int32_t)lround(dy * 16.0);
    s->touch_rest = dy - (double)fp / 16.0;
    if (fp != 0)
        ui_linux_push(s, (HostEvent){ .kind = EV_SCROLL, .mods = xkb_mods(s->xkb_st) | TOUCH_WHEEL_PRECISE, .b = fp, .t_ns = mono_ns() });
}

// A finger leaves nothing hovering behind it.
static void touch_leave(LinuxShell *s) {
    if (!s->ptr_inside) push_point(s, EV_MOVE, xkb_mods(s->xkb_st), -1.0, -1.0);
}

static void touch_stop_fling(LinuxShell *s) {
    s->fling_v = 0.0;
    s->fling_next_ns = 0;
}

static void touch_down(void *d, struct wl_touch *t, uint32_t ser, uint32_t ms, struct wl_surface *sf, int32_t id, wl_fixed_t x, wl_fixed_t y) {
    (void)t; (void)ms;
    LinuxShell *s = d;
    if (sf != s->wl_surf || s->touch_phase != TOUCH_NONE || !ui_shell_core_is_visible(&s->core)) return;
    wl_clip_set_serial(s, ser);
    bool caught = s->fling_next_ns != 0;
    touch_stop_fling(s);
    double us = (double)ui_scale_of(s);
    s->touch_id = id;
    s->touch_x0 = s->touch_x = wl_fixed_to_double(x) / us;
    s->touch_y0 = s->touch_y = wl_fixed_to_double(y) / us;
    s->touch_rest = s->touch_v = 0.0;
    s->touch_ns = mono_ns();
    push_point(s, EV_MOVE, xkb_mods(s->xkb_st), s->touch_x, s->touch_y);
    // Catching a flinging list stops it and must not also tap the row that was passing by.
    s->touch_phase = caught ? TOUCH_SCROLL : TOUCH_PRESSED;
    if (!caught) push_point(s, EV_DOWN, xkb_mods(s->xkb_st), s->touch_x, s->touch_y);
}

static void touch_motion(void *d, struct wl_touch *t, uint32_t ms, int32_t id, wl_fixed_t x, wl_fixed_t y) {
    (void)t; (void)ms;
    LinuxShell *s = d;
    if (s->touch_phase == TOUCH_NONE || s->touch_phase == TOUCH_DEAD || id != s->touch_id) return;
    double us = (double)ui_scale_of(s);
    double px = wl_fixed_to_double(x) / us, py = wl_fixed_to_double(y) / us;
    if (s->touch_phase == TOUCH_PRESSED) {
        double dx = px - s->touch_x0, dy = py - s->touch_y0;
        if (hypot(dx, dy) < TOUCH_SLOP_PT) return;
        if (fabs(dy) > fabs(dx)) {
            s->touch_phase = TOUCH_SCROLL;
            ui_linux_push(s, (HostEvent){ .kind = EV_BLUR, .t_ns = mono_ns() });
            // EV_BLUR forgets the pointer; scrolling goes to what is under it.
            push_point(s, EV_MOVE, xkb_mods(s->xkb_st), s->touch_x0, s->touch_y0);
        } else {
            s->touch_phase = TOUCH_DRAG;
        }
    }
    uint64_t now = mono_ns();
    double dy = py - s->touch_y;
    if (s->touch_phase == TOUCH_SCROLL) {
        double dt = (double)(now - s->touch_ns) / 1e9;
        if (dt > 0.0005) {
            double v = dy / dt, keep = exp(-dt / 0.030);
            s->touch_v = s->touch_v * keep + v * (1.0 - keep);
            s->touch_ns = now;
        }
        touch_scroll(s, dy);
    } else {
        push_point(s, EV_MOVE, xkb_mods(s->xkb_st), px, py);
    }
    s->touch_x = px;
    s->touch_y = py;
}

static void touch_up(void *d, struct wl_touch *t, uint32_t ser, uint32_t ms, int32_t id) {
    (void)t; (void)ser; (void)ms;
    LinuxShell *s = d;
    if (s->touch_phase == TOUCH_NONE || id != s->touch_id) return;
    uint32_t phase = s->touch_phase;
    s->touch_phase = TOUCH_NONE;
    uint64_t now = mono_ns();
    if (phase == TOUCH_PRESSED || phase == TOUCH_DRAG) {
        push_point(s, EV_UP, xkb_mods(s->xkb_st), s->touch_x, s->touch_y);
    } else if (phase == TOUCH_SCROLL && now - s->touch_ns < TOUCH_STALE_NS && fabs(s->touch_v) > TOUCH_FLING_MIN) {
        s->fling_v = fmax(-TOUCH_FLING_MAX, fmin(TOUCH_FLING_MAX, s->touch_v));
        s->fling_last_ns = now;
        s->fling_next_ns = now + TOUCH_FLING_NS;
        return; // the pointer stays over the list until the fling ends
    }
    touch_leave(s);
}

static void touch_cancel(void *d, struct wl_touch *t) {
    (void)t;
    LinuxShell *s = d;
    touch_stop_fling(s);
    if (s->touch_phase == TOUCH_NONE) return;
    s->touch_phase = TOUCH_NONE;
    ui_linux_push(s, (HostEvent){ .kind = EV_BLUR, .t_ns = mono_ns() });
    touch_leave(s);
}
static void touch_frame(void *d, struct wl_touch *t) { (void)d; (void)t; }
static void touch_shape(void *d, struct wl_touch *t, int32_t id, wl_fixed_t a, wl_fixed_t b) { (void)d; (void)t; (void)id; (void)a; (void)b; }
static void touch_orientation(void *d, struct wl_touch *t, int32_t id, wl_fixed_t o) { (void)d; (void)t; (void)id; (void)o; }
static const struct wl_touch_listener touch_l = {
    .down = touch_down, .up = touch_up, .motion = touch_motion, .frame = touch_frame, .cancel = touch_cancel,
    .shape = touch_shape, .orientation = touch_orientation,
};

static void release_wl_touch(LinuxShell *s) {
    if (!s->wl_tch) return;
    touch_cancel(s, s->wl_tch);
    if (s->wl_seat_ver >= 3u) wl_touch_release(s->wl_tch);
    else wl_touch_destroy(s->wl_tch);
    s->wl_tch = NULL;
}

static void touch_caps(LinuxShell *s, struct wl_seat *seat, uint32_t caps) {
    if (!s->ignores_mouse && (caps & WL_SEAT_CAPABILITY_TOUCH)) {
        if (s->wl_tch) return;
        s->wl_tch = wl_seat_get_touch(seat);
        if (s->wl_tch) wl_touch_add_listener(s->wl_tch, &touch_l, s);
    } else {
        release_wl_touch(s);
    }
}

// Called from the poll loop when fling_next_ns is due.
UI_LINUX_INTERNAL void wayland_fling(LinuxShell *s, uint64_t now) {
    double dt = (double)(now - s->fling_last_ns) / 1e9;
    s->fling_last_ns = now;
    // The exact distance over dt, so a late wake neither stalls nor overshoots.
    double keep = exp(-dt / TOUCH_FLING_TAU);
    touch_scroll(s, s->fling_v * TOUCH_FLING_TAU * (1.0 - keep));
    s->fling_v *= keep;
    if (fabs(s->fling_v) < 12.0) {
        touch_stop_fling(s);
        touch_leave(s);
    } else {
        s->fling_next_ns = now + TOUCH_FLING_NS;
    }
}
