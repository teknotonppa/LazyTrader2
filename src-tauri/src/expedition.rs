//! The Atlas' "Uncharted Waters" window, among the lines of a screen read: its island rumours are in a
//! handwritten font that one read often gets wrong, so their part of the same capture is read again at
//! other sizes. What each rumour is worth is the overlay's business (src/item/expedition.ts).

use serde::Serialize;

use crate::ocr::{self, Image, Line, Size};
use crate::tooltip;
use crate::win::Rect;

/// The fixed texts of the window in the game's own words, each with its width and the height it is written at,
/// in a 1440 px high game. English was measured on a capture; the French and Spanish widths come from the
/// game's font. Only the languages Windows reads with the English recognition, the one a screen read uses.
const TEXTS: [&[(&str, f32, f32)]; 3] = [
    &[("Uncharted Waters", 370.0, 29.0), ("Use a Logbook to chart the area", 411.0, 93.0), ("Island Rumours", 224.0, 141.0), ("Consumes:", 163.0, 358.0)],
    &[("Eaux inexplorées", 323.0, 29.0), ("Rumeurs de l'île", 225.0, 141.0), ("Consomme :", 184.0, 358.0)],
    &[("Mares inexplorados", 388.0, 29.0), ("Rumores sobre la isla", 300.0, 141.0), ("Consume:", 145.0, 358.0)],
];

/// From one rumour to the next, in a 1440 px high game; three at most are shown.
const ROW: f32 = 52.0;
const ROWS: usize = 3;

/// The rumours' part of the screen, in the lines' own coordinates.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Place {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    /// The middle of the first rumour, and how far down the next one is.
    first: i32,
    row: i32,
    /// The window's own sides.
    sides: (i32, i32),
}

/// The island rumours of the window, for the overlay.
#[derive(Clone, Debug, Serialize)]
pub struct Rumours {
    /// Each rumour from top to bottom: what each read made of it.
    pub rows: Vec<Vec<String>>,
    /// Left and right of the game's window, in screen pixels.
    pub sides: (i32, i32),
}

fn letters(text: &str) -> Vec<char> {
    text.chars().filter(|c| c.is_alphabetic()).flat_map(char::to_lowercase).collect()
}

/// How many letters to change, add or remove to make one from the other.
fn slips(a: &[char], b: &[char]) -> usize {
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.iter().enumerate() {
        let mut before = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let change = before + usize::from(x != y);
            before = row[j + 1];
            row[j + 1] = change.min(before + 1).min(row[j] + 1);
        }
    }
    row[b.len()]
}

/// Where the rumours are, from two of the window's fixed texts, each at its own place under the other: one of
/// them is often misread. None with fewer: the words alone could be anywhere (the chat…).
fn place(lines: &[Line]) -> Option<Place> {
    let read: Vec<(&Line, Vec<char>)> = lines.iter().map(|l| (l, letters(&l.text))).collect();
    TEXTS.iter().find_map(|texts| {
        let found: Vec<(&Line, f32, f32)> = texts
            .iter()
            .flat_map(|&(text, width, y)| {
                let wanted = letters(text);
                // One letter in four wrong, added or missing: three in "Uncharted Waters".
                read.iter().filter(move |(_, text)| slips(text, &wanted) * 4 <= wanted.len()).map(move |(l, _)| (*l, width, y))
            })
            .collect();
        found.iter().enumerate().find_map(|(i, &(top, top_width, top_y))| {
            found[i + 1..].iter().find_map(|&(under, under_width, under_y)| {
                if under_y <= top_y {
                    return None;
                }
                let scale = (under.y - top.y) as f32 / (under_y - top_y);
                let fits = |l: &Line, width: f32| scale > 0.3 && (l.width as f32 / (width * scale) - 1.0).abs() < 0.3;
                let middle = |l: &Line| l.x as f32 + l.width as f32 / 2.0;
                if !fits(top, top_width) || !fits(under, under_width) || (middle(top) - middle(under)).abs() > 40.0 * scale {
                    return None;
                }
                // The longer text gives the better middle: a stray letter moves it less.
                let middle = middle(if top_width > under_width { top } else { under });
                let window = top.y as f32 - top_y * scale;
                let across = |n: f32| (middle + n * scale) as i32;
                Some(Place {
                    left: across(-210.0),
                    top: (window + 174.0 * scale) as i32,
                    right: across(210.0),
                    bottom: (window + 345.0 * scale) as i32,
                    first: (window + 207.0 * scale) as i32,
                    row: (ROW * scale) as i32,
                    sides: (across(-270.0), across(270.0)),
                })
            })
        })
    })
}

/// The rumours of the window in this image, when it is on it. `lines`: its first read; `origin`: the image's
/// place on screen. The image is the one already captured: the screen isn't looked at again.
pub fn rumours(image: &Image, lines: &[Line], origin: (i32, i32)) -> Option<Rumours> {
    let place = place(lines)?;
    let inside = |l: &&Line| {
        let (x, y) = (l.x + l.width / 2, l.y + l.height / 2);
        x > place.left && x < place.right && y > place.top && y < place.bottom
    };
    let mut reads = vec![lines.iter().filter(inside).cloned().collect::<Vec<_>>()];
    let (left, top) = ((place.left - origin.0).max(0), (place.top - origin.1).max(0));
    let (right, bottom) = ((place.right - origin.0).min(image.width), (place.bottom - origin.1).min(image.height));
    if right > left && bottom > top {
        let part = tooltip::part(image, Rect { left, top, width: right - left, height: bottom - top });
        for size in [Size::Same, Size::Soft, Size::Sharp(3)] {
            reads.extend(ocr::read_at(&part, "en", size, (origin.0 + left, origin.1 + top)));
        }
    }
    Some(Rumours { rows: rows(reads, &place), sides: place.sides })
}

/// The reads, rumour by rumour. A read may cut one in several parts: put together again.
fn rows(reads: Vec<Vec<Line>>, place: &Place) -> Vec<Vec<String>> {
    let mut rows = vec![Vec::new(); ROWS];
    for mut read in reads {
        read.sort_by_key(|l| l.x);
        for (n, row) in rows.iter_mut().enumerate() {
            let middle = place.first + n as i32 * place.row;
            let parts: Vec<&str> = read.iter().filter(|l| (l.y + l.height / 2 - middle).abs() * 2 < place.row).map(|l| l.text.trim()).collect();
            // A stain of the paper isn't a word.
            if letters(&parts.concat()).len() >= 3 {
                row.push(parts.join(" "));
            }
        }
    }
    rows.retain(|row| !row.is_empty());
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, x: i32, y: i32, width: i32, height: i32) -> Line {
        Line { text: text.into(), x, y, width, height }
    }

    /// The texts and places read on a real capture.
    fn window() -> Vec<Line> {
        vec![
            line("UNCHARTED WATERS", 95, 29, 370, 30),
            line("USE A LOGBOOKJO CHART THE AREA", 77, 93, 411, 22),
            line("ISLAND RUMOURS", 169, 141, 224, 28),
            line("A fellow...", 191, 189, 179, 33),
            line("Starc(riwker...", 206, 241, 148, 31),
            line("CONSUMES:", 199, 358, 163, 24),
            line("Vorana's Logbook", 190, 405, 239, 32),
        ]
    }

    #[test]
    fn the_rumours_are_under_both_titles_and_nothing_else_is_taken() {
        let found = place(&window()).unwrap();
        // Three rows of 52 pixels, down to the edge of the paper, and not "Consumes".
        assert!(found.top <= 189 && found.bottom > 335 && found.bottom < 358, "{found:?}");
        assert!(found.left < 75 && found.right > 480);
        assert!(found.sides.0 < 40 && found.sides.1 > 520);
        let blank = Image { width: 540, height: 620, pixels: vec![255; 540 * 620 * 4] };
        let read = rumours(&blank, &window(), (0, 0)).unwrap();
        assert_eq!(read.rows, [["A fellow..."], ["Starc(riwker..."]]);
        let other = vec![line("fellow...", 260, 189, 110, 33), line("A good", 191, 189, 60, 33), line("ii", 80, 300, 10, 10)];
        assert_eq!(rows(vec![window()[3..5].to_vec(), other], &found), [vec!["A fellow...", "A good fellow..."], vec!["Starc(riwker..."]]);
    }

    #[test]
    fn any_two_texts_of_the_window_give_the_same_place() {
        let whole = place(&window()).unwrap();
        let texts = [0, 1, 2, 5];
        for a in texts {
            for b in texts.into_iter().filter(|b| *b > a) {
                let two: Vec<Line> = [a, b].map(|i| window()[i].clone()).into();
                let found = place(&two).unwrap();
                assert!((found.top - whole.top).abs() < 8 && (found.bottom - whole.bottom).abs() < 14 && (found.left - whole.left).abs() < 10, "{a} {b}: {found:?}");
            }
        }
    }

    #[test]
    fn misread_titles_and_the_other_languages_are_known() {
        let with = |title: &str, head: &str| {
            let mut lines = window();
            lines[0].text = title.into();
            lines[2].text = head.into();
            place(&[lines[0].clone(), lines[2].clone()]).is_some()
        };
        assert!(with("UNCHARTED WATERS", "'ISLAND RUMOURS%"));
        assert!(with("UNCHARTEO WATER5", "IQAND RUMOUR"));
        assert!(with("EAUX INEXPLOREES", "RUMEURS DE L'ILE"));
        assert!(!with("EAUX INEXPLOREES", "ISLAND RUMOURS"));
    }

    #[test]
    fn one_title_alone_or_out_of_place_is_another_screen() {
        for alone in window() {
            assert_eq!(place(&[alone]), None);
        }
        let with = |x: i32, y: i32, width: i32| place(&[line("UNCHARTED WATERS", x, y, width, 30), line("ISLAND RUMOURS", 169, 141, 224, 28)]);
        assert!(with(95, 29, 370).is_some());
        // Side by side, too far, under, or in small letters: words of something else.
        assert_eq!([with(900, 141, 370), with(900, 29, 370), with(95, 300, 370), with(95, -400, 370), with(230, 29, 100)], [None; 5]);
        assert_eq!(place(&[line("Uncharted Waters: use a logbook, island rumours", 10, 10, 400, 20)]), None);
        assert_eq!(place(&[]), None);
    }

    /// Saved screenshots, read as the app reads them: `RUMOUR_IMAGES`, a file with one path per line, and
    /// `RUMOUR_OUT`, a JSON file: `cargo test reads_saved_windows -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn reads_saved_windows() {
        let list = std::fs::read_to_string(std::env::var("RUMOUR_IMAGES").expect("RUMOUR_IMAGES")).unwrap();
        let mut all = serde_json::Map::new();
        for path in list.lines().map(str::trim).filter(|p| !p.is_empty()) {
            let Some(image) = std::fs::read(path).ok().and_then(|bytes| ocr::load(&bytes).ok()) else { continue };
            let scale = if image.height <= 1600 { 2 } else { 1 };
            let start = std::time::Instant::now();
            let Ok(lines) = ocr::read_both(&image, "en", scale, (0, 0)) else { continue };
            let first = start.elapsed().as_millis();
            let found = rumours(&image, &lines, (0, 0));
            println!("{path}: {}x{}, {} lines in {first} ms, then {} ms, found: {}", image.width, image.height, lines.len(), start.elapsed().as_millis() - first, found.is_some());
            all.insert(path.into(), serde_json::json!({ "lines": lines, "rumours": found }));
        }
        std::fs::write(std::env::var("RUMOUR_OUT").expect("RUMOUR_OUT"), serde_json::to_string(&all).unwrap()).unwrap();
    }
}
