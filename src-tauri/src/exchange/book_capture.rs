//! LazyTrader 2: the order book key (Alt+X, admin copy only). One capture of the game window per
//! press, read in two OCR passes (`book`), shown in the overlay and (unless turned off) saved for
//! measuring the reading. Only on the user's key press; nothing is sent to the game.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use windows::core::Interface;
use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapEncoder, BitmapPixelFormat, SoftwareBitmap};
use windows::Storage::Streams::{DataReader, DataWriter, InMemoryRandomAccessStream};
use windows_future::IAsyncOperation;

use super::book::{self, Area, Book, Columns};
use crate::ocr::{self, Image, Line};
use crate::{debug, log, overlay, settings, win};

/// Under the app's local data folder, beside exchange.sqlite.
pub const FOLDER: &str = "exchange-captures";
/// Unlabelled captures kept: past this, the oldest unlabelled ones go.
const KEEP: usize = 100;

/// The part of `image` inside `area` (clamped to the image), and where it starts. None if empty.
fn crop(image: &Image, area: Area) -> Option<(Image, (i32, i32))> {
    let x0 = area.x.clamp(0, image.width);
    let y0 = area.y.clamp(0, image.height);
    let x1 = (area.x + area.width).clamp(0, image.width);
    let y1 = (area.y + area.height).clamp(0, image.height);
    let (w, h) = (x1 - x0, y1 - y0);
    if w <= 0 || h <= 0 {
        return None;
    }
    let mut pixels = Vec::with_capacity((w * h * 4) as usize);
    for y in y0..y1 {
        let start = ((y * image.width + x0) * 4) as usize;
        pixels.extend_from_slice(&image.pixels[start..start + (w * 4) as usize]);
    }
    Some((Image { width: w, height: h, pixels }, (x0, y0)))
}

/// The image as a PNG file (Windows' own encoder: nothing to install).
fn png(image: &Image) -> windows::core::Result<Vec<u8>> {
    let writer = DataWriter::new()?;
    writer.WriteBytes(&image.pixels)?;
    let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
        &writer.DetachBuffer()?,
        BitmapPixelFormat::Bgra8,
        image.width,
        image.height,
        BitmapAlphaMode::Ignore,
    )?;
    let stream = InMemoryRandomAccessStream::new()?;
    let encoder = BitmapEncoder::CreateAsync(BitmapEncoder::PngEncoderId()?, &stream)?.join()?;
    encoder.SetSoftwareBitmap(&bitmap)?;
    encoder.FlushAsync()?.join()?;
    let size = stream.Size()? as u32;
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    let loaded = reader.LoadAsync(size)?.cast::<IAsyncOperation<u32>>()?.join()?;
    let mut bytes = vec![0u8; loaded as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

/// Whether `stem` is one of our capture names: "YYYY-MM-DD_HH-MM-SS", optionally "-N" after it.
fn is_capture_name(stem: &str) -> bool {
    let (base, extra) = match (stem.get(..19), stem.get(19..)) {
        (Some(base), Some(extra)) => (base, extra),
        _ => return false,
    };
    let shape_ok = base.bytes().enumerate().all(|(i, b)| match i {
        4 | 7 | 13 | 16 => b == b'-',
        10 => b == b'_',
        _ => b.is_ascii_digit(),
    });
    let extra_ok = extra.is_empty() || (extra.starts_with('-') && extra.len() > 1 && extra[1..].bytes().all(|b| b.is_ascii_digit()));
    shape_ok && extra_ok
}

/// Over `keep` unlabelled captures: the oldest unlabelled ones go (their .png and .json). Names
/// are timestamps, so they sort by age. Labelled ones never count and never go: they are the
/// measurement. Files that aren't our capture names are never touched.
fn prune(dir: &Path, keep: usize) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut stems: Vec<String> = entries
        .flatten()
        .filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".png")).map(String::from))
        .filter(|stem| is_capture_name(stem) && !dir.join(format!("{stem}.label.json")).exists())
        .collect();
    if stems.len() <= keep {
        return;
    }
    stems.sort();
    let extra = stems.len() - keep;
    for stem in stems.into_iter().take(extra) {
        let _ = std::fs::remove_file(dir.join(format!("{stem}.png")));
        let _ = std::fs::remove_file(dir.join(format!("{stem}.json")));
    }
}

/// What one read gives: the book, or why there is none, and both passes' OCR lines.
pub struct Read {
    pub book: Result<Book, String>,
    pub first: Vec<Line>,
    pub second: Vec<Line>,
    /// Pass-2 column reads that failed ("available ratio: <error>").
    pub errors: Vec<String>,
}

/// OCR can't take an image over this many pixels a side.
const MAX_SIDE: i32 = 4096;
pub const TOO_LARGE: &str = "The game window is too large for text recognition (over 4096 pixels).";

/// Reads a whole capture (coordinates: the image's own). Pass 1 at 1× (a 2338 px wide window
/// doesn't fit OCR's 4096 px enlarged); pass 2 the book enlarged (`book::scale_for`), several
/// times (`READS`): the four columns each on their own, and each side's rows whole.
pub fn read_image(image: &Image, market: &Market) -> Read {
    read_image_with(image, market, READS)
}

/// How the second pass enlarges a column for the OCR. `READS` uses `Smooth` and `SmoothInverted`;
/// `Pixels` is kept for the measurement (`BOOK_READS`), to compare against.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Enlarge {
    /// Each pixel a square (`ocr::read`'s own enlargement). Measurement only.
    Pixels,
    /// Smoothly (bilinear): the thin colon and the 1 keep their shape.
    Smooth,
    /// Smoothly, then grey with dark text on light: reads some values `Smooth` misses.
    SmoothInverted,
}

/// What a second-pass read crops: each column on its own, or each side's rows whole (ratio and
/// stock together: short ones such as "1 : 12" or a stock of 5 are read more often in a row).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shape {
    Columns,
    Rows,
}

/// The second pass's reads: a shape, an enlargement and `scale_for`'s scale plus the number (at
/// least twice); a row counts when two reads agree (`book::assemble_reads`). Chosen by measuring
/// saved captures.
/// (30.12.2026, 12 captures, 144 levels: 86 % read, none wrong (parser 7); the smooth ones alone 81 %.
/// The inverted ones add ~0.7 s in a debug build.)
const READS: &[(Shape, Enlarge, i32)] = &[
    (Shape::Columns, Enlarge::Smooth, -1),
    (Shape::Columns, Enlarge::Smooth, 0),
    (Shape::Columns, Enlarge::Smooth, 1),
    (Shape::Rows, Enlarge::Smooth, -1),
    (Shape::Rows, Enlarge::Smooth, 0),
    (Shape::Rows, Enlarge::Smooth, 1),
    (Shape::Columns, Enlarge::SmoothInverted, -1),
    (Shape::Columns, Enlarge::SmoothInverted, 0),
    (Shape::Columns, Enlarge::SmoothInverted, 1),
    (Shape::Rows, Enlarge::SmoothInverted, -1),
    (Shape::Rows, Enlarge::SmoothInverted, 0),
    (Shape::Rows, Enlarge::SmoothInverted, 1),
];

/// Each pixel of `image` becomes `s` × `s`, blended with its neighbours (bilinear).
fn smooth(image: &Image, s: i32) -> Image {
    let (w, h) = (image.width * s, image.height * s);
    let mut pixels = vec![0u8; (w * h * 4) as usize];
    let at = |x: i32, y: i32, c: i32| image.pixels[((y * image.width + x) * 4 + c) as usize] as f32;
    for y in 0..h {
        let fy = ((y as f32 + 0.5) / s as f32 - 0.5).max(0.0);
        let y0 = (fy as i32).min(image.height - 1);
        let y1 = (y0 + 1).min(image.height - 1);
        let ty = fy - y0 as f32;
        for x in 0..w {
            let fx = ((x as f32 + 0.5) / s as f32 - 0.5).max(0.0);
            let x0 = (fx as i32).min(image.width - 1);
            let x1 = (x0 + 1).min(image.width - 1);
            let tx = fx - x0 as f32;
            for c in 0..4 {
                let v = at(x0, y0, c) * (1.0 - tx) * (1.0 - ty) + at(x1, y0, c) * tx * (1.0 - ty) + at(x0, y1, c) * (1.0 - tx) * ty + at(x1, y1, c) * tx * ty;
                pixels[((y * w + x) * 4 + c) as usize] = v.round() as u8;
            }
        }
    }
    Image { width: w, height: h, pixels }
}

/// Grey, dark text on light (the game's light text on a dark panel, turned over), for
/// `Enlarge::SmoothInverted`.
fn inverted(image: &Image) -> Image {
    let mut pixels = image.pixels.clone();
    for p in pixels.chunks_mut(4) {
        let light = 0.299 * p[2] as f32 + 0.587 * p[1] as f32 + 0.114 * p[0] as f32;
        let v = (255.0 - light).round().clamp(0.0, 255.0) as u8;
        p[..3].fill(v);
        p[3] = 255;
    }
    Image { width: image.width, height: image.height, pixels }
}

/// One column read enlarged `scale` times, its boxes back in the capture's pixels.
fn read_column(part: &Image, origin: (i32, i32), scale: u32, how: Enlarge) -> Result<Vec<Line>, String> {
    if how == Enlarge::Pixels {
        return ocr::read(part, "en", scale, origin);
    }
    let s = scale as i32;
    let big = smooth(part, s);
    let big = if how == Enlarge::SmoothInverted { inverted(&big) } else { big };
    let lines = ocr::read(&big, "en", 1, (0, 0))?;
    Ok(lines
        .into_iter()
        .map(|l| Line { x: origin.0 + l.x / s, y: origin.1 + l.y / s, width: l.width / s, height: l.height / s, ..l })
        .collect())
}

/// Which side of a column's crop is the split between the Ratio and Stock columns, where text
/// may be cut.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Cut {
    /// A whole side's rows: nothing cut.
    None,
    /// A Ratio column: a wide ratio's last glyph may be cut ("10.90" read "10.9C").
    Right,
    /// A Stock column: a ratio's cut-off end may show at its left.
    Left,
}

/// A crop's lines (from `x0` to `x1`, the capture's pixels) without those within `near` of its
/// cut side: what OCR made of a cut glyph is a misread. `near` is a quarter text height (3 px at
/// 13): scaled back, a box's edge is up to 2 px short. A glyph lost whole at the edge leaves a box
/// further in, but then a ratio has one decimal or a whole number a tenth of its value (refused
/// by `book`'s two decimals and market price). Measured (21.12.2026, 975 px): 2 px 85 % of the
/// levels read, a quarter height 83 %, half a height 73 %; none wrong. Left out: the row's other
/// reads (and the whole-row reads, which see it whole) read it.
fn uncut(lines: Vec<Line>, x0: i32, x1: i32, cut: Cut, near: i32) -> Vec<Line> {
    lines
        .into_iter()
        .filter(|l| match cut {
            Cut::None => true,
            Cut::Right => x1 - (l.x + l.width) > near,
            Cut::Left => l.x - x0 > near,
        })
        .collect()
}

/// `read_image` with given second-pass reads (the measurement compares them).
pub fn read_image_with(image: &Image, market: &Market, reads: &[(Shape, Enlarge, i32)]) -> Read {
    let failed = |e: String, first: Vec<Line>| Read { book: Err(e), first, second: Vec::new(), errors: Vec::new() };
    if image.width > MAX_SIDE || image.height > MAX_SIDE {
        return failed(TOO_LARGE.into(), Vec::new());
    }
    let first = match ocr::read(image, "en", 1, (0, 0)) {
        Ok(lines) => lines,
        Err(e) => return failed(e, Vec::new()),
    };
    let anchors = match book::find_anchors(&first) {
        Ok(a) => a,
        Err(reason) => return failed(reason.into(), first),
    };
    let grid = book::grid(&anchors);
    let base = book::scale_for(grid.text_height) as i32;
    let mut second = Vec::new();
    let mut errors = Vec::new();
    let mut all = Vec::new();
    for &(shape, how, delta) in reads {
        let scale = (base + delta).max(2) as u32;
        let mut column = |name: &str, area: Area, cut: Cut| -> Vec<Line> {
            let Some((part, origin)) = crop(image, area) else { return Vec::new() };
            match read_column(&part, origin, scale, how) {
                Ok(lines) => {
                    second.extend(lines.iter().cloned());
                    uncut(lines, origin.0, origin.0 + part.width, cut, grid.text_height / 4)
                }
                Err(e) => {
                    errors.push(format!("{name} ({how:?} ×{scale}): {e}"));
                    Vec::new()
                }
            }
        };
        let both = |ratio: Area, stock: Area| Area { width: stock.x + stock.width - ratio.x, ..ratio };
        all.push(match shape {
            Shape::Columns => Columns {
                available_ratio: column("available ratio", grid.available_ratio, Cut::Right),
                available_stock: column("available stock", grid.available_stock, Cut::Left),
                competing_ratio: column("competing ratio", grid.competing_ratio, Cut::Right),
                competing_stock: column("competing stock", grid.competing_stock, Cut::Left),
            },
            Shape::Rows => book::columns_from_rows(
                &column("available rows", both(grid.available_ratio, grid.available_stock), Cut::None),
                &column("competing rows", both(grid.competing_ratio, grid.competing_stock), Cut::None),
                grid.available_stock.x,
            ),
        });
    }
    // The names as the scanner spells them (OCR may read other capitals), as `assemble_reads` does.
    let spelled = |n: &Option<String>| n.as_deref().map(|n| book::known_spelling(n, &market.names));
    let reference = spelled(&anchors.want).zip(spelled(&anchors.have)).and_then(|(w, h)| market.price(&w, &h));
    let book = book::assemble_reads(&anchors, &grid, &all, &market.names, reference);
    Read { book: Ok(book), first, second, errors }
}

/// What the scanner's database (exchange.sqlite) tells about pairs: the currency names it knows,
/// and GGG's hourly traded amounts, for each pair's market price.
#[derive(Default)]
pub struct Market {
    /// Names a book's pair must be among (the three base currencies always are).
    pub names: HashSet<String>,
    ids: HashMap<String, String>,
    /// Names more than one id carries: no price (which one a book shows can't be told).
    ambiguous: HashSet<String>,
    volumes: HashMap<(String, String), (u64, u64)>,
}

impl Market {
    /// From the database at `db`; without one (or unreadable: logged), the three base names only.
    pub fn load(db: &Path) -> Market {
        let mut market = Market::default();
        // Opening a missing database would create an empty one.
        if db.exists() {
            let read = super::store::open(db).and_then(|c| Ok((super::store::names(&c)?, super::store::pair_volumes(&c)?)));
            match read {
                Ok((names, volumes)) => {
                    for (id, name) in &names {
                        if market.ids.insert(name.clone(), id.clone()).is_some() {
                            market.ambiguous.insert(name.clone());
                        }
                    }
                    market.names = names.into_values().collect();
                    market.volumes = volumes;
                }
                // Every pair is then refused: say why.
                Err(e) => log::line(format!("Order book: the scanner's database not read: {e}")),
            }
        }
        market.names.extend(["Exalted Orb", "Chaos Orb", "Divine Orb"].map(String::from));
        market
    }

    /// What is given for one of what is wanted, on average over the last day of the league fetched
    /// last (`store::pair_volumes`; both directions of the market): the price a book's ratios are
    /// checked against.
    pub fn price(&self, want: &str, have: &str) -> Option<f64> {
        if self.ambiguous.contains(want) || self.ambiguous.contains(have) {
            return None;
        }
        let (w, h) = (self.ids.get(want)?, self.ids.get(have)?);
        let (want_amount, have_amount) = match (self.volumes.get(&(w.clone(), h.clone())), self.volumes.get(&(h.clone(), w.clone()))) {
            (Some(&(a, b)), None) => (a, b),
            (None, Some(&(a, b))) => (b, a),
            (Some(&(a, b)), Some(&(c, d))) => (a + d, b + c),
            (None, None) => return None,
        };
        (want_amount > 0 && have_amount > 0).then(|| have_amount as f64 / want_amount as f64)
    }
}

/// "2026-12-21_18-03-12": local time, sorts by age.
fn stamp() -> String {
    use windows::Win32::System::SystemInformation::GetLocalTime;
    // SAFETY: plain Win32 call with no arguments.
    let t = unsafe { GetLocalTime() };
    format!("{:04}-{:02}-{:02}_{:02}-{:02}-{:02}", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond)
}

/// What a capture's .json holds: enough to read it again with a newer parser.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Saved<'a> {
    width: i32,
    height: i32,
    parser_version: u32,
    first: &'a [Line],
    second: &'a [Line],
    errors: &'a [String],
    book: Option<&'a Book>,
    error: Option<&'a str>,
}

/// Saves the capture (.png) and its read (.json); the name is returned for the overlay.
fn save(dir: &Path, image: &Image, read: &Read) -> Result<String, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let base = stamp();
    let mut name = base.clone();
    let mut n = 2;
    while dir.join(format!("{name}.png")).exists() {
        name = format!("{base}-{n}");
        n += 1;
    }
    let bytes = png(image).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(format!("{name}.png")), bytes).map_err(|e| e.to_string())?;
    let saved = Saved {
        width: image.width,
        height: image.height,
        parser_version: book::PARSER_VERSION,
        first: &read.first,
        second: &read.second,
        errors: &read.errors,
        book: read.book.as_ref().ok(),
        error: read.book.as_ref().err().map(String::as_str),
    };
    let json = serde_json::to_vec_pretty(&saved).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(format!("{name}.json")), json).map_err(|e| e.to_string())?;
    prune(dir, KEEP);
    Ok(name)
}

/// What the overlay gets.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BookEvent {
    book: Option<Book>,
    error: Option<String>,
    /// The saved capture's name, for telling which one showed what.
    file: Option<String>,
    window: String,
}

/// Alt+X: one capture of the game window, read, shown in the overlay, saved (if on).
pub fn on_book_read(app: &AppHandle) {
    let current = settings::current(app);
    if !current.admin {
        return;
    }
    debug::line("[book] order book key pressed");
    if !win::is_game_focused() && !overlay::is_focused(app) {
        debug::line("[book] ignored: the game isn't in front");
        return;
    }
    // The screen read's flag: the two never run at once.
    // A session number of its own, far from the screen read's (they count up from 1).
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(u64::MAX / 2);
    let session = NEXT.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let taken = crate::READING.compare_exchange(0, session, std::sync::atomic::Ordering::SeqCst, std::sync::atomic::Ordering::SeqCst);
    let Some(busy) = taken.ok().map(|_| crate::Reading(session)) else {
        debug::line("[book] ignored: a read is already in progress");
        return;
    };
    let Some(game) = win::game_client_rect() else {
        debug::line("[book] ignored: no game window");
        return;
    };
    overlay::set_anchor(app, overlay::Anchor { cursor: win::cursor_pos(), game, sticky: true, trade: false });
    let save_captures = current.save_book_captures;
    let app = app.clone();
    std::thread::spawn(move || {
        let _busy = busy;
        let start = Instant::now();
        // Our overlays hidden for the capture: the book under them is read, not them.
        let hidden = overlay::hide_for_capture(&app);
        if !hidden.is_empty() {
            std::thread::sleep(Duration::from_millis(60));
        }
        // The key was pressed in the game; if the focus has moved on, nothing is captured.
        if !win::is_game_focused() && !overlay::is_focused(&app) {
            debug::line("[book] ignored: the game isn't in front any more");
            overlay::show_after_capture(&app, &hidden);
            return;
        }
        let image = ocr::capture(game);
        overlay::show_after_capture(&app, &hidden);
        // After show_after_capture: switching to the spare window first would leave a pinned
        // overlay hidden. A failed capture isn't a new result: its error goes where it is.
        // None: another check came meanwhile, and shows its own result.
        let Some(window) = (if image.is_ok() { overlay::target_for_new_item(&app) } else { Some(overlay::current_label(&app)) }) else { return };
        let _ = app.emit("book-reading", &window);
        let event = match image {
            Err(error) => {
                log::line(format!("Order book: {error}"));
                BookEvent { book: None, error: Some(error), file: None, window }
            }
            Ok(image) => {
                // Off the key handler's thread: this opens the database.
                let local = app.path().app_local_data_dir().ok();
                let market = local.as_ref().map(|d| Market::load(&d.join("exchange.sqlite"))).unwrap_or_default();
                let save_to = local.as_ref().filter(|_| save_captures).map(|d| d.join(FOLDER));
                let read = read_image(&image, &market);
                let file = save_to.as_deref().and_then(|dir| {
                    save(dir, &image, &read)
                        .map_err(|e| {
                            debug::line(format!("[book] capture not saved: {e}"));
                            log::line(format!("Order book: capture not saved: {e}"));
                        })
                        .ok()
                });
                // The time only: what was read stays out of the log.
                log::line(format!("Order book: read in {} ms.", start.elapsed().as_millis()));
                let (book, error) = match read.book {
                    Ok(b) => (Some(b), None),
                    Err(e) => (None, Some(e)),
                };
                BookEvent { book, error, file, window }
            }
        };
        let _ = app.emit("book-read", event);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image(width: i32, height: i32) -> Image {
        let pixels = (0..width * height).flat_map(|i| [i as u8, (i >> 8) as u8, 7, 255]).collect();
        Image { width, height, pixels }
    }

    #[test]
    fn crop_takes_the_area_clamped_to_the_image() {
        let img = image(10, 8);
        let (part, origin) = crop(&img, Area { x: 8, y: 6, width: 5, height: 5 }).unwrap();
        assert_eq!((part.width, part.height, origin), (2, 2, (8, 6)));
        // Its first pixel is the image's (8, 6): index 6 · 10 + 8 = 68.
        assert_eq!(&part.pixels[0..4], &[68, 0, 7, 255]);
        assert!(crop(&img, Area { x: 20, y: 0, width: 5, height: 5 }).is_none());
    }

    #[test]
    fn png_reads_back_the_same_pixels() {
        let img = image(6, 4);
        let back = ocr::load(&png(&img).unwrap()).unwrap();
        assert_eq!((back.width, back.height), (6, 4));
        assert_eq!(back.pixels, img.pixels);
    }

    fn capture_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("lt2-book-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn add_capture(dir: &Path, stem: &str) {
        std::fs::write(dir.join(format!("{stem}.png")), b"x").unwrap();
        std::fs::write(dir.join(format!("{stem}.json")), b"{}").unwrap();
    }

    #[test]
    fn capture_names_are_timestamps() {
        assert!(is_capture_name("2026-12-21_10-00-00"));
        assert!(is_capture_name("2026-12-21_10-00-00-2"));
        assert!(!is_capture_name("2026-12-21_10-00-00-"));
        assert!(!is_capture_name("2026-12-21_10-00-00-x"));
        assert!(!is_capture_name("2026-12-21_10-00-0"));
        assert!(!is_capture_name("2026-12-21 10-00-00"));
        assert!(!is_capture_name("000"));
        assert!(!is_capture_name("ä2026-12-21_10-00-00"));
    }

    #[test]
    fn prune_keeps_labelled_and_newest() {
        let dir = capture_dir("prune");
        let stems = ["2026-12-21_10-00-00", "2026-12-21_10-00-01", "2026-12-21_10-00-02", "2026-12-21_10-00-03"];
        for stem in stems {
            add_capture(&dir, stem);
        }
        std::fs::write(dir.join("2026-12-21_10-00-00.label.json"), b"{}").unwrap();
        std::fs::write(dir.join("000.png"), b"x").unwrap();
        prune(&dir, 2);
        let left = |stem: &str| dir.join(format!("{stem}.png")).exists();
        assert!(left(stems[0]), "labelled stays");
        // Three unlabelled, keep 2: the oldest (…01) goes, with its .json.
        assert!(!left(stems[1]) && !dir.join(format!("{}.json", stems[1])).exists());
        assert!(left(stems[2]) && left(stems[3]), "the newest two unlabelled stay");
        assert!(left("000"), "a stray file is never touched");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn prune_counts_only_unlabelled() {
        let dir = capture_dir("prune-labelled");
        let stems = ["2026-12-21_10-00-00", "2026-12-21_10-00-01", "2026-12-21_10-00-02", "2026-12-21_10-00-03"];
        for stem in stems {
            add_capture(&dir, stem);
        }
        // Three labelled, more than keep: they neither count nor go; the one unlabelled stays.
        for stem in &stems[..3] {
            std::fs::write(dir.join(format!("{stem}.label.json")), b"{}").unwrap();
        }
        prune(&dir, 1);
        assert!(stems.iter().all(|s| dir.join(format!("{s}.png")).exists()));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_missing_database_still_knows_the_three_base_names() {
        let market = Market::load(&std::env::temp_dir().join("lt2-no-such-dir").join("exchange.sqlite"));
        let want: HashSet<String> = ["Exalted Orb", "Chaos Orb", "Divine Orb"].map(String::from).into();
        assert_eq!(market.names, want);
        assert_eq!(market.price("Chaos Orb", "Exalted Orb"), None);
    }

    #[test]
    fn a_name_two_ids_carry_has_no_price() {
        // Two ids named alike (a tier misnamed, a renamed item): which one the book shows can't be
        // told, so no price for it; the name is still known.
        let path = std::env::temp_dir().join(format!("lt2-market-dup-{}.sqlite", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let mut c = super::super::store::open(&path).unwrap();
            let names = [("a1", "Orb A"), ("a2", "Orb A"), ("ex", "Exalted Orb"), ("ch", "Chaos Orb")].map(|(i, n)| (i.to_string(), n.to_string()));
            super::super::store::save_names(&mut c, &names).unwrap();
            let m = |a: &str, b: &str| super::super::api::HourMarket { a: a.into(), b: b.into(), vol_a: 10, vol_b: 120 };
            super::super::store::save_hour(&mut c, "L", 3600, &[m("a1", "ex"), m("a2", "ex"), m("ch", "ex")]).unwrap();
        }
        let market = Market::load(&path);
        assert!(market.names.contains("Orb A"));
        assert_eq!(market.price("Orb A", "Exalted Orb"), None);
        assert_eq!(market.price("Exalted Orb", "Orb A"), None);
        assert_eq!(market.price("Chaos Orb", "Exalted Orb"), Some(12.0));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_pairs_market_price_from_both_directions() {
        let id = |s: &str| s.to_string();
        let mut m = Market::default();
        m.ids = [("Chaos Orb", "chaos"), ("Exalted Orb", "exalted")].map(|(n, i)| (id(n), id(i))).into();
        // 100 chaos sold for 1 200 exalted one way, 50 chaos bought with 650 exalted the other.
        m.volumes = [((id("chaos"), id("exalted")), (100, 1200)), ((id("exalted"), id("chaos")), (650, 50))].into();
        assert_eq!(m.price("Chaos Orb", "Exalted Orb"), Some(1850.0 / 150.0));
        assert_eq!(m.price("Exalted Orb", "Chaos Orb"), Some(150.0 / 1850.0));
        assert_eq!(m.price("Chaos Orb", "Divine Orb"), None);
    }

    #[test]
    fn lines_touching_the_split_are_cut() {
        let l = |x: i32, width: i32| Line { text: "10.90".into(), x, y: 0, width, height: 13 };
        // A ratio crop from 791 to 871, 3 px near (a quarter of 13): one ending 3 px or less from
        // 871 is left out.
        let kept = uncut(vec![l(838, 29), l(838, 30), l(838, 31), l(838, 33)], 791, 871, Cut::Right, 3);
        assert_eq!(kept.iter().map(|l| l.width).collect::<Vec<_>>(), [29]);
        // A stock crop from 871: one starting within 3 px of it.
        let kept = uncut(vec![l(874, 6), l(875, 6), l(890, 20)], 871, 966, Cut::Left, 3);
        assert_eq!(kept.iter().map(|l| l.x).collect::<Vec<_>>(), [875, 890]);
        assert_eq!(uncut(vec![l(791, 175)], 791, 966, Cut::None, 3).len(), 1);
    }

    #[test]
    fn too_large_a_window_is_refused_before_ocr() {
        let img = Image { width: 4097, height: 1, pixels: Vec::new() };
        assert_eq!(read_image(&img, &Market::default()).book.unwrap_err(), TOO_LARGE);
    }

    #[derive(serde::Deserialize)]
    struct LabelLevel {
        ratio: String,
        stock: u64,
        #[serde(default)]
        tail: bool,
    }

    #[derive(serde::Deserialize)]
    struct Label {
        want: String,
        have: String,
        available: Vec<LabelLevel>,
        competing: Vec<LabelLevel>,
    }

    #[derive(Default)]
    struct Tally {
        images: usize,
        levels: usize,
        correct: usize,
        wrong: usize,
        /// Levels accepted wrong in a book refused for its names whose pair was misread: nothing
        /// of it was shown as trusted, so these don't fail the measurement.
        wrong_in_refused: usize,
        rejected: usize,
    }

    /// The captures: LAZYTRADER_BOOK_DIR, or the app's own folder.
    fn captures() -> std::path::PathBuf {
        std::env::var_os("LAZYTRADER_BOOK_DIR").map(std::path::PathBuf::from).unwrap_or_else(|| {
            std::path::PathBuf::from(std::env::var("LOCALAPPDATA").expect("LOCALAPPDATA")).join("com.lazytrader2.app").join(FOLDER)
        })
    }

    /// The measurement (docs/lazytrader/flip-scanner-vaihe2-ocr.md, 8): every labelled capture
    /// read again; a value accepted wrong fails it. Run:
    /// `cargo test --manifest-path src-tauri/Cargo.toml book_accuracy -- --ignored --nocapture`
    /// LAZYTRADER_DB: the scanner's database to take names and prices from (e.g. a copy named by
    /// `name_a_database_copy`); else the one beside the captures folder.
    #[test]
    #[ignore]
    fn book_accuracy() {
        let dir = captures();
        let db = std::env::var_os("LAZYTRADER_DB").map(std::path::PathBuf::from).unwrap_or_else(|| dir.parent().unwrap().join("exchange.sqlite"));
        println!("database: {}", db.display());
        let market = Market::load(&db);
        // BOOK_READS="smooth:-1,smooth:0,rows-smooth:0" compares second-pass reads (default: READS).
        let custom: Vec<(Shape, Enlarge, i32)> = std::env::var("BOOK_READS")
            .map(|v| {
                v.split(',')
                    .filter_map(|r| {
                        let (how, delta) = r.split_once(':')?;
                        let (shape, how) = match how.strip_prefix("rows-") {
                            Some(h) => (Shape::Rows, h),
                            None => (Shape::Columns, how),
                        };
                        let how = match how {
                            "pixels" => Enlarge::Pixels,
                            "smooth" => Enlarge::Smooth,
                            "inverted" => Enlarge::SmoothInverted,
                            _ => return None,
                        };
                        Some((shape, how, delta.parse().ok()?))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let reads: &[(Shape, Enlarge, i32)] = if custom.is_empty() { READS } else { &custom };
        println!("second pass: {reads:?}");
        assert!(market.names.len() > 3, "no currency names from {}: run the scanner (Refresh) once", db.display());
        let mut stems: Vec<String> = std::fs::read_dir(&dir)
            .expect("captures folder")
            .flatten()
            .filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".label.json")).map(String::from))
            .collect();
        stems.sort();
        let mut by_height: std::collections::BTreeMap<i32, Tally> = Default::default();
        for stem in &stems {
            let label: Label = serde_json::from_slice(&std::fs::read(dir.join(format!("{stem}.label.json"))).unwrap()).unwrap();
            let image = ocr::load(&std::fs::read(dir.join(format!("{stem}.png"))).unwrap()).unwrap();
            let read = read_image_with(&image, &market, reads);
            // BOOK_DEBUG: pass 1's headings (all its lines with BOOK_FIRST too), the grid, pass 2's
            // lines. BOOK_VERBOSE: the refused levels and why.
            if std::env::var_os("BOOK_DEBUG").is_some() {
                let all_first = std::env::var_os("BOOK_FIRST").is_some();
                for l in read.first.iter().filter(|l| all_first || ["ratio", "stock", "trades"].iter().any(|w| l.text.to_lowercase().contains(w))) {
                    println!("{stem} first: {:?} @{},{} w{} h{}", l.text, l.x, l.y, l.width, l.height);
                }
                if let Ok(a) = book::find_anchors(&read.first) {
                    let g = book::grid(&a);
                    println!(
                        "{stem} grid: pitch {} text {} split {} tops {}/{} starts {}/{}",
                        g.pitch, g.text_height, g.available_stock.x, g.available_ratio.y, g.competing_ratio.y, g.available_start, g.competing_start
                    );
                }
                for l in &read.second {
                    println!("{stem} second: {:?} @{},{} w{}", l.text, l.x, l.y, l.width);
                }
            }
            let tally = by_height.entry(image.height).or_default();
            tally.images += 1;
            let expected = label.available.len() + label.competing.len();
            tally.levels += expected;
            let mut refused_for_name = false;
            let book = match &read.book {
                Err(e) => {
                    println!("{stem}: not read: {e}");
                    tally.rejected += expected;
                    continue;
                }
                // A book refused only for its pair's names (unknown, or not fitting their tier) still
                // has its values compared: value accuracy is measured apart from name accuracy.
                Ok(b) if b.rejected.as_deref().is_some_and(|r| [book::UNKNOWN_NAME, book::TIER_MISMATCH].contains(&r)) => {
                    println!("{stem}: book refused: {} (levels compared anyway)", b.rejected.as_deref().unwrap_or_default());
                    refused_for_name = true;
                    b
                }
                Ok(b) if b.rejected.is_some() => {
                    println!("{stem}: book refused: {}", b.rejected.as_deref().unwrap());
                    tally.rejected += expected;
                    continue;
                }
                Ok(b) => b,
            };
            let pair_right = book.want == label.want && book.have == label.have;
            if !pair_right {
                if refused_for_name {
                    println!(
                        "{stem}: pair misread, refused ({}): {} / {} (label {} / {})",
                        book.rejected.as_deref().unwrap_or_default(),
                        book.want,
                        book.have,
                        label.want,
                        label.have
                    );
                } else {
                    println!("{stem}: WRONG PAIR {} / {} (label {} / {})", book.want, book.have, label.want, label.have);
                    tally.wrong += 1;
                }
            }
            for (side, got, want) in [("available", &book.available, &label.available), ("competing", &book.competing, &label.competing)] {
                // In order: each accepted level must be the next label level or one further down
                // (a level OCR missed between them isn't a wrong value).
                let mut next = 0;
                for l in got {
                    // A book refused for its names refuses every level with that reason: those
                    // are the ones its values would have been accepted for.
                    let refused = l.rejected.as_deref().filter(|r| !(refused_for_name && Some(*r) == book.rejected.as_deref()));
                    if refused.is_some() {
                        tally.rejected += 1;
                        if std::env::var_os("BOOK_VERBOSE").is_some() {
                            println!("{stem} {side}: refused {:?}: {}", l.raw, l.rejected.as_deref().unwrap_or(""));
                        }
                        continue;
                    }
                    let same = |e: &LabelLevel| l.ratio == e.ratio && l.stock == Some(e.stock) && l.tail == e.tail;
                    match (next..want.len()).find(|&j| same(&want[j])) {
                        Some(j) => {
                            tally.correct += 1;
                            next = j + 1;
                        }
                        None => {
                            // A refused book whose pair was read right: its values were read, only the
                            // name list was out of date, so a wrong value there counts.
                            if refused_for_name && !pair_right {
                                println!("{stem} {side}: wrong in a refused book: {} {:?} (raw {:?})", l.ratio, l.stock, l.raw);
                                tally.wrong_in_refused += 1;
                            } else {
                                println!("{stem} {side}: WRONG {} {:?} (raw {:?})", l.ratio, l.stock, l.raw);
                                tally.wrong += 1;
                            }
                        }
                    }
                }
            }
        }
        let mut wrong = 0;
        for (height, t) in &by_height {
            println!(
                "window {height} px: {} captures, {} levels: {} read right ({:.0} %), {} refused, {} wrong in refused books, {} WRONG",
                t.images,
                t.levels,
                t.correct,
                100.0 * t.correct as f64 / t.levels.max(1) as f64,
                t.rejected,
                t.wrong_in_refused,
                t.wrong
            );
            wrong += t.wrong;
        }
        assert!(!stems.is_empty(), "no labelled capture in {}", dir.display());
        assert!(by_height.values().any(|t| t.correct > 0), "nothing read right: the measurement measured nothing");
        assert_eq!(wrong, 0, "values accepted wrong");
    }
}
