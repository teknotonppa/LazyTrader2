//! The Well of Souls' options, among the lines of a screen read. The overlay recognises them (it has the modifiers:
//! src/item/well-options.ts) and asks here for their part of the same capture, read again at other sizes. The
//! screen isn't looked at again.

use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::beside;
use crate::ocr::{Image, Line};

/// The overlay asks at once, or never: the capture isn't kept longer.
pub const KEPT_FOR: Duration = Duration::from_secs(3);
struct Kept {
    session: u64,
    image: Image,
    /// The image's place on screen.
    origin: (i32, i32),
}

/// The last screen read's image. In memory only: taken once, forgotten, or replaced by the next read's.
static IMAGE: Mutex<Option<Kept>> = Mutex::new(None);

pub fn keep(session: u64, image: Image, origin: (i32, i32)) {
    *IMAGE.lock().unwrap_or_else(|e| e.into_inner()) = Some(Kept { session, image, origin });
}

pub fn forget(session: u64) {
    IMAGE.lock().unwrap_or_else(|e| e.into_inner()).take_if(|kept| kept.session == session);
}

fn take(session: u64) -> Option<Kept> {
    IMAGE.lock().unwrap_or_else(|e| e.into_inner()).take_if(|kept| kept.session == session)
}

/// The options the overlay recognised, in screen pixels.
#[derive(Clone, Debug, Deserialize)]
pub struct Options {
    /// The sides the window usually has around them.
    left: i32,
    right: i32,
    /// The three are there.
    all: bool,
    /// Their lines as first read.
    texts: Vec<String>,
    /// The first one's top and the last one's bottom, each taken as one line in the middle of its row.
    top: i32,
    bottom: i32,
    /// The usual height of a line.
    height: i32,
    /// From one option to the next.
    row: i32,
    /// How many rows above and under them others may be.
    more: i32,
}

#[derive(Clone, Debug, Serialize)]
pub struct Read {
    /// What each other size made of that part.
    reads: Vec<Vec<Line>>,
    /// That part: left, top, right, bottom, in screen pixels.
    area: [i32; 4],
    /// Where a column can start: past the window's edge.
    side: i32,
}

/// The options of this screen read, read again. An error when its image is gone: nothing is captured for it.
#[tauri::command]
pub async fn well_options(session: u64, options: Options) -> Result<Read, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let kept = take(session).ok_or("no image for this screen read")?;
        read(&kept.image, &options, kept.origin).ok_or_else(|| "not a list of options".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn read(image: &Image, options: &Options, origin: (i32, i32)) -> Option<Read> {
    let (x, y) = origin;
    if options.height <= 0 || options.row <= options.height || !(0..=8).contains(&options.more) {
        return None;
    }
    let beyond = options.more * options.row + options.row / 2;
    let area = (
        (options.left - x).clamp(0, image.width),
        (options.top - y - beyond).clamp(0, image.height),
        (options.right - x).clamp(0, image.width),
        (options.bottom - y + beyond).clamp(0, image.height),
    );
    Some(Read {
        reads: beside::read_again(image, area, origin, |read| options.all && same(&options.texts, read)),
        area: [area.0 + x, area.1 + y, area.2 + x, area.3 + y],
        side: options.right,
    })
}

/// This read has the same lines as the first one, word for word.
fn same(texts: &[String], read: &[Line]) -> bool {
    let plain = |text: &str| text.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect::<String>();
    let read: Vec<String> = read.iter().map(|l| plain(&l.text)).collect();
    !texts.is_empty() && texts.iter().all(|text| read.contains(&plain(text)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Three options as large as in a game `height` px high, their numbers those of a 2160 px one.
    fn options(height: i32) -> Options {
        let at = |n: i32| n * height / 2160;
        Options { left: at(86), right: at(1206), all: true, texts: Vec::new(), top: at(1003), bottom: at(1354), height: at(28), row: at(161), more: 1 }
    }

    #[test]
    fn another_read_is_enough_when_it_says_the_same() {
        let texts = ["57% increased Evasion".to_string(), "+3 to Spirit".into(), "8% increased Armour".into()];
        let read = |all: &[&str]| all.iter().map(|t| Line { text: (*t).into(), x: 0, y: 0, width: 9, height: 9 }).collect::<Vec<_>>();
        assert!(same(&texts, &read(&["57% INCREASED EVASION", "+3 to Spirit", "8% increased Armour", "Confirm"])));
        assert!(!same(&texts, &read(&["57% INCREASED EVASION", "+8 to Spirit", "8% increased Armour"])));
        assert!(!same(&[], &read(&["Confirm"])));
    }

    /// Saved screenshots, their options found by eye: `WELL_IMAGES`, one "path left right top bottom height row" a
    /// line: `cargo test reads_saved_wells -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn reads_saved_wells() {
        for entry in std::fs::read_to_string(std::env::var("WELL_IMAGES").unwrap()).unwrap().lines() {
            let mut parts = entry.split_whitespace();
            let path = parts.next().unwrap();
            let image = crate::ocr::load(&std::fs::read(path).unwrap()).unwrap();
            let n: Vec<i32> = parts.map(|n| n.parse().unwrap()).collect();
            let start = std::time::Instant::now();
            let lines = crate::ocr::read_both(&image, "en", if image.height <= 1600 { 2 } else { 1 }, (0, 0)).unwrap();
            let first = start.elapsed().as_millis();
            let inside = |l: &&Line| l.y > n[2] - n[5] / 2 && l.y < n[3] + n[5] / 2 && l.x > n[0] && l.x < n[1];
            let texts = lines.iter().filter(inside).map(|l| l.text.clone()).collect();
            let options = Options { left: n[0], right: n[1], all: true, texts, top: n[2], bottom: n[3], height: n[4], row: n[5], more: 1 };
            let found = read(&image, &options, (0, 0)).unwrap();
            println!("{path}: first {first} ms, then {} ms, {} reads", start.elapsed().as_millis() - first, found.reads.len());
            for read in std::iter::once(&lines).chain(&found.reads) {
                println!("  {:?}", read.iter().map(|l| (l.text.as_str(), l.x, l.y, l.width, l.height)).collect::<Vec<_>>());
            }
        }
    }

    #[test]
    fn options_that_make_no_sense_are_refused() {
        let blank = Image { width: 64, height: 64, pixels: vec![0; 64 * 64 * 4] };
        for wrong in [Options { height: 0, ..options(1440) }, Options { row: 5, ..options(1440) }, Options { more: 1000, ..options(1440) }] {
            assert!(read(&blank, &wrong, (0, 0)).is_none());
        }
        // Outside the image: nothing to read, no panic.
        assert!(read(&blank, &options(1440), (0, 0)).unwrap().reads.is_empty());
    }

    #[test]
    fn an_image_is_given_once_and_only_for_its_own_read() {
        let blank = || Image { width: 1, height: 1, pixels: vec![0; 4] };
        keep(7, blank(), (0, 0));
        forget(6);
        assert!(take(8).is_none());
        assert!(take(7).is_some());
        assert!(take(7).is_none());
        keep(9, blank(), (0, 0));
        forget(9);
        assert!(take(9).is_none());
    }

    /// GGG's rule, one key press for one action: nothing here may look at the screen again.
    #[test]
    fn the_options_never_capture_the_screen() {
        for code in [include_str!("well.rs"), include_str!("beside.rs")] {
            assert!(!code.split("#[cfg(test)]").next().unwrap().contains("capture("));
        }
    }
}
