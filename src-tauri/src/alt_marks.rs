//! The user's tier marks coloured on the game's own advanced tooltip, while Alt is held.
//!
//! One press of Alt by the user, one screenshot at most, and nothing else: no key is ever sent (to
//! the game nor to Windows), the clipboard is never touched, and Alt is only watched, never kept nor
//! delayed. Only with the game in front: at the press, just before the screenshot and before
//! drawing. Held down, Alt never reads twice; pressed elsewhere and held into the game, it does nothing.
//!
//! The colours are drawn in a window the mouse goes through, taken away as soon as Alt is released,
//! another key (but Print Screen) or a button is pressed, or the game is left. The mouse may go anywhere: held, Alt keeps
//! the game's tooltip on screen.
//!
//! Nothing is written nor kept, except while the user records a problem (debug.rs): each press then writes
//! its steps and why it stopped (never which key), and a screenshot where something wasn't recognised is
//! kept on this computer, a few at most and for a short time (see `keep`).

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{COLORREF, HWND, POINT, RECT, SIZE};
use windows::Win32::Graphics::Gdi::{
    AC_SRC_ALPHA, AC_SRC_OVER, ANTIALIASED_QUALITY, BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BLENDFUNCTION, CLIP_DEFAULT_PRECIS, CreateCompatibleDC,
    CreateDIBSection, CreateFontW, DEFAULT_CHARSET, DIB_RGB_COLORS, DT_CALCRECT, DT_NOPREFIX, DT_SINGLELINE, DeleteDC, DeleteObject, DrawTextW, GdiFlush,
    OUT_DEFAULT_PRECIS, SelectObject, SetBkMode, SetTextColor, TRANSPARENT,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, DispatchMessageW, MSG, PM_REMOVE, PeekMessageW, SW_SHOWNOACTIVATE, ShowWindow, ULW_ALPHA, UpdateLayeredWindow,
    WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};
use windows::core::w;

use crate::ocr::{self, Image};
use crate::win::{self, Rect};
use crate::{debug, labels, log, overlay, settings, tooltip};

/// Between the press and the screenshot: the time the game takes to show the advanced tooltip, and
/// a shortcut (Alt + V) to be typed whole, which cancels the read. The user's setting, within these:
/// too early, there is no tier on screen yet and nothing is coloured.
const DELAYS: std::ops::RangeInclusive<u32> = 0..=500;
fn wait(delay_ms: u32) -> Duration {
    Duration::from_millis(delay_ms.clamp(*DELAYS.start(), *DELAYS.end()).into())
}
const POLL: Duration = Duration::from_millis(10);

/// Alt is down (left Alt: AltGr is a Ctrl + Alt).
static ALT_DOWN: AtomicBool = AtomicBool::new(false);
/// Goes up at each press and whenever the current one is over: only the current one may read or draw.
static SESSION: AtomicU64 = AtomicU64::new(0);
static SHOWN: AtomicBool = AtomicBool::new(false);
/// What ended the current press first (an `End`), 0 while it goes on.
static ENDED: AtomicU8 = AtomicU8::new(0);

#[derive(Clone, Copy)]
pub enum End {
    Released = 1,
    Key,
    Mouse,
    ScreenRead,
}
const ENDS: [&str; 5] = ["a new press", "Alt released", "another key pressed", "a click or the wheel", "a screen read"];

/// A line of the problem recording, when one is on, with the time since the press.
fn note(session: u64, pressed: Instant, text: &str) {
    if debug::on() {
        debug::line(format!("[alt] #{session}, {} ms: {text}", pressed.elapsed().as_millis()));
    }
}

/// The game's language, from the last item copied: 0 before the first one, else its place in `LANGUAGES` + 1,
/// or `OTHER`: its tooltip can't be recognised.
static LANGUAGE: AtomicU8 = AtomicU8::new(0);
const OTHER: u8 = u8::MAX;
/// The languages tooltip-marks.ts knows, by how a copied item starts.
const LANGUAGES: [(&str, &str); 6] =
    [("en", "Item Class:"), ("fr", "Classe d"), ("es", "Clase de objeto"), ("ru", "Класс предмета"), ("ko", "아이템 종류"), ("zh-Hant", "物品種類")];
/// One read at a time: a press waits for the one before to be done with the processor.
static READING: Mutex<()> = Mutex::new(());

/// The text of an item the user copied: only its language is remembered.
pub fn note_language(item: &str) {
    LANGUAGE.store(language_of(item), Ordering::SeqCst);
}

fn language_of(item: &str) -> u8 {
    let item = item.trim_start();
    LANGUAGES.iter().position(|(_, start)| item.starts_with(start)).map_or(OTHER, |i| i as u8 + 1)
}

/// The game's language, None before the first item copied or in a language LazyPoe2 doesn't know.
fn game_language() -> Option<&'static str> {
    LANGUAGES.get(usize::from(LANGUAGE.load(Ordering::SeqCst)).wrapping_sub(1)).map(|(name, _)| *name)
}

/// The game's language as far as it is known, and whether Windows can read it on this computer.
#[derive(Clone, Serialize)]
pub struct Readable {
    language: Option<&'static str>,
    readable: bool,
}

/// For the options: whether Windows can read the tooltip on this computer. Before the first item copied, in any of
/// the game's languages.
#[tauri::command(async)]
pub fn tooltip_readable() -> Readable {
    let language = game_language();
    Readable { language, readable: language.map_or_else(|| LANGUAGES.iter().any(|(name, _)| ocr::usable(name)), ocr::usable) }
}

/// For the diagnostic: what the colours need, never what was read.
pub fn state(settings: &settings::Settings) -> String {
    if !settings.tooltip_marks.enabled {
        return "off".into();
    }
    let Readable { language, readable } = tooltip_readable();
    format!("ON, game language = {}, Windows can read it = {}", language.unwrap_or("not known yet"), if readable { "yes" } else { "no" })
}

#[derive(Clone, Serialize)]
struct NoticeEvent {
    window: String,
    #[serde(flatten)]
    game: Readable,
}
/// The languages whose notice was shown since the start.
static TOLD: Mutex<Vec<&str>> = Mutex::new(Vec::new());

/// This language was never tried in the game, and the player wasn't told so yet: never for English, once for another.
fn untold(language: &str, closed: &[String]) -> bool {
    language != "en" && !closed.iter().any(|l| l == language) && !TOLD.lock().unwrap_or_else(|e| e.into_inner()).contains(&language)
}

/// Says once that the colours were never tried in this language, in the overlay: when Alt is released, so that it is
/// never over the tooltip, and only with the game still in front. OverlayView.vue remembers it was closed.
fn tell(app: &AppHandle, language: &'static str, readable: bool) {
    let closed = || settings::current(app).tooltip_notices;
    if !untold(language, &closed()) {
        return;
    }
    let start = Instant::now();
    while win::is_key_down(VK_MENU) {
        if start.elapsed() > Duration::from_secs(60) {
            return;
        }
        std::thread::sleep(POLL * 3);
    }
    // A shortcut typed with Alt, or a click on the item, comes first.
    std::thread::sleep(Duration::from_millis(400));
    if !win::is_game_focused() || labels::shown() || !untold(language, &closed()) {
        return;
    }
    let Some(game) = win::game_client_rect() else { return };
    TOLD.lock().unwrap_or_else(|e| e.into_inner()).push(language);
    overlay::anchor_here(app, game);
    let _ = app.emit("tooltip-notice", NoticeEvent { window: overlay::current_label(app), game: Readable { language: Some(language), readable } });
}

/// The tooltip read, waiting for its colours.
struct Pending {
    session: u64,
    pressed: Instant,
    /// The whole screenshot, only while the user records a problem (else empty): see `keep`.
    screen: Image,
    /// On screen.
    place: Rect,
    image: Image,
    cursor: (i32, i32),
    scale: f32,
    delay: u128,
}
static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

#[derive(Clone, Serialize)]
struct TooltipEvent {
    session: u64,
    window: String,
    tooltip: tooltip::Tooltip,
    /// The game's language; None: no item copied yet.
    language: Option<&'static str>,
}

fn current(session: u64) -> bool {
    SESSION.load(Ordering::SeqCst) == session
}

/// A press starts a read: a real one (not a repeat), Alt alone, with the game in front.
fn may_start(was_down: bool, other_modifier: bool, game_in_front: bool) -> bool {
    !was_down && !other_modifier && game_in_front
}

/// The read goes on, or its colours stay: same press, Alt still held, the game still in front.
fn may_go_on(current: bool, alt_held: bool, game_in_front: bool) -> bool {
    current && alt_held && game_in_front
}

fn going_on(session: u64) -> bool {
    may_go_on(current(session), win::is_key_down(VK_MENU), win::is_game_focused())
}

/// Why the press is over, None while it goes on.
fn over(session: u64) -> Option<&'static str> {
    if going_on(session) {
        None
    } else if !current(session) {
        Some(ENDS[ENDED.load(Ordering::SeqCst) as usize % ENDS.len()])
    } else if !win::is_key_down(VK_MENU) {
        Some(ENDS[End::Released as usize])
    } else {
        Some("the game isn't in front")
    }
}

/// From the keyboard hook: left Alt went down (its repeats too). Watched only.
pub fn alt_down(app: &AppHandle) {
    let was_down = ALT_DOWN.swap(true, Ordering::SeqCst);
    if was_down {
        return;
    }
    let pressed = Instant::now();
    let other = [VK_CONTROL, VK_SHIFT, VK_LWIN, VK_RWIN].into_iter().any(win::is_key_down);
    let started = may_start(was_down, other, win::is_game_focused());
    let session = SESSION.fetch_add(1, Ordering::SeqCst) + 1;
    ENDED.store(0, Ordering::SeqCst);
    let app = app.clone();
    // Nothing more here: Alt goes on to the game at once.
    std::thread::spawn(move || {
        let marks = settings::current(&app).tooltip_marks;
        if !marks.enabled {
            return;
        }
        if started {
            read(&app, session, pressed, wait(marks.delay_ms));
        } else {
            note(session, pressed, if other { "Alt pressed with Ctrl, Shift or Windows: nothing to do" } else { "Alt pressed, the game isn't in front: nothing to do" });
        }
    });
}

/// From the keyboard hook: left Alt went up.
pub fn alt_up() {
    ALT_DOWN.store(false, Ordering::SeqCst);
    cancel(End::Released);
}

/// Ends the current press: from the hooks (another key, a button, the wheel) and before any other
/// screenshot. True when colours were on screen.
pub fn cancel(why: End) -> bool {
    let _ = ENDED.compare_exchange(0, why as u8, Ordering::SeqCst, Ordering::SeqCst);
    SESSION.fetch_add(1, Ordering::SeqCst);
    SHOWN.load(Ordering::SeqCst)
}

/// When the option is on, loads what the first press would wait for, once: text recognition, with a made-up
/// picture, and a window never shown. A little after the start, which it doesn't slow down.
pub fn get_ready(app: &AppHandle) {
    static DONE: AtomicBool = AtomicBool::new(false);
    let app = app.clone();
    std::thread::spawn(move || {
        if !settings::current(&app).tooltip_marks.enabled || DONE.swap(true, Ordering::SeqCst) {
            return;
        }
        std::thread::sleep(Duration::from_secs(4));
        let start = Instant::now();
        tooltip::get_ready();
        let _ = in_window(Rect { left: 0, top: 0, width: 8, height: 8 }, &[0; 8 * 8 * 4], || false, || {});
        log::line(format!("[alt] ready for the first press, in {} ms", start.elapsed().as_millis()));
    });
}

fn read(app: &AppHandle, session: u64, pressed: Instant, delay: Duration) {
    let stop = |why: &str| note(session, pressed, &format!("stopped, {why}"));
    note(session, pressed, "Alt pressed in the game");
    // Known before any screenshot: nothing could be recognised in it.
    let language = LANGUAGE.load(Ordering::SeqCst);
    if language == OTHER {
        return stop("the last item copied isn't in a language LazyPoe2 knows");
    }
    let language = game_language();
    let reader = ocr::reader(language.unwrap_or("en"));
    let readable = ocr::usable(reader);
    // Never read then, but the player is told why, once: only over an item, as Alt has other uses in the game.
    let to_tell = language.filter(|l| !readable && untold(l, &settings::current(app).tooltip_notices));
    if !readable && to_tell.is_none() {
        return stop("Windows has no text recognition to read it with");
    }
    // The item is the one under the mouse now: the game keeps its tooltip wherever the mouse goes next.
    let start = win::cursor_pos();
    // Windows only knows the key is down once our hook is done with it: without a delay, a moment is needed.
    while ALT_DOWN.load(Ordering::SeqCst) && !win::is_key_down(VK_MENU) && pressed.elapsed() < POLL * 2 {
        std::thread::sleep(Duration::from_millis(1));
    }
    while pressed.elapsed() < delay {
        std::thread::sleep(POLL.min(delay.saturating_sub(pressed.elapsed())));
        if let Some(why) = over(session) {
            return stop(&format!("{why}, before the screenshot"));
        }
    }
    // The price labels cover the whole game: they would be read too.
    if labels::shown() {
        return stop("the price labels are shown");
    }
    // Another press may still be reading: once it is done, this one may be over (checked right below).
    let _one = READING.lock().unwrap_or_else(|e| e.into_inner());
    let Some(game) = win::game_client_rect() else { return stop("no game window") };
    let cursor = win::cursor_pos();
    let scale = game.height as f32 / 1440.0;
    if !going_on(session) {
        return stop(over(session).unwrap_or("the press is over"));
    }
    // The one screenshot of this press.
    let Ok(image) = ocr::capture(game) else { return stop("the screenshot failed") };
    let delay = delay.as_millis();
    note(session, pressed, &format!("screenshot of the game, {}x{}, after a delay of {delay} ms", game.width, game.height));
    let mouse = (start.0 - game.left, start.1 - game.top);
    let tooltip::Found { place, image: small, tiers, title_lines, seen } = match tooltip::find(&image, mouse, scale) {
        Ok(found) => found,
        Err(missing) => {
            stop(&format!("{}, mouse at {}, {}, delay {delay} ms: no item, or too early", missing.why, mouse.0, mouse.1));
            if let Some(title) = missing.without_tiers {
                ask_again(app, session, pressed, Rect { left: title.left + game.left, top: title.top + game.top, ..title }, game, scale);
            }
            return keep(app, &image, "no-tooltip");
        }
    };
    if let Some(language) = to_tell {
        stop("Windows has no text recognition to read it with");
        return tell(app, language, false);
    }
    note(session, pressed, &format!("tooltip found at {}, {}, {}x{}: {seen}", place.left, place.top, place.width, place.height));
    let on_screen = Rect { left: place.left + game.left, top: place.top + game.top, ..place };
    // A window of ours over it: our own text is never read.
    if overlay::covers(app, on_screen) {
        return stop("the LazyPoe2 overlay is over the tooltip");
    }
    if let Some(why) = over(session) {
        return stop(&format!("{why}, before the text is read"));
    }
    let maps = settings::current(app).map_check;
    let (tooltip, again) = match tooltip::read(&small, tiers, title_lines, maps.enabled && maps.stats.enabled, reader) {
        Ok(read) => read,
        Err(e) => return stop(&format!("the text can't be read: {e}")),
    };
    if let Some(why) = over(session) {
        return stop(&format!("{why}, once the text is read"));
    }
    let window = overlay::current_label(app);
    note(session, pressed, &format!("text {} ({} lines), sent to the {window} window", if again { "known from an earlier press" } else { "read" }, tooltip.reads.first().map_or(0, Vec::len)));
    let part = tooltip::part(&image, place);
    let screen = if debug::on() { image } else { Image { width: 0, height: 0, pixels: Vec::new() } };
    *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = Some(Pending { session, pressed, screen, place: on_screen, image: part, cursor, scale, delay });
    if let Err(e) = app.emit("tooltip-read", TooltipEvent { session, window, tooltip, language }) {
        stop(&format!("the window can't be told: {e}"));
    }
}

/// A press that saw a rare or magic item without its tiers: maybe the screenshot came before the game showed them.
/// Nothing is looked at again: a press reads the screen once at most.
struct Early {
    session: u64,
    pressed: Instant,
    /// The item's title, and the game, on screen.
    title: Rect,
    game: Rect,
    scale: f32,
}
static EARLY: Mutex<Option<Early>> = Mutex::new(None);

#[derive(Clone, Serialize)]
struct EarlyEvent {
    session: u64,
    window: String,
}

/// Has the window say, in the user's language, that Alt may be pressed again.
fn ask_again(app: &AppHandle, session: u64, pressed: Instant, title: Rect, game: Rect, scale: f32) {
    *EARLY.lock().unwrap_or_else(|e| e.into_inner()) = Some(Early { session, pressed, title, game, scale });
    let _ = app.emit("tooltip-early", EarlyEvent { session, window: overlay::current_label(app) });
}

/// Shows these words beside the item's title until the press is over.
#[tauri::command]
pub fn show_tooltip_early(session: u64, text: String) {
    let early = EARLY.lock().unwrap_or_else(|e| e.into_inner()).take_if(|e| e.session == session);
    let Some(Early { session, pressed, title, game, scale }) = early else { return };
    std::thread::spawn(move || {
        let shown = sign(&text, scale).and_then(|(width, height, picture)| {
            let place = beside(title, (width, height), game);
            in_window(place, &picture, || going_on(session), || note(session, pressed, "no tier seen: told to press Alt again"))
        });
        if let Err(e) = shown {
            note(session, pressed, &format!("the sign can't be shown: {e}"));
        }
    });
}

/// Above the title, else at its left or its right, else under it: never over the item's name.
fn beside(title: Rect, (width, height): (i32, i32), game: Rect) -> Rect {
    let gap = 4;
    let (right, left) = (game.left + game.width, title.left.max(game.left));
    let (left, top) = if title.top - height - gap >= game.top {
        (left.min(right - width), title.top - height - gap)
    } else if title.left - width - gap >= game.left {
        (title.left - width - gap, title.top.max(game.top))
    } else if title.left + title.width + gap + width <= right {
        (title.left + title.width + gap, title.top.max(game.top))
    } else {
        (left.min(right - width), title.top + title.height + gap)
    };
    Rect { left, top, width, height }
}

/// These words on a small dark plate: its size, and its picture as `in_window` wants it.
fn sign(text: &str, scale: f32) -> windows::core::Result<(i32, i32, Vec<u8>)> {
    let mut words: Vec<u16> = text.encode_utf16().collect();
    let (side, over) = ((10.0 * scale) as i32, (5.0 * scale) as i32);
    // SAFETY: plain GDI calls in a memory bitmap; its bits are copied out before it is released, as is every handle.
    unsafe {
        let memory = CreateCompatibleDC(None);
        let font = CreateFontW(
            -((18.0 * scale).round() as i32).max(12), 0, 0, 0, 400, 0, 0, 0, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, ANTIALIASED_QUALITY, 0, w!("Segoe UI"),
        );
        let old_font = SelectObject(memory, font.into());
        let mut area = RECT::default();
        DrawTextW(memory, &mut words, &mut area, DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
        let (width, height) = (area.right + side * 2, area.bottom + over * 2);
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: width, biHeight: -height, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() },
            ..Default::default()
        };
        let mut bits = std::ptr::null_mut();
        let made = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0).map(|bitmap| {
            let old = SelectObject(memory, bitmap.into());
            SetBkMode(memory, TRANSPARENT);
            SetTextColor(memory, COLORREF(0x00ff_ffff));
            let mut area = RECT { left: side, top: over, right: width, bottom: height };
            DrawTextW(memory, &mut words, &mut area, DT_SINGLELINE | DT_NOPREFIX);
            let _ = GdiFlush();
            let mut picture = std::slice::from_raw_parts(bits.cast::<u8>(), (width * height * 4) as usize).to_vec();
            SelectObject(memory, old);
            let _ = DeleteObject(bitmap.into());
            // White letters on black: how white a pixel is mixes the letters' colour and the plate's.
            for p in picture.as_chunks_mut::<4>().0 {
                let ink = p[1] as f32 / 255.0;
                for (k, (letter, plate)) in [(170.0, 14.0), (222.0, 16.0), (255.0, 20.0)].into_iter().enumerate() {
                    p[k] = ((letter * ink + plate * (1.0 - ink)) * 0.92) as u8;
                }
                p[3] = 235;
            }
            (width, height, picture)
        });
        SelectObject(memory, old_font);
        let _ = DeleteObject(font.into());
        let _ = DeleteDC(memory);
        made
    }
}

/// Keeps the screenshot already taken when something wasn't recognised in it, to see why: only while the
/// user records a problem, on this computer only, the last ones only (debug.rs).
fn keep(app: &AppHandle, image: &Image, why: &str) {
    if !debug::on() || image.pixels.is_empty() {
        return;
    }
    match ocr::to_png(image) {
        Ok(png) => debug::keep_picture(&format!("{}-{why}.png", log::file_time()), &png, || settings::current(app).tooltip_marks.enabled),
        Err(e) => debug::line(format!("[alt] screenshot not kept: {e}")),
    }
}

/// The settings changed: made ready when turned on; turned off, no screenshot of it stays.
pub fn settings_changed(app: &AppHandle, settings: &settings::Settings) {
    if settings.tooltip_marks.enabled {
        get_ready(app);
    } else {
        debug::forget_pictures();
    }
}

/// A modifier's lines, in pixels of a 1440 px high game from the top of the tooltip.
#[derive(Clone, Debug, Deserialize)]
pub struct MarkedLine {
    top: f32,
    bottom: f32,
    color: String,
}
/// A tier label ("T1"), by its middle.
#[derive(Clone, Debug, Deserialize)]
pub struct MarkedLabel {
    y: f32,
    color: String,
}

/// Draws the colours decided by tooltip-marks.ts over the tooltip read, unless its press is over.
/// `known`: the modifiers recognised for certain; `missed`: the tiers of the others; `base`: whether
/// the item's base was recognised; `language`: the game's, when it is known; `took`: how long deciding took there, in milliseconds.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn show_tooltip_marks(app: AppHandle, session: u64, base: bool, known: usize, missed: Vec<u32>, language: Option<String>, took: u32, lines: Vec<MarkedLine>, labels: Vec<MarkedLabel>) {
    let pending = PENDING.lock().unwrap_or_else(|e| e.into_inner()).take_if(|p| p.session == session);
    let Some(pending) = pending else { return };
    let language = LANGUAGES.iter().map(|(name, _)| *name).find(|name| language.as_deref() == Some(name));
    std::thread::spawn(move || {
        colour(&app, pending, base, known, &missed, took, &lines, &labels);
        // Once the colours are gone, or at once when there are none: that too is worth a report.
        if let Some(language) = language {
            tell(&app, language, true);
        }
    });
}

/// Shows the colours until the press is over.
#[allow(clippy::too_many_arguments)]
fn colour(app: &AppHandle, mut pending: Pending, base: bool, known: usize, missed: &[u32], took: u32, lines: &[MarkedLine], labels: &[MarkedLabel]) {
    let say = |text: &str| note(pending.session, pending.pressed, text);
    let found = if base { "base recognised" } else { "base not recognised" };
    say(&format!("{found}, {known} modifier(s) recognised, {} line(s) and {} tier label(s) to colour (decided in {took} ms)", lines.len(), labels.len()));
    if known == 0 {
        return keep(app, &pending.screen, "nothing-recognised");
    }
    if !missed.is_empty() {
        let tiers: Vec<_> = missed.iter().map(|t| format!("T{t}")).collect();
        say(&format!("not recognised, from the top: {} (delay {} ms)", tiers.join(", "), pending.delay));
        // Beside the colours, not before: it takes a moment.
        let app = app.clone();
        let screen = Image { width: pending.screen.width, height: pending.screen.height, pixels: std::mem::take(&mut pending.screen.pixels) };
        std::thread::spawn(move || keep(&app, &screen, "some-not-recognised"));
    }
    if lines.is_empty() && labels.is_empty() {
        return say("stopped, none of these modifiers has a colour to show");
    }
    let picture = paint(&pending, lines, labels);
    show(&pending, picture);
}

/// "#rrggbb"
fn color(text: &str) -> Option<[u8; 3]> {
    let hex = text.strip_prefix('#').filter(|h| h.len() == 6 && h.is_ascii())?;
    let part = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).ok();
    Some([part(0)?, part(2)?, part(4)?])
}

/// The text of each marked line and label drawn again in its colour, on the game's own letters, over a
/// faint veil on the line. Premultiplied BGRA, the size of the tooltip.
fn paint(p: &Pending, lines: &[MarkedLine], labels: &[MarkedLabel]) -> Vec<u8> {
    let (w, h, s) = (p.image.width, p.image.height, p.scale);
    let mut out = vec![0u8; (w * h * 4) as usize];
    // The game's cursor is in the screenshot: its shape isn't text.
    let (cx, cy) = (p.cursor.0 - p.place.left, p.cursor.1 - p.place.top);
    let on_cursor = |x: i32, y: i32| {
        let (dx, dy) = ((x - cx) as f32 / s, (y - cy) as f32 / s);
        (-6.0..=54.0).contains(&dx) && (-6.0..=70.0).contains(&dy)
    };
    let mut draw = |area: (f32, f32, f32, f32), hex: &str, veil: f32, dark: f32, bright: f32| {
        let Some([r, g, b]) = color(hex) else { return };
        let at = |v: f32, most: i32| ((v * s).round() as i32).clamp(0, most);
        for y in at(area.1, h)..at(area.3, h) {
            for x in at(area.0, w)..at(area.2, w) {
                let i = ((y * w + x) * 4) as usize;
                let level = p.image.pixels[i..i + 3].iter().copied().max().unwrap_or(0) as f32;
                let text = if on_cursor(x, y) { 0.0 } else { ((level - dark) / (bright - dark)).clamp(0.0, 1.0) };
                let alpha = veil.max(text);
                if alpha > 0.0 {
                    for (k, c) in [b, g, r].into_iter().enumerate() {
                        out[i + k] = (c as f32 * alpha).round() as u8;
                    }
                    out[i + 3] = (alpha * 255.0).round() as u8;
                }
            }
        }
    };
    let width = w as f32 / s;
    for line in lines {
        let (top, bottom) = (line.top + 1.0, line.bottom - 1.0);
        // The side columns get the veil only: "Prefix" and the tier keep their own colours.
        draw((6.0, top, 88.0, bottom), &line.color, 0.10, 256.0, 257.0);
        draw((88.0, top, width - 62.0, bottom), &line.color, 0.10, 95.0, 190.0);
        draw((width - 62.0, top, width - 6.0, bottom), &line.color, 0.10, 256.0, 257.0);
    }
    for label in labels {
        draw((width - 56.0, label.y - 9.0, width - 7.0, label.y + 11.0), &label.color, 0.0, 95.0, 160.0);
    }
    out
}

/// Shows the picture over the tooltip and takes it away when it must go. On its own thread: the
/// window belongs to it.
fn show(p: &Pending, picture: Vec<u8>) {
    let still = || going_on(p.session);
    let why = || over(p.session).unwrap_or("the press is over");
    match in_window(p.place, &picture, still, || note(p.session, p.pressed, "colours shown")) {
        Ok(true) => note(p.session, p.pressed, &format!("colours hidden, {}", why())),
        Ok(false) => note(p.session, p.pressed, &format!("stopped, {}, before the colours", why())),
        Err(e) => note(p.session, p.pressed, &format!("the colours can't be shown: {e}")),
    }
}

/// A window with this picture, on screen as long as `still` says: asked first right before it is shown.
/// False: it was over by then.
fn in_window(place: Rect, picture: &[u8], still: impl Fn() -> bool, shown: impl Fn()) -> windows::core::Result<bool> {
    let Rect { left, top, width, height } = place;
    assert_eq!(picture.len(), (width * height * 4) as usize);
    // SAFETY: plain window and GDI calls; the bitmap is exactly width × height × 4 bytes as asked, and
    // every handle made here is released before returning.
    unsafe {
        let style = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW;
        let window = CreateWindowExW(style, w!("STATIC"), w!(""), WS_POPUP, left, top, width, height, None, None, None, None)?;
        let mut result = Ok(false);
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits = std::ptr::null_mut();
        let memory = CreateCompatibleDC(None);
        let bitmap = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0);
        if let Ok(bitmap) = bitmap {
            std::ptr::copy_nonoverlapping(picture.as_ptr(), bits.cast::<u8>(), picture.len());
            let old = SelectObject(memory, bitmap.into());
            let size = SIZE { cx: width, cy: height };
            let blend = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, BlendFlags: 0, SourceConstantAlpha: 255, AlphaFormat: AC_SRC_ALPHA as u8 };
            let drawn = UpdateLayeredWindow(window, None, None, Some(&size), Some(memory), Some(&POINT::default()), COLORREF(0), Some(&blend), ULW_ALPHA);
            // The last look before showing: the press may be over since the read.
            if drawn.is_ok() && still() {
                SHOWN.store(true, Ordering::SeqCst);
                let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
                shown();
                stay(window, still);
                result = Ok(true);
            }
            result = drawn.and(result);
            SelectObject(memory, old);
            let _ = DeleteObject(bitmap.into());
        } else if let Err(e) = bitmap {
            result = Err(e);
        }
        let _ = DeleteDC(memory);
        let _ = DestroyWindow(window);
        SHOWN.store(false, Ordering::SeqCst);
        result
    }
}

fn stay(window: HWND, still: impl Fn() -> bool) {
    while still() {
        let mut message = MSG::default();
        // SAFETY: the messages of this thread's own window.
        unsafe {
            while PeekMessageW(&mut message, Some(window), 0, 0, PM_REMOVE).as_bool() {
                DispatchMessageW(&message);
            }
        }
        std::thread::sleep(POLL);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The code without its tests, whatever its line endings.
    fn shipped(file: &str) -> String {
        file.replace('\r', "").split("#[cfg(test)]").next().unwrap().to_string()
    }
    fn code() -> String {
        shipped(include_str!("alt_marks.rs"))
    }

    /// The user's rule: this feature never sends a key, nor touches the clipboard.
    #[test]
    fn sends_nothing_and_leaves_the_clipboard_alone() {
        for file in [code(), shipped(include_str!("tooltip.rs")), shipped(include_str!("numbers.rs"))] {
            for never in ["SendInput", "keybd_event", "mouse_event", "PostMessage", "SendMessage", "item_copy", "chat_command", "arboard", "clipboard_win", "GetClipboard", "SetClipboard", "OpenClipboard", "BlockInput", "LRESULT"] {
                assert!(!file.contains(never), "{never}");
            }
        }
    }

    /// GGG's rule: one press of a key, one screenshot at most, and it isn't in a loop.
    #[test]
    fn one_screenshot_per_press() {
        assert_eq!(code().matches("ocr::capture(").count(), 1);
        let code = code();
        let read = code.split("fn read(app").nth(1).unwrap().split("\n}\n").next().unwrap();
        let after_wait = read.split("while pressed.elapsed()").nth(1).unwrap().split_once("\n    }\n").unwrap().1;
        assert!(after_wait.contains("ocr::capture(") && !after_wait.contains("while ") && !after_wait.contains("for ") && !after_wait.contains("loop"));
        // Checked right before it, and again before drawing.
        assert!(after_wait.split("ocr::capture(").next().unwrap().trim_end().ends_with("let Ok(image) =") && after_wait.split("ocr::capture(").next().unwrap().contains("if !going_on(session)"));
        assert!(code.split("fn show(").nth(1).unwrap().split("in_window(").next().unwrap().contains("going_on(p.session)"));
        assert!(code.split("fn in_window(").nth(1).unwrap().split("ShowWindow(window").next().unwrap().trim_end().ends_with("let _ =") && code.contains("if drawn.is_ok() && still() {"));
    }

    /// The sign never goes over the item's name nor out of the game, and nothing is read again for it.
    #[test]
    fn the_sign_is_beside_the_title() {
        let game = Rect { left: 100, top: 50, width: 2560, height: 1440 };
        let at = |left: i32, top: i32, width: i32| {
            let title = Rect { left, top, width, height: 82 };
            let r = beside(title, (400, 34), game);
            assert!(r.left >= game.left && r.left + r.width <= game.left + game.width && r.top >= game.top && r.top + r.height <= game.top + game.height, "{left} {top}");
            assert!(r.left + r.width <= title.left || r.left >= title.left + title.width || r.top + r.height <= title.top || r.top >= title.top + title.height, "{left} {top}");
            (r.left, r.top)
        };
        assert_eq!(at(1000, 400, 896), (1000, 362));
        assert_eq!(at(1000, 47, 896), (596, 50)); // at the top of the screen, as most tall tooltips
        assert_eq!(at(95, 47, 896), (995, 50));
        assert_eq!(at(1760, 400, 905), (1760, 362));
        assert_eq!(at(300, 47, 2200), (300, 133));
        let code = code();
        for part in ["fn ask_again(", "pub fn show_tooltip_early("] {
            let body = code.split(part).nth(1).unwrap().split("\n}\n").next().unwrap();
            assert!(["ocr::", "tooltip::", "loop", "while", "read("].iter().all(|never| !body.contains(never)), "{part}");
        }
    }

    #[test]
    fn the_sign_has_its_words_in_every_alphabet() {
        for text in ["No tier seen", "Уровни не видны", "등급이 보이지 않습니다", "看不到階層"] {
            let (width, height, picture) = sign(text, 1.0).unwrap();
            assert!(width > 60 && height > 20 && picture.len() == (width * height * 4) as usize);
            // Letters on the plate, never brighter than its alpha allows.
            assert!(picture.as_chunks::<4>().0.iter().filter(|p| p[2] > 200).count() > 30, "{text}");
            assert!(picture.as_chunks::<4>().0.iter().all(|p| p[..3].iter().all(|&c| c <= p[3])));
        }
    }

    /// What could never be recognised costs no screenshot, and two presses never read together.
    #[test]
    fn nothing_is_read_without_a_language_and_an_engine_nor_twice_at_once() {
        for (item, language) in [("Item Class: Amulets\r\nRarity: Rare", 1), ("Classe d'objet : Amulettes", 2), ("Classe d’objet: Amulettes", 2), ("Clase de objeto: Amuletos", 3), ("Класс предмета: Амулеты", 4), ("아이템 종류: 목걸이", 5), ("物品種類: 項鍊", 6), ("Gegenstandsklasse: Amulette", OTHER)] {
            assert_eq!(language_of(item), language, "{item}");
        }
        let code = code();
        let before = code.split("fn read(app").nth(1).unwrap().split("ocr::capture(").next().unwrap();
        let at = |text: &str| before.find(text).unwrap_or_else(|| panic!("{text}"));
        assert!(at("language == OTHER") < at("while pressed.elapsed()") && at("if !readable && to_tell.is_none()") < at("while pressed.elapsed()"));
        // The press is looked at again once it is its turn.
        assert!(at("let _one = READING.lock()") < at("if !going_on(session)"));
    }

    /// The notice: once per language, never for English, and never over the tooltip.
    #[test]
    fn a_language_never_tried_is_told_once_and_english_never() {
        assert!(!untold("en", &[]));
        assert!(untold("ko", &[]) && untold("ko", &["fr".into()]));
        assert!(!untold("ko", &["fr".into(), "ko".into()]));
        TOLD.lock().unwrap().push("es");
        assert!(!untold("es", &[]) && untold("ru", &[]));
        let code = code();
        let tell = code.split("fn tell(").nth(1).unwrap().split("\n}\n").next().unwrap();
        let at = |text: &str| tell.find(text).unwrap_or_else(|| panic!("{text}"));
        assert!(at("if !untold(") < at("while win::is_key_down(VK_MENU)") && at("while win::is_key_down(VK_MENU)") < at("!win::is_game_focused()"));
        assert!(at("!win::is_game_focused()") < at("app.emit("));
    }

    /// Without a problem recording, a press leaves no trace: no line in the log, no picture.
    #[test]
    fn a_press_leaves_no_trace_unless_a_problem_is_recorded() {
        let code = code();
        assert_eq!(code.matches("log::line(").count(), 1); // "ready for the first press", once per start
        assert!(code.split("fn get_ready(").nth(1).unwrap().split("\n}\n").next().unwrap().contains("log::line("));
        for part in ["fn note(", "fn keep("] {
            assert!(code.split(part).nth(1).unwrap().split("\n}\n").next().unwrap().contains("debug::on()"), "{part}");
        }
        assert!(!code.contains("fs::write"));
    }

    #[test]
    fn a_screenshot_saved_is_the_same_once_read_again() {
        let pixels: Vec<u8> = (0..40 * 30).flat_map(|i| [(i % 251) as u8, (i / 7 % 256) as u8, 90, 255]).collect();
        let again = ocr::load(&ocr::to_png(&Image { width: 40, height: 30, pixels: pixels.clone() }).unwrap()).unwrap();
        assert!(again.width == 40 && again.height == 30 && again.pixels == pixels);
    }

    #[test]
    fn starts_on_a_real_press_of_alt_alone_in_the_game() {
        assert!(may_start(false, false, true));
        assert!(!may_start(true, false, true)); // a repeat of the held key
        assert!(!may_start(false, true, true)); // Ctrl + Alt, Shift + Alt, AltGr
        assert!(!may_start(false, false, false)); // another window, the game closed or minimised
    }

    /// Alt pressed in another program and held while coming back to the game: its repeats are not a press.
    #[test]
    fn alt_held_into_the_game_does_nothing_until_pressed_again() {
        let mut down = false;
        let mut press = |game: bool| may_start(std::mem::replace(&mut down, true), false, game);
        assert!(!press(false));
        assert!(!press(true));
        assert!(!press(true));
        down = false; // released
        assert!(may_start(std::mem::replace(&mut down, true), false, true));
    }

    #[test]
    fn stops_when_alt_the_press_or_the_game_goes() {
        assert!(may_go_on(true, true, true));
        assert!(!may_go_on(false, true, true)); // another key, a click, a new press
        assert!(!may_go_on(true, false, true));
        assert!(!may_go_on(true, true, false)); // Alt + Tab
    }

    /// The game keeps its tooltip as long as Alt is held, wherever the mouse goes: so do the colours, and
    /// moving the mouse doesn't end a read either.
    #[test]
    fn the_mouse_may_go_anywhere_while_alt_is_held() {
        let code = code();
        // Where the mouse is only tells which tooltip is the item's, and where the game's cursor is drawn.
        assert_eq!(code.matches("cursor_pos()").count(), 2);
        for part in ["fn may_go_on(", "fn going_on(", "fn over(", "fn show(", "fn stay("] {
            let body = code.split(part).nth(1).unwrap().split("\n}\n").next().unwrap();
            assert!(!body.contains("cursor"), "{part}");
        }
    }

    /// Everything else that may change or close the tooltip ends the press.
    #[test]
    fn a_key_a_click_the_wheel_or_alt_released_end_the_press() {
        let hooks = shipped(include_str!("hotkeys.rs"));
        for end in ["alt_marks::alt_up()", "End::Key)", "End::Mouse)"] {
            assert!(hooks.contains(end), "{end}");
        }
        for end in [End::Released, End::Key, End::Mouse, End::ScreenRead] {
            let session = SESSION.load(Ordering::SeqCst);
            cancel(end);
            assert!(!may_go_on(current(session), true, true));
        }
    }

    #[test]
    fn the_delay_is_the_users_within_limits() {
        assert_eq!([0, 10, 50, 250, 500, 9000].map(|ms| wait(ms).as_millis()), [0, 10, 50, 250, 500, 500]);
        // Read from the settings at each press: a change needs no restart.
        assert!(code().split("fn alt_down(").nth(1).unwrap().split("\n}\n").next().unwrap().contains("wait(marks.delay_ms)"));
    }

    #[test]
    fn paints_the_letters_only_where_asked() {
        // A tooltip 300 × 60, dark, with one bright pixel in the text and one in the tier column.
        let mut image = Image { width: 300, height: 60, pixels: vec![10; 300 * 60 * 4] };
        for (x, y) in [(150, 20), (260, 20), (150, 50)] {
            let i = (y * 300 + x) * 4;
            image.pixels[i..i + 3].fill(230);
        }
        let p = Pending { session: 0, pressed: Instant::now(), screen: Image { width: 0, height: 0, pixels: Vec::new() }, place: Rect { left: 0, top: 0, width: 300, height: 60 }, image, cursor: (-500, 0), scale: 1.0, delay: 0 };
        let alpha = |out: &[u8], x: usize, y: usize| out[(y * 300 + x) * 4 + 3];
        let out = paint(&p, &[MarkedLine { top: 5.0, bottom: 35.0, color: "#00ff00".into() }], &[]);
        assert_eq!(alpha(&out, 150, 20), 255);
        assert!(alpha(&out, 260, 20) < 40 && alpha(&out, 100, 20) < 40 && alpha(&out, 100, 20) > 0);
        assert_eq!(alpha(&out, 150, 50), 0);
        let out = paint(&p, &[], &[MarkedLabel { y: 20.0, color: "#ffd700".into() }]);
        assert_eq!(&out[(20 * 300 + 260) * 4..][..4], [0, 0xd7, 0xff, 255]);
        assert_eq!(alpha(&out, 150, 20), 0);
        // A colour that isn't one draws nothing.
        assert!(paint(&p, &[], &[MarkedLabel { y: 20.0, color: "gold".into() }]).iter().all(|&v| v == 0));
    }

    /// Shows a real window for a moment at the top left of the screen: `cargo test real_window -- --ignored`.
    #[test]
    #[ignore]
    fn a_real_window_is_seen_lets_the_mouse_through_and_goes() {
        use std::cell::Cell;
        let place = Rect { left: 40, top: 40, width: 60, height: 40 };
        let picture = [61u8, 197, 255, 255].repeat(60 * 40);
        let front = win::foreground();
        let turns = Cell::new(0);
        let over = in_window(place, &picture, || {
            turns.set(turns.get() + 1);
            if turns.get() == 15 {
                let seen = ocr::capture(place).unwrap();
                assert_eq!(&seen.pixels[..3], &[61, 197, 255]);
                assert_eq!(win::foreground(), front);
                // SAFETY: a plain question to Windows about a window handle.
                let class = unsafe {
                    let mut name = [0u16; 32];
                    let n = windows::Win32::UI::WindowsAndMessaging::GetClassNameW(HWND(win::window_at((60, 60)) as _), &mut name);
                    String::from_utf16_lossy(&name[..n as usize])
                };
                assert_ne!(class, "Static");
            }
            turns.get() < 20
        }, || {});
        assert!(matches!(over, Ok(true)));
        assert_eq!(turns.get(), 20);
        std::thread::sleep(Duration::from_millis(60));
        assert_ne!(&ocr::capture(place).unwrap().pixels[..3], &[61, 197, 255]);
    }

    /// The colours over saved screenshots, to look at: after tooltip.rs's `reads_saved_tooltips`, with
    /// `MARKS_IN` (name → place, lines and labels) and `MARKS_OUT`, a folder for raw BGRA pictures.
    #[test]
    #[ignore]
    fn paints_saved_pictures() {
        let folder = std::env::var("TOOLTIP_IMAGES").expect("TOOLTIP_IMAGES");
        let marks: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(std::env::var("MARKS_IN").unwrap()).unwrap()).unwrap();
        for (name, m) in marks.as_object().unwrap() {
            let image = ocr::load(&std::fs::read(format!("{folder}/{name}.png")).unwrap()).unwrap();
            let n = |k: &str| m["place"][k].as_i64().unwrap() as i32;
            let place = Rect { left: n("x"), top: n("y"), width: n("width"), height: n("height") };
            let p = Pending { session: 0, pressed: Instant::now(), screen: Image { width: 0, height: 0, pixels: Vec::new() }, place, image: tooltip::part(&image, place), cursor: (n("cx"), n("cy")), scale: m["scale"].as_f64().unwrap() as f32, delay: 0 };
            let out = paint(&p, &serde_json::from_value::<Vec<_>>(m["lines"].clone()).unwrap(), &serde_json::from_value::<Vec<_>>(m["labels"].clone()).unwrap());
            std::fs::write(format!("{}/{name}.bgra", std::env::var("MARKS_OUT").unwrap()), out).unwrap();
        }
    }

    /// How long the screenshot, the painting and the window take: `cargo test --release times_the_drawing -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn times_the_drawing() {
        let place = Rect { left: 40, top: 40, width: 1050, height: 640 };
        let ms = |start: Instant| (start.elapsed().as_secs_f32() * 10000.0).round() / 10.0;
        for turn in 0..8 {
            let start = Instant::now();
            let screen = ocr::capture(Rect { left: 0, top: 0, width: 2560, height: 1440 }).unwrap();
            let captured = ms(start);
            let start = Instant::now();
            let p = Pending { session: 0, pressed: start, place, image: tooltip::part(&screen, place), screen, cursor: (0, 0), scale: 1.0, delay: 0 };
            let part = ms(start);
            let line = |top: f32| MarkedLine { top, bottom: top + 29.6, color: "#00ff00".into() };
            let start = Instant::now();
            let picture = paint(&p, &[line(300.0), line(330.0), line(360.0)], &[]);
            let painted = ms(start);
            let start = Instant::now();
            let shown = std::cell::Cell::new(0.0);
            let _ = in_window(place, &picture, || shown.get() == 0.0, || shown.set(ms(start)));
            println!("{turn}: screenshot {captured} ms, part {part}, painting {painted}, window {}", shown.get());
        }
    }
}
