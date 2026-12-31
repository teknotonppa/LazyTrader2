//! Reads the game's advanced item tooltip (Alt held) in one screenshot: finds its frame, wherever it
//! is, reads its text with Windows' OCR and its tier column ("T1"…"T13") with the shapes of the
//! game's own digits, which Windows' OCR can't read when they stand alone. Images only: no input, no
//! window, nothing sent. Which modifier each line is, and its colour, is decided in tooltip-marks.ts.
//!
//! Everything below the frame search works at the size of a 1440 px high game window.

use serde::Serialize;

use crate::numbers;
use crate::ocr::{self, Image, Line, Size};
use crate::win::Rect;

/// One entry of the tier column.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Tier {
    /// The middle of its letters.
    pub y: i32,
    /// None: something else than a tier (an implicit's "I", a league's mark, the cursor over it).
    pub tier: Option<u32>,
    /// A league's mark, in red letters ("CoW"), which the game shows instead of the tier.
    pub league: bool,
}

impl Tier {
    /// Beside a modifier: an implicit has neither a tier nor a league's mark.
    fn is_modifier(&self) -> bool {
        self.tier.is_some() || self.league
    }
}

/// A tooltip read, its positions in pixels of a 1440 px high game, from the frame's top left corner.
#[derive(Clone, Debug, Serialize)]
pub struct Tooltip {
    pub width: i32,
    /// How many lines its title has: one for a magic item (the base inside its name), two for a rare one. None: not known.
    pub title_lines: Option<u8>,
    /// The same text read four times, from the one screenshot treated differently: each misses lines now and then.
    /// Then the lines whose number they all lost, if any (numbers.rs).
    pub reads: Vec<Vec<Line>>,
    pub tiers: Vec<Tier>,
    /// What a waystone shows between its title and its modifiers, read the same way, then by the shapes of its digits.
    /// Only when asked: the other items have nothing there to read.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub stats: Vec<Vec<Line>>,
}

/// The tier column's digits, 0 to 9: 8 × 12 grey levels, then the top and bottom from the baseline
/// (negative: above it) and the width, in digit heights. Averages of the game's own text at 1440 px.
pub struct Glyph {
    pub top: f32,
    pub bottom: f32,
    pub width: f32,
    pub grey: [u8; 96],
}
#[rustfmt::skip]
pub const DIGITS: [Glyph; 10] = [
    // 0
    Glyph { top: -1.000, bottom: 0.000, width: 0.667, grey: [
        0, 20, 99, 227, 255, 206, 73, 7, 18, 155, 253, 173, 173, 255, 224, 44, 49, 248, 162, 20, 22, 167, 255, 177,
        177, 253, 100, 0, 0, 103, 255, 255, 255, 194, 41, 0, 0, 45, 198, 255, 255, 194, 41, 0, 0, 2, 155, 255,
        255, 194, 41, 0, 0, 0, 153, 255, 255, 215, 62, 0, 0, 0, 153, 255, 254, 254, 101, 0, 0, 48, 201, 254,
        204, 255, 143, 14, 0, 88, 241, 174, 84, 255, 234, 73, 31, 194, 224, 44, 10, 133, 255, 224, 214, 227, 95, 7,
    ] },
    // 1
    Glyph { top: -1.000, bottom: 0.000, width: 0.467, grey: [
        0, 0, 32, 48, 108, 205, 225, 45, 102, 102, 198, 247, 255, 255, 251, 224, 255, 252, 170, 117, 168, 255, 251, 224,
        51, 50, 23, 5, 109, 255, 251, 224, 0, 0, 0, 0, 109, 255, 251, 224, 0, 0, 0, 0, 109, 255, 251, 224,
        0, 0, 0, 0, 109, 255, 251, 224, 0, 0, 0, 0, 109, 255, 251, 224, 0, 0, 0, 0, 109, 255, 251, 224,
        0, 0, 0, 0, 109, 255, 251, 224, 0, 0, 0, 0, 109, 255, 251, 224, 0, 0, 0, 0, 109, 255, 253, 244,
    ] },
    // 2
    Glyph { top: -1.000, bottom: 0.000, width: 0.667, grey: [
        10, 104, 226, 249, 245, 144, 27, 2, 113, 255, 194, 137, 173, 255, 184, 27, 109, 205, 64, 0, 50, 252, 255, 51,
        9, 34, 8, 0, 45, 238, 255, 51, 0, 0, 0, 0, 46, 239, 244, 47, 0, 0, 0, 0, 82, 255, 162, 20,
        0, 0, 0, 0, 205, 217, 64, 0, 0, 0, 0, 142, 241, 118, 8, 0, 0, 5, 82, 230, 162, 0, 0, 0,
        5, 68, 200, 170, 0, 0, 0, 0, 63, 208, 247, 171, 153, 153, 153, 152, 202, 255, 255, 255, 255, 255, 255, 198,
    ] },
    // 3
    Glyph { top: -1.000, bottom: 0.133, width: 0.667, grey: [
        15, 122, 230, 248, 247, 158, 40, 3, 98, 255, 165, 95, 135, 255, 207, 35, 47, 153, 40, 0, 46, 241, 255, 51,
        0, 0, 0, 0, 50, 253, 200, 33, 0, 0, 2, 18, 207, 198, 53, 3, 0, 0, 23, 142, 246, 232, 133, 18,
        0, 0, 0, 3, 114, 255, 255, 82, 0, 0, 0, 0, 22, 167, 255, 223, 0, 0, 0, 0, 20, 162, 255, 193,
        0, 0, 0, 0, 64, 238, 247, 67, 0, 1, 43, 98, 227, 229, 124, 16, 163, 181, 211, 250, 170, 57, 12, 0,
    ] },
    // 4
    Glyph { top: -1.000, bottom: 0.133, width: 0.800, grey: [
        0, 0, 0, 0, 135, 255, 0, 0, 0, 0, 0, 66, 255, 255, 0, 0, 0, 0, 17, 180, 234, 255, 0, 0,
        0, 0, 128, 194, 152, 255, 0, 0, 0, 9, 232, 90, 152, 255, 0, 0, 0, 157, 172, 2, 152, 255, 0, 0,
        49, 219, 64, 0, 152, 255, 0, 0, 111, 254, 131, 131, 221, 255, 131, 111, 181, 239, 239, 239, 255, 255, 234, 153,
        29, 40, 40, 40, 170, 255, 38, 12, 0, 0, 0, 0, 152, 255, 0, 0, 0, 0, 0, 0, 152, 255, 0, 0,
    ] },
    // 5
    Glyph { top: -1.000, bottom: 0.133, width: 0.533, grey: [
        48, 228, 228, 228, 228, 228, 228, 246, 194, 255, 161, 161, 161, 161, 161, 105, 217, 255, 11, 11, 11, 11, 11, 0,
        235, 255, 27, 0, 0, 0, 0, 0, 240, 240, 199, 193, 195, 168, 15, 0, 0, 0, 61, 140, 198, 255, 255, 94,
        0, 0, 0, 0, 33, 255, 255, 255, 0, 0, 0, 0, 0, 219, 255, 255, 0, 0, 0, 0, 0, 230, 255, 255,
        0, 0, 0, 0, 30, 253, 255, 223, 0, 0, 67, 105, 253, 255, 172, 4, 180, 180, 228, 255, 189, 75, 16, 0,
    ] },
    // 6
    Glyph { top: -1.133, bottom: 0.000, width: 0.667, grey: [
        0, 0, 45, 152, 255, 255, 218, 97, 0, 60, 213, 255, 109, 105, 105, 196, 33, 200, 249, 73, 1, 0, 0, 18,
        73, 255, 167, 22, 0, 0, 0, 0, 185, 255, 111, 15, 85, 74, 32, 3, 255, 255, 218, 171, 179, 243, 255, 123,
        255, 255, 131, 10, 14, 144, 255, 255, 255, 255, 102, 0, 0, 54, 207, 255, 253, 255, 102, 0, 0, 40, 193, 255,
        163, 255, 121, 6, 0, 44, 197, 252, 46, 240, 244, 80, 5, 103, 241, 157, 12, 128, 246, 218, 183, 220, 147, 15,
    ] },
    // 7
    Glyph { top: -1.000, bottom: 0.133, width: 0.733, grey: [
        218, 212, 154, 145, 145, 145, 145, 80, 139, 247, 255, 255, 255, 255, 255, 120, 7, 28, 30, 30, 30, 235, 225, 52,
        0, 0, 0, 0, 50, 239, 141, 1, 0, 0, 0, 2, 151, 231, 71, 0, 0, 0, 0, 56, 218, 186, 0, 0,
        0, 0, 0, 96, 255, 66, 0, 0, 0, 0, 20, 232, 204, 16, 0, 0, 0, 0, 88, 255, 95, 0, 0, 0,
        0, 4, 199, 204, 42, 0, 0, 0, 0, 76, 231, 140, 0, 0, 0, 0, 26, 183, 236, 32, 0, 0, 0, 0,
    ] },
    // 8
    Glyph { top: -1.133, bottom: 0.000, width: 0.733, grey: [
        4, 48, 172, 247, 248, 172, 40, 0, 47, 217, 171, 97, 98, 241, 172, 20, 107, 255, 55, 0, 0, 169, 224, 51,
        105, 255, 136, 0, 0, 194, 169, 18, 57, 234, 249, 143, 111, 199, 35, 0, 0, 88, 238, 255, 255, 87, 0, 0,
        0, 90, 231, 202, 255, 237, 90, 0, 87, 236, 54, 10, 130, 250, 248, 74, 204, 183, 22, 0, 0, 136, 255, 136,
        249, 173, 19, 0, 0, 58, 255, 133, 161, 241, 105, 0, 42, 183, 224, 51, 32, 190, 239, 180, 210, 226, 73, 7,
    ] },
    // 9
    Glyph { top: -1.000, bottom: 0.133, width: 0.667, grey: [
        0, 30, 147, 242, 254, 183, 57, 8, 30, 192, 186, 110, 134, 253, 226, 41, 144, 253, 104, 1, 6, 120, 255, 198,
        255, 243, 90, 0, 0, 96, 249, 255, 255, 244, 91, 0, 0, 90, 243, 255, 255, 255, 115, 4, 0, 90, 243, 255,
        128, 255, 214, 154, 149, 195, 251, 255, 12, 112, 195, 194, 181, 174, 247, 255, 0, 0, 0, 0, 0, 102, 255, 218,
        6, 0, 0, 0, 25, 178, 253, 74, 133, 80, 41, 53, 135, 255, 182, 27, 116, 237, 210, 218, 254, 181, 30, 0,
    ] },
];

type Corner = (i32, i32, i32, i32);

fn rgb(image: &Image, x: i32, y: i32) -> (i32, i32, i32) {
    let i = ((y * image.width + x) * 4) as usize;
    let p = &image.pixels[i..i + 3];
    (p[2] as i32, p[1] as i32, p[0] as i32)
}

/// The dull gold of the tooltip's thin frame.
fn is_frame((r, g, b): (i32, i32, i32)) -> bool {
    (40..=175).contains(&r) && r >= g && g >= b && (14..=80).contains(&(r - b)) && (r - g) * 3 <= r
}

/// Black, however bright the game is set.
fn is_black((r, g, b): (i32, i32, i32), beside: i32) -> bool {
    r.max(g).max(b) <= (beside / 4).clamp(14, 32)
}

/// Upright lines of the frame: gold, with black right beside it on the `side` of the text.
fn frame_sides(image: &Image, side: i32, s: f32) -> Vec<(i32, i32, i32)> {
    let (gap, least) = ((70.0 * s) as i32, (180.0 * s) as i32);
    let mut found = Vec::new();
    // Per column: top, last row and rows seen of the run going on.
    let mut runs = vec![(-1i32, 0i32, 0i32); image.width as usize];
    let mut close = |x: usize, (top, last, seen): (i32, i32, i32)| {
        if top >= 0 && last - top >= least && seen * 4 >= (last - top) * 3 {
            found.push((x as i32, top, last));
        }
    };
    for y in 0..image.height {
        let row = &image.pixels[(y * image.width * 4) as usize..((y + 1) * image.width * 4) as usize];
        for x in 3..(image.width - 3) as usize {
            // The red level alone rules most pixels out.
            if !(40..=175).contains(&row[x * 4 + 2]) {
                continue;
            }
            let here = rgb(image, x as i32, y);
            let black = |n: i32| is_black(rgb(image, x as i32 + side * n, y), here.0);
            if !is_frame(here) || !(black(2) || black(3)) {
                continue;
            }
            let run = &mut runs[x];
            // A few specks above the frame aren't its top.
            let speck = run.0 >= 0 && run.2 < gap / 2 && (y - run.1) * 4 > gap;
            if run.0 >= 0 && (speck || y - run.1 > gap) {
                close(x, *run);
                *run = (-1, 0, 0);
            }
            if run.0 < 0 {
                *run = (y, y, 0);
            }
            run.1 = y;
            run.2 += 1;
        }
    }
    for (x, run) in runs.into_iter().enumerate() {
        close(x, run);
    }
    found
}

/// The frames of the image that could be a tooltip's (left, top, right, bottom).
fn frames(image: &Image, s: f32) -> Vec<Corner> {
    let (left, right) = (frame_sides(image, 1, s), frame_sides(image, -1, s));
    let near = (4.0 * s) as i32 + 2;
    let mut out: Vec<Corner> = Vec::new();
    for l in &left {
        for r in &right {
            let width = (r.0 - l.0) as f32;
            if !(300.0 * s..=1300.0 * s).contains(&width) || (l.2 - r.2).abs() > near || (l.1 - r.1).abs() > (120.0 * s) as i32 {
                continue;
            }
            let bottom = l.2.max(r.2);
            let (mut on, mut all) = (0, 0);
            for x in (l.0 + 4..r.0 - 4).step_by(3) {
                all += 1;
                if ((bottom - 3).max(0)..=(bottom + 3).min(image.height - 1)).any(|y| is_frame(rgb(image, x, y))) {
                    on += 1;
                }
            }
            if on * 100 < all * 92 {
                continue;
            }
            let new = (l.0, l.1.min(r.1), r.0, bottom);
            match out.iter_mut().find(|o| (o.0 - new.0).abs() <= near && (o.2 - new.2).abs() <= near && (o.3 - new.3).abs() <= near) {
                Some(o) => *o = (o.0.min(new.0), o.1.min(new.1), o.2.max(new.2), o.3.max(new.3)),
                None => out.push(new),
            }
        }
    }
    out
}

/// The longest tooltip.
const LONGEST: f32 = 1100.0;

/// The tooltips found by their title band. The game draws the thin frame of `frames` only once the mouse
/// is on the tooltip: with the mouse on the item, there is only the band and a see-through black panel
/// under it, whose end can't be seen over a dark game. Their corners are where that frame would be, which may be a little outside of the image.
/// With how many lines the title has.
fn banded(image: &Image, s: f32) -> Vec<(Corner, u8)> {
    let px = |v: f32| (v * s).round() as i32;
    let level = |x: i32, y: i32| {
        let i = ((y * image.width + x) * 4) as usize;
        image.pixels[i].max(image.pixels[i + 1]).max(image.pixels[i + 2])
    };
    let line = |x: i32, y: i32, under: i32| {
        let here = level(x, y);
        here >= 30 && level(x, y + under) <= here / 2
    };
    let (under, gap, near) = (px(2.0).max(2), px(8.0), px(8.0) + 2);
    // The bands: left, top, right, last line, pixels seen.
    let mut bands: Vec<(i32, i32, i32, i32, i32)> = Vec::new();
    for y in px(38.0)..image.height - px(80.0) {
        // The band's last lines: brighter than the black right under them, from one side to the other.
        // (A magic item's: a bright one between the round corners, then a dim one over the whole
        // width.) A few pixels rule most rows out.
        if ((0..image.width).step_by(11).filter(|&x| line(x, y, under)).count() as f32) < 300.0 * s * 0.8 / 11.0 {
            continue;
        }
        let (mut from, mut last, mut seen) = (-1, 0, 0);
        for x in 0..=image.width {
            if x < image.width && line(x, y, under) {
                if from < 0 {
                    (from, seen) = (x, 0);
                }
                (last, seen) = (x, seen + 1);
            } else if from >= 0 && (x == image.width || x - last > gap) {
                let (l, r) = (from, last + 1);
                from = -1;
                if ((r - l) as f32) < 300.0 * s || seen * 100 < (r - l) * 92 {
                    continue;
                }
                let fits = |(l, r): (i32, i32)| (r - l) as f32 <= 1300.0 * s;
                let whole = if fits((l, r)) { band_top(&level, (l, r), y, s).map(|top| (top, (l, r))) } else { None };
                let Some((top, (l, r))) = whole.or_else(|| band_within(&level, (l, r), y, s)).filter(|&(_, sides)| fits(sides)) else { continue };
                let (l, r) = if one_line(y - top, s) { band_sides(image, (l, r), top, s) } else { (l, r) };
                // Several lines of the same band: the fullest.
                match bands.iter_mut().find(|b| (b.1 - top).abs() <= near && b.0 < r && b.2 > l) {
                    Some(b) if b.4 >= seen => {}
                    Some(b) => *b = (l, top, r, y, seen),
                    None => bands.push((l, top, r, y, seen)),
                }
            }
        }
    }
    // As far down as a tooltip goes: where it ends is known once its tiers are read.
    bands
        .iter()
        .map(|&(l, top, r, y, _)| ((l - px(5.0), top - px(3.0), r + px(5.0), (top + px(LONGEST)).min(image.height)), if one_line(y - top, s) { 1 } else { 2 }))
        .collect()
}

/// A band this high holds one line: a magic item's name.
fn one_line(high: i32, s: f32) -> bool {
    (high as f32) < 60.0 * s
}

/// The sides of a magic item's band. The line found at its end may stop at the round corners: its
/// first line goes on to the left side, never darker, up to a dark edge. The right side is as far from
/// its corner, under the cross that closes the tooltip, which hides the line there.
fn band_sides(image: &Image, (l, r): (i32, i32), top: i32, s: f32) -> (i32, i32) {
    let line = rgb(image, (l + (60.0 * s) as i32).min(image.width - 1), top);
    let mut left = l;
    for x in ((l - (45.0 * s) as i32).max(0)..l).rev() {
        let here = rgb(image, x, top);
        if [(here.0, line.0), (here.1, line.1), (here.2, line.2)].iter().all(|(a, b)| a * 10 >= b * 7) {
            left = x;
        } else if left - x > 1 {
            break;
        }
    }
    let corner = l - left;
    if (corner as f32) < 10.0 * s { (l, r) } else { (left, r + corner + (5.0 * s) as i32) }
}

/// The first line of the title band whose last one is at `y`: one or two names high.
fn band_top(level: &impl Fn(i32, i32) -> u8, (l, r): (i32, i32), y: i32, s: f32) -> Option<i32> {
    // Its ends are ornaments.
    let end = (40.0 * s) as i32;
    ((y - (95.0 * s) as i32).max(0)..y - (36.0 * s) as i32).find(|&row| {
        let middle = (l + end..r - end).step_by(3);
        let all = middle.len();
        middle.filter(|&x| level(x, row) >= 90).count() * 100 >= all * 92
    })
}

/// The same, when a line of the game behind goes on from the band's last one, far past its side (the edge of
/// an inventory's cell, for one): the band is no wider than its first line. With its sides.
fn band_within(level: &impl Fn(i32, i32) -> u8, (l, r): (i32, i32), y: i32, s: f32) -> Option<(i32, (i32, i32))> {
    let (end, gap, least) = ((40.0 * s) as i32, (8.0 * s) as i32, (300.0 * s) as i32);
    ((y - (95.0 * s) as i32).max(0)..y - (36.0 * s) as i32).find_map(|row| {
        let (mut from, mut last) = (-1, 0);
        for x in l..=r {
            if x < r && level(x, row) >= 90 {
                if from < 0 {
                    from = x;
                }
                last = x;
            } else if from >= 0 && (x == r || x - last > gap) {
                let sides = (if from - l > end { from } else { l }, if r - last > end { last + 1 } else { r });
                if last - from >= least && sides != (l, r) && band_top(level, sides, y, s) == Some(row) {
                    // A rare item's is too dark to be seen here over its corners, 37 px wide.
                    let corner = if one_line(y - row, s) { 0 } else { (37.0 * s) as i32 };
                    return Some((row, (if sides.0 > l { (from - corner).max(l) } else { l }, if sides.1 < r { (last + 1 + corner).min(r) } else { r })));
                }
                from = -1;
            }
        }
        None
    })
}

/// The same band with its right side as far from the middle of its title as its left one: the game centres the
/// title, whereas what is seen of that side also depends on the game behind. None: no title, or already there.
fn centred(image: &Image, (l, t, r, b): Corner, title_lines: u8, s: f32) -> Option<Corner> {
    let px = |v: f32| (v * s).round() as i32;
    let rows = (t + px(12.0)).max(0)..(t + px(if title_lines == 1 { 44.0 } else { 74.0 })).min(image.height);
    // The widest group of columns with its colour: the ornaments at both ends are apart from the letters.
    let (mut widest, mut from, mut last) = ((0, 0), -1, 0);
    let to = r.min(image.width);
    for x in l.max(0)..=to {
        let ink = x < to && rows.clone().any(|y| title_ink(rgb(image, x, y)) == Some(title_lines));
        if ink {
            if from < 0 {
                from = x;
            }
            last = x;
        } else if from >= 0 && (x == to || x - last > px(28.0)) {
            if last - from > widest.1 - widest.0 {
                widest = (from, last);
            }
            from = -1;
        }
    }
    let right = widest.0 + widest.1 + 1 - l;
    (widest.1 > 0 && (300.0 * s..=1320.0 * s).contains(&((right - l) as f32)) && (right - r).abs() > px(4.0)).then_some((l, t, right, b))
}

/// The colour of a title's letters: 2 for a rare item's, in two lines, 1 for a magic one's, in one.
fn title_ink((red, green, blue): (i32, i32, i32)) -> Option<u8> {
    if red.max(green).max(blue) < 170 {
        None
    } else if red - green < 45 && green >= 160 && red - blue >= 70 {
        Some(2)
    } else {
        // Paler, nearly white, while the game highlights the tooltip.
        (blue - red >= 48).then_some(1)
    }
}

/// This part of the image as it is.
pub fn part(image: &Image, area: Rect) -> Image {
    crop(image, (area.left, area.top, area.left + area.width, area.top + area.height), 1.0)
}

/// This part of the image, at the size it has in a 1440 px high game.
pub fn crop(image: &Image, (l, t, r, b): Corner, s: f32) -> Image {
    let (w, h) = (((r - l) as f32 / s).round() as i32, ((b - t) as f32 / s).round() as i32);
    if (s - 1.0).abs() < 0.005 {
        return copy(image, (l, t, r, b));
    }
    let mut pixels = vec![255u8; (w * h * 4) as usize];
    // Black outside of the image.
    let source = |x: i32, y: i32, c: usize| {
        let (x, y) = (x.clamp(l, r - 1), y.clamp(t, b - 1));
        if x < 0 || y < 0 || x >= image.width || y >= image.height {
            return 0.0;
        }
        image.pixels[((y * image.width + x) * 4) as usize + c] as f32
    };
    // Each pixel is the average of what it covers, or a blend of its neighbours when enlarged.
    let reach = |n: i32, from: i32| {
        let middle = (n as f32 + 0.5) * s - 0.5 + from as f32;
        let half = s.max(1.0);
        let mut parts = Vec::with_capacity(4);
        let mut total = 0.0;
        for k in (middle - half).floor() as i32..=(middle + half).ceil() as i32 {
            let weight = (1.0 - (k as f32 - middle).abs() / half).max(0.0);
            if weight > 0.0 {
                parts.push((k, weight));
                total += weight;
            }
        }
        parts.iter_mut().for_each(|p| p.1 /= total);
        parts
    };
    let columns: Vec<_> = (0..w).map(|x| reach(x, l)).collect();
    for y in 0..h {
        let rows = reach(y, t);
        for x in 0..w {
            for c in 0..3 {
                let mut v = 0.0;
                for &(sy, wy) in &rows {
                    for &(sx, wx) in &columns[x as usize] {
                        v += source(sx, sy, c) * wx * wy;
                    }
                }
                pixels[((y * w + x) * 4) as usize + c] = v.round() as u8;
            }
        }
    }
    Image { width: w, height: h, pixels }
}

/// This part of the image, pixel for pixel; black outside of it.
fn copy(image: &Image, (l, t, r, b): Corner) -> Image {
    let (width, height) = (r - l, b - t);
    let mut pixels = [0, 0, 0, 255].repeat((width * height).max(0) as usize);
    let (from, to) = (l.max(0), r.min(image.width));
    for y in t.max(0)..b.min(image.height) {
        if from < to {
            let (source, target) = (((y * image.width + from) * 4) as usize, (((y - t) * width + from - l) * 4) as usize);
            let bytes = ((to - from) * 4) as usize;
            pixels[target..target + bytes].copy_from_slice(&image.pixels[source..source + bytes]);
        }
    }
    Image { width, height, pixels }
}

/// Grey levels, everything as dark as the game seen through the tooltip being black.
struct Grey {
    width: i32,
    height: i32,
    levels: Vec<u8>,
}

impl Grey {
    fn of(image: &Image, (l, t, r, b): Corner, black: i32, white: i32) -> Grey {
        let (width, height) = (r - l, b - t);
        let mut levels = Vec::with_capacity((width * height).max(0) as usize);
        for y in t..b {
            for x in l..r {
                let (red, green, blue) = rgb(image, x, y);
                let v = red.max(green).max(blue);
                levels.push(((v - black) * 255 / (white - black)).clamp(0, 255) as u8);
            }
        }
        Grey { width, height, levels }
    }
    fn at(&self, x: i32, y: i32) -> u8 {
        if x < 0 || y < 0 || x >= self.width || y >= self.height { 0 } else { self.levels[(y * self.width + x) as usize] }
    }
    fn erase(&mut self, x: i32, y: i32) {
        if x >= 0 && y >= 0 && x < self.width && y < self.height {
            self.levels[(y * self.width + x) as usize] = 0;
        }
    }
    /// The lines under the game's keywords, longer than any stroke of a letter.
    fn without_underlines(mut self) -> Grey {
        for y in 0..self.height {
            let mut from = -1;
            for x in 0..=self.width {
                let on = x < self.width && self.at(x, y) > 90;
                if on && from < 0 {
                    from = x;
                } else if !on && from >= 0 {
                    if x - from >= 17 {
                        (from..x).for_each(|k| self.erase(k, y));
                    }
                    from = -1;
                }
            }
        }
        self
    }
    fn image(&self) -> Image {
        let pixels = self.levels.iter().flat_map(|&v| [v, v, v, 255]).collect();
        Image { width: self.width, height: self.height, pixels }
    }
    /// The box of what is drawn in this part.
    fn ink(&self, (l, t, r, b): Corner, level: u8) -> Option<Corner> {
        let mut found: Option<Corner> = None;
        for y in t..b {
            for x in l..r {
                if self.at(x, y) > level {
                    let f = found.get_or_insert((x, y, x + 1, y + 1));
                    *f = (f.0.min(x), f.1, f.2.max(x + 1), y + 1);
                }
            }
        }
        found
    }
}

const INK: u8 = 110;

/// The tier column, looked at for a normal, a darker and a brighter game: the fullest answer, with the tiers only the others have.
fn read_tiers(tooltip: &Image) -> Vec<Tier> {
    let known = |tiers: &[Tier]| tiers.iter().filter(|t| t.tier.is_some()).count();
    let mut reads = [(95, 170), (80, 145), (70, 120), (115, 195)].map(|(black, white)| tier_column(tooltip, black, white));
    // The first of the fullest ones.
    reads.sort_by_key(|read| std::cmp::Reverse(known(read)));
    let [mut best, others @ ..] = reads;
    if known(&best) == 0 {
        best.clear();
    }
    for t in others.into_iter().flatten().filter(|t| t.tier.is_some()) {
        if best.iter().all(|b| b.tier.is_none() || (b.y - t.y).abs() > 15) {
            best.retain(|b| (b.y - t.y).abs() > 15);
            best.push(t);
        }
    }
    for y in league_marks(tooltip) {
        // It may have been seen with the red behind it, a little off, or not at all.
        best.retain(|t| t.tier.is_some() || (t.y - y).abs() > 15);
        if best.iter().all(|t| (t.y - y).abs() > 15) {
            best.push(Tier { y, tier: None, league: true });
        }
    }
    best.sort_by_key(|t| t.y);
    best
}

/// The marks in red letters of the column ("CoW"), by the middle of their letters. The game puts a darker red behind them.
fn league_marks(tooltip: &Image) -> Vec<i32> {
    let (w, h) = (tooltip.width, tooltip.height);
    let mut found: Vec<i32> = Vec::new();
    if w < SIDE {
        return found;
    }
    // For a normal, a darker and a brighter game.
    for level in [150, 120, 185] {
        let (mut from, mut left, mut right) = (-1, w, 0);
        for y in 84..=h {
            let mut on = false;
            for x in w - SIDE..w - 5 {
                if y < h {
                    let (r, g, b) = rgb(tooltip, x, y);
                    if r >= level && g * 2 < r && b * 2 < r + 20 {
                        (on, left, right) = (true, left.min(x), right.max(x));
                    }
                }
            }
            if on && from < 0 {
                from = y;
            } else if !on && from >= 0 {
                // As high and as wide as its three letters, at their place.
                let word = (9..=15).contains(&(y - from)) && (9..=20).contains(&(left - w + SIDE)) && (44..=54).contains(&(right - w + SIDE));
                if word && found.iter().all(|f| (f - from - 6).abs() > 15) {
                    found.push(from + 6);
                }
                from = -1;
            }
            if !on {
                (left, right) = (w, 0);
            }
        }
    }
    found
}

/// The width of the tier column.
const SIDE: i32 = 62;

/// One entry per group of rows with something bright.
fn tier_column(tooltip: &Image, black: i32, white: i32) -> Vec<Tier> {
    let (w, h) = (tooltip.width, tooltip.height);
    let top = 84;
    if w < SIDE || h < top + 30 {
        return Vec::new();
    }
    let column = Grey::of(tooltip, (w - SIDE, top, w - 5, h - 6), black, white);
    let mut tiers = Vec::new();
    let mut from = -1;
    for y in 0..=column.height {
        let on = y < column.height && (0..column.width).any(|x| column.at(x, y) > INK);
        if on && from < 0 {
            from = y;
        } else if !on && from >= 0 {
            // Too small for a letter: noise. Too tall: the cursor.
            if (7..=22).contains(&(y - from))
                && let Some(ink) = column.ink((0, from, column.width, y), INK)
            {
                tiers.push(Tier { y: top + from + 6, tier: read_tier(&column, ink), league: false });
            }
            from = -1;
        }
    }
    tiers
}

/// "T" and one or two digits, or None.
fn read_tier(column: &Grey, (l, t, r, b): Corner) -> Option<u32> {
    let tall = b - t;
    // The T's stem: the longest upright stroke of its first part.
    let stem = |x: i32| {
        let (mut run, mut best, mut end) = (0, 0, t);
        for y in t..b {
            if column.at(x, y) > INK {
                run += 1;
                if run > best {
                    (best, end) = (run, y + 1);
                }
            } else {
                run = 0;
            }
        }
        (best, end)
    };
    let (mut at, mut longest, mut baseline) = (-1, 0, 0);
    for x in l + 1..l + tall * 6 / 10 {
        let (length, end) = stem(x);
        if length > longest {
            (at, longest, baseline) = (x, length, end);
        }
    }
    let cap = (baseline - t) as f32;
    // The T's bar reaches left of its stem (an implicit's "I" has none).
    if at < 0 || longest * 10 < tall * 7 || !(9.0..=15.0).contains(&cap) || ((at - l) as f32) < cap * 0.12 {
        return None;
    }
    // The T goes away: its bar up to its right end, and its stem.
    let mut digits = Grey { width: column.width, height: column.height, levels: column.levels.clone() };
    let mut bar = at;
    while bar < r && ((bar - at) as f32) < cap * 0.45 && (0..2).any(|n| column.at(bar + 1, t + n) > 60) {
        bar += 1;
    }
    for x in l - 1..=bar {
        (t - 1..t + ((cap * 0.17).round() as i32).max(2)).for_each(|y| digits.erase(x, y));
    }
    for x in l - 1..=at + ((cap * 0.1).round() as i32).max(1) {
        (t..b).for_each(|y| digits.erase(x, y));
    }
    let mut number = String::new();
    let mut from = -1;
    for x in at + 1..=r + 3 {
        let on = x < r + 3 && (t..b + 2).any(|y| digits.at(x, y) > 70);
        if on && from < 0 {
            from = x;
        } else if !on && from >= 0 {
            let ink = digits.ink((from, t, x, b + 2), 70)?;
            if (ink.3 - ink.1) as f32 > cap * 0.5 {
                number.push(read_digit(&digits, ink, baseline, cap * 10.0 / 12.0)?);
            }
            from = -1;
        }
    }
    if number.len() > 2 || number.starts_with('0') {
        return None;
    }
    number.parse().ok()
}

/// What is drawn in this box, as the shapes are kept: 8 × 12 grey levels.
pub fn drawn(at: impl Fn(i32, i32) -> u8, (l, t, r, b): Corner) -> [f32; 96] {
    let (cols, rows) = (8, 12);
    let mut drawn = [0f32; 96];
    let (step_x, step_y) = ((r - l) as f32 / cols as f32, (b - t) as f32 / rows as f32);
    for j in 0..rows {
        for i in 0..cols {
            let (x0, x1) = (l as f32 + i as f32 * step_x, l as f32 + (i + 1) as f32 * step_x);
            let (y0, y1) = (t as f32 + j as f32 * step_y, t as f32 + (j + 1) as f32 * step_y);
            let mut sum = 0.0;
            for y in y0.floor() as i32..y1.ceil() as i32 {
                for x in x0.floor() as i32..x1.ceil() as i32 {
                    let covered = (x1.min(x as f32 + 1.0) - x0.max(x as f32)).max(0.0) * (y1.min(y as f32 + 1.0) - y0.max(y as f32)).max(0.0);
                    sum += at(x, y) as f32 * covered;
                }
            }
            drawn[j * cols + i] = sum / (step_x * step_y);
        }
    }
    drawn
}

/// The digit drawn in this box, when one is clearly the closest.
fn read_digit(grey: &Grey, ink: Corner, baseline: i32, unit: f32) -> Option<char> {
    let drawn = drawn(|x, y| grey.at(x, y), ink);
    let (l, t, r, b) = ink;
    let (top, bottom, width) = ((t - baseline) as f32 / unit, (b - baseline) as f32 / unit, (r - l) as f32 / unit);
    let mut scores: Vec<(f32, usize)> = DIGITS
        .iter()
        .enumerate()
        .map(|(digit, g)| {
            let place = 0.5 * (top - g.top).abs() + 0.5 * (bottom - g.bottom).abs() + 0.3 * (width - g.width).abs();
            (alike(&drawn, &g.grey) - place, digit)
        })
        .collect();
    scores.sort_by(|a, b| b.0.total_cmp(&a.0));
    let (best, second) = (scores[0], scores[1]);
    (best.0 >= 0.45 && best.0 - second.0 >= 0.12).then(|| (b'0' + best.1 as u8) as char)
}

/// How alike two pictures are, whatever their brightness: 1 for the same one.
pub fn alike(a: &[f32; 96], b: &[u8; 96]) -> f32 {
    let (mean_a, mean_b) = (a.iter().sum::<f32>() / 96.0, b.iter().map(|&v| v as f32).sum::<f32>() / 96.0);
    let (mut both, mut only_a, mut only_b) = (0.0, 0.0, 0.0);
    for (x, y) in a.iter().zip(b) {
        let (x, y) = (x - mean_a, *y as f32 - mean_b);
        both += x * y;
        only_a += x * x;
        only_b += y * y;
    }
    both / (only_a * only_b).sqrt().max(1.0)
}

/// How far the cursor may be from the tooltip of the item it is on (the largest items are 2 × 4 cells).
const REACH: f32 = 320.0;

/// The advanced tooltip in the screenshot.
pub struct Found {
    /// In the image's pixels; its sides may be a little outside of it.
    pub place: Rect,
    /// At the size it has in a 1440 px high game.
    pub image: Image,
    pub tiers: Vec<Tier>,
    pub title_lines: Option<u8>,
    /// What was seen, for the log: numbers only.
    pub seen: String,
}

/// Why there is no advanced tooltip to read.
#[derive(Debug)]
pub struct Missing {
    pub why: String,
    /// The title of a rare or magic item near the mouse, without any tier: maybe the game hadn't shown them yet.
    pub without_tiers: Option<Rect>,
}
impl From<String> for Missing {
    fn from(why: String) -> Missing {
        Missing { why, without_tiers: None }
    }
}

/// The band holds a rare item's name, or a magic one's, by the colour of its letters: the only items with tiers.
/// (An unidentified one has none either: it can't be told apart here.)
fn may_have_tiers(image: &Image, (l, t, r, _): Corner, title_lines: u8, s: f32) -> bool {
    let px = |v: f32| (v * s).round() as i32;
    let bottom = t + px(if title_lines == 1 { 44.0 } else { 74.0 });
    let (mut rare, mut magic, mut bright, mut all) = (0, 0, 0, 0);
    for y in (t + px(12.0)).max(0)..bottom.min(image.height) {
        // Without the ornaments at both ends.
        for x in (l + px(100.0)).max(0)..(r - px(100.0)).min(image.width) {
            let here = rgb(image, x, y);
            all += 1;
            bright += i32::from(here.0.max(here.1).max(here.2) >= 170);
            match title_ink(here) {
                Some(2) => rare += 1,
                Some(_) => magic += 1,
                None => {}
            }
        }
    }
    // A few letters on a dark band: the gold plate of a panel's title ("Inventory") is bright all over.
    bright as f32 >= 150.0 * s * s && bright * 100 <= all * 30 && rare.max(magic) * 2 >= bright
}

/// The advanced tooltip near the cursor. Without one, or with two (an equipped item to compare with:
/// which one is the hovered item's isn't known), says why.
pub fn find(image: &Image, cursor: (i32, i32), s: f32) -> Result<Found, Missing> {
    let away = |(l, t, r, b): Corner| (l - cursor.0).max(cursor.0 - r).max(0).max((t - cursor.1).max(cursor.1 - b));
    let mut bands = banded(image, s);
    let all = bands.len();
    // An item's tooltip is beside it: the others aren't looked at.
    bands.retain(|&(band, _)| away(band) as f32 <= REACH * s);
    let mut seen = format!("{all} title band(s), {} near the mouse", bands.len());
    let mut found = with_tiers(image, bands.iter().map(|b| b.0).collect(), s);
    if found.is_empty() {
        // The tier column is looked for from the right side: a line of the game behind may have moved it.
        for (band, lines) in &mut bands {
            if may_have_tiers(image, *band, *lines, s)
                && let Some(place) = centred(image, *band, *lines, s)
            {
                *band = place;
            }
        }
        found = with_tiers(image, bands.iter().map(|b| b.0).collect(), s);
    }
    for ((_, top, _, bottom), tiers) in &mut found {
        let end = end_of_tiers(tiers);
        tiers.retain(|t| t.y <= end);
        *bottom = (*bottom).min(*top + ((end + BELOW) as f32 * s) as i32);
    }
    if found.is_empty() {
        let frames = frames(image, s);
        seen = format!("{seen}, {} frame(s)", frames.len());
        found = with_tiers(image, frames, s);
    }
    // Lines of the stash can pass for the side of a frame, and a bright place above a tooltip for its title: of two
    // that overlap, the fullest, then the one with a rare or magic item's name, then the largest.
    let named = |frame: &Corner| bands.iter().any(|&(band, lines)| (band.0, band.1, band.2) == (frame.0, frame.1, frame.2) && may_have_tiers(image, band, lines, s));
    let known = |tiers: &[Tier]| tiers.iter().filter(|t| t.tier.is_some()).count();
    let size = |(l, t, r, b): Corner| (r - l) * (b - t);
    found.sort_by_key(|(frame, tiers)| std::cmp::Reverse((known(tiers), named(frame), size(*frame))));
    if found.is_empty() {
        let title = bands.iter().max_by_key(|((l, _, r, _), _)| r - l).filter(|&&(band, lines)| may_have_tiers(image, band, lines, s));
        let without_tiers = title.map(|&((l, t, r, _), lines)| Rect { left: l, top: t, width: r - l, height: ((if lines == 1 { 52.0 } else { 82.0 }) * s) as i32 });
        return Err(Missing { why: format!("no tooltip with tiers ({seen})"), without_tiers });
    }
    let (frame, tiers) = found.swap_remove(0);
    let (l, t, r, b) = frame;
    if found.iter().any(|((l2, t2, r2, b2), ..)| *l2 >= r || *r2 <= l || *t2 >= b || *b2 <= t) {
        return Err(format!("several tooltips with tiers ({seen})").into());
    }
    let away = away(frame);
    if away as f32 > REACH * s {
        return Err(format!("a tooltip too far from the mouse: {away} px ({seen})").into());
    }
    seen = format!("{seen}, {} tier(s)", known(&tiers));
    let title_lines = bands.iter().find(|(band, _)| (band.0, band.1, band.2) == (l, t, r)).map(|b| b.1);
    Ok(Found { place: Rect { left: l, top: t, width: r - l, height: b - t }, image: crop(image, frame, s), tiers, title_lines, seen })
}

/// Under the middle of the last tier: half of a modifier of three lines.
const BELOW: i32 = 45;

/// The last tier of the column, from the first one down: further than a modifier of four lines and an
/// entry without a tier from the one before, it is something of the game under the tooltip.
fn end_of_tiers(tiers: &[Tier]) -> i32 {
    let mut known = tiers.iter().filter(|t| t.is_modifier()).map(|t| t.y);
    let first = known.next().unwrap_or(0);
    known.fold(first, |end, y| if y - end <= 190 { y } else { end })
}

/// Those with at least one tier in their right column.
fn with_tiers(image: &Image, corners: Vec<Corner>, s: f32) -> Vec<(Corner, Vec<Tier>)> {
    // Frames that share a right side share their tier column.
    let mut columns: Vec<(Corner, Vec<Tier>)> = Vec::new();
    let mut found = Vec::new();
    for frame in corners {
        let side = (frame.2 - (SIDE as f32 * s).round() as i32, frame.1, frame.2, frame.3);
        let tiers = match columns.iter().find(|(c, _)| *c == side) {
            Some((_, tiers)) => tiers.clone(),
            None => {
                let tiers = read_tiers(&crop(image, side, s));
                columns.push((side, tiers.clone()));
                tiers
            }
        };
        if tiers.iter().any(|t| t.tier.is_some()) {
            found.push((frame, tiers));
        }
    }
    found
}

/// What is read of the tooltip: its title and its modifiers beside the tiers, one under the other,
/// without the item's own numbers in between nor the side columns.
struct Zones {
    image: Image,
    left: i32,
    /// The first row of the modifiers, in the tooltip and here.
    mods: (i32, i32),
}

impl Zones {
    fn of(tooltip: &Image, tiers: &[Tier], title_lines: Option<u8>) -> Zones {
        let sides = (84.min(tooltip.width / 4), (tooltip.width - 58).max(tooltip.width / 2));
        // A magic item's name can fill its band, as far as the ornaments at both ends.
        let (left, right) = if title_lines == Some(1) { (sides.0.min(44), sides.1.max(tooltip.width - 44)) } else { sides };
        let title = match title_lines {
            Some(1) => 52,
            Some(_) => 82,
            None => 92,
        }
        .min(tooltip.height);
        // A modifier of four lines has two of them above and under its tier.
        const HALF: i32 = 64;
        const TWO_LINES: i32 = 34;
        let known = || tiers.iter().filter(|t| t.is_modifier()).map(|t| t.y);
        let first = known().min().unwrap_or(0);
        // An implicit above them, when it is further than one line from a modifier of one line: one of the two
        // has more (a tablet's implicit has two).
        let implicit = tiers.iter().filter(|t| !t.is_modifier()).map(|t| t.y).filter(|y| (50..=90).contains(&(first - y))).max();
        let top = implicit.map_or(first - HALF, |y| (first - HALF).min(y - TWO_LINES)).clamp(title, tooltip.height);
        let bottom = (known().max().unwrap_or(0) + HALF).clamp(top, tooltip.height);
        let gap = 12;
        let width = right - left;
        let mut image = crop(tooltip, (left, 0, right, title), 1.0);
        image.pixels.extend([0, 0, 0, 255].repeat((width * gap) as usize));
        let mut mods = crop(tooltip, (left, top, right, bottom), 1.0);
        // Still without the columns beside them.
        for row in mods.pixels.chunks_exact_mut((width * 4) as usize) {
            for (_, p) in (left..).zip(row.chunks_exact_mut(4)).filter(|(x, _)| !(sides.0..sides.1).contains(x)) {
                p.copy_from_slice(&[0, 0, 0, 255]);
            }
        }
        image.pixels.extend(mods.pixels);
        image.height = title + gap + bottom - top;
        Zones { image, left, mods: (top, title + gap) }
    }
    /// The letters alone, without the game behind them.
    fn letters(&self) -> Image {
        Grey::of(&self.image, (0, 0, self.image.width, self.image.height), 100, 200).without_underlines().image()
    }
    /// A line read here, at its place in the tooltip.
    fn back(&self, mut line: Line) -> Line {
        line.x += self.left;
        if line.y + line.height / 2 >= self.mods.1 {
            line.y += self.mods.0 - self.mods.1;
        }
        line
    }
}

/// A waystone's top: as it is, its letters alone, and where it is in the tooltip.
struct Top {
    image: Image,
    letters: Image,
    left: i32,
    top: i32,
}

impl Top {
    /// From the title down to the first modifier, its lines being in the middle.
    fn of(tooltip: &Image, tiers: &[Tier], title_lines: Option<u8>) -> Option<Top> {
        const HALF: i32 = 320;
        let top = if title_lines == Some(1) { 52 } else { 82 };
        let bottom = tiers.iter().filter(|t| t.is_modifier()).map(|t| t.y).min()?.min(tooltip.height);
        let middle = tooltip.width / 2;
        let (left, right) = ((middle - HALF).max(84), (middle + HALF).min(tooltip.width - 58));
        if bottom - top < 20 || right - left < 100 {
            return None;
        }
        let image = crop(tooltip, (left, top, right, bottom), 1.0);
        let letters = Grey::of(&image, (0, 0, image.width, image.height), 100, 200).without_underlines().image();
        Some(Top { image, letters, left, top })
    }
    fn read(&self, reader: &str) -> Vec<Vec<Line>> {
        let mut reads: Vec<Vec<Line>> = several(&self.image, &self.letters, reader).into_iter().map(Result::unwrap_or_default).collect();
        reads.push(numbers::drawn_ones(&self.letters, &reads));
        for line in reads.iter_mut().flatten() {
            line.x += self.left;
            line.y += self.top;
        }
        reads
    }
}

/// Whether a title has a number: only a waystone's has one, its tier, in every language of the game.
fn is_waystone(tooltip: &Tooltip) -> bool {
    let end = if tooltip.title_lines == Some(1) { 52 } else { 82 };
    tooltip.reads.iter().flatten().any(|l| l.y + l.height / 2 < end && l.text.bytes().any(|b| b.is_ascii_digit()))
}

/// A tooltip read lately: its letters, exactly, and what was read.
struct Known {
    /// The text recognition it was read with.
    reader: &'static str,
    letters: Image,
    /// Those of a waystone's top, when it was read.
    top: Option<Vec<u8>>,
    tooltip: Tooltip,
}
static KNOWN: std::sync::Mutex<Vec<Known>> = std::sync::Mutex::new(Vec::new());
const KNOWN_MOST: usize = 6;

impl Known {
    fn is(&self, reader: &str, letters: &Image, width: i32, tiers: &[Tier], title_lines: Option<u8>) -> bool {
        let t = &self.tooltip;
        self.reader == reader && (t.width, t.title_lines, t.tiers.as_slice()) == (width, title_lines, tiers) && self.letters.width == letters.width && self.letters.pixels == letters.pixels
    }
}

/// The tooltip's text, with this text recognition (`ocr::reader`). Read again only when a letter differs from the last ones read; true: it wasn't.
/// `stats`: a waystone's top too, once its title says it is one, so that the other items take no longer.
pub fn read(tooltip: &Image, tiers: Vec<Tier>, title_lines: Option<u8>, stats: bool, reader: &'static str) -> Result<(Tooltip, bool), String> {
    let zones = Zones::of(tooltip, &tiers, title_lines);
    let letters = zones.letters();
    let known = || KNOWN.lock().unwrap_or_else(|e| e.into_inner());
    let top = std::cell::OnceCell::new();
    let top = || top.get_or_init(|| Top::of(tooltip, &tiers, title_lines)).as_ref();
    // Two waystones can have the same name and modifiers, and not the same top.
    let same_top = |k: &Known| !stats || !is_waystone(&k.tooltip) || k.top.as_ref() == top().map(|t| &t.letters.pixels);
    if let Some(same) = known().iter().find(|k| k.is(reader, &letters, tooltip.width, &tiers, title_lines) && same_top(k)) {
        return Ok((same.tooltip.clone(), true));
    }
    let mut read = read_zones(&zones, &letters, tooltip.width, tiers.clone(), title_lines, reader)?;
    let top = if stats && is_waystone(&read) { top() } else { None };
    if let Some(top) = top {
        read.stats = top.read(reader);
    }
    // Kept only when nothing failed.
    if read.reads.iter().all(|lines| !lines.is_empty()) {
        let mut known = known();
        if known.len() >= KNOWN_MOST {
            known.remove(0);
        }
        known.push(Known { reader, letters, top: top.map(|t| t.letters.pixels.clone()), tooltip: read.clone() });
    }
    Ok((read, false))
}

/// Loads what the first read would wait for, with a made-up picture: rows of digits.
pub fn get_ready() {
    ocr::keep_loaded();
    let (width, height, big) = (700, 300, 2);
    let mut image = Image { width, height, pixels: [0, 0, 0, 255].repeat((width * height) as usize) };
    for y in 0..height {
        for x in 0..width {
            let (digit, i, row) = ((x / (10 * big)) as usize % 10, x / big % 10, y % 60 / big);
            if i < 8 && row < 12 {
                let to = ((y * width + x) * 4) as usize;
                image.pixels[to..to + 3].fill(DIGITS[digit].grey[(row * 8 + i) as usize]);
            }
        }
    }
    let tiers = vec![Tier { y: 180, tier: Some(1), league: false }];
    let zones = Zones::of(&image, &tiers, Some(2));
    let _ = read_zones(&zones, &zones.letters(), width, tiers, Some(2), "en");
}

/// Read from the image as it is, and with the game behind it taken away: as is, and enlarged with sharp pixels, then with soft
/// ones. Each loses numbers the others keep ("73(71-80)%" was read with soft pixels only).
fn read_zones(zones: &Zones, clean: &Image, width: i32, tiers: Vec<Tier>, title_lines: Option<u8>, reader: &str) -> Result<Tooltip, String> {
    let [first, others @ ..] = several(&zones.image, clean, reader);
    let mut reads = vec![first?];
    reads.extend(others.into_iter().map(Result::unwrap_or_default));
    let lost = numbers::lost(clean, &reads, zones.mods.1);
    if !lost.is_empty() {
        reads.push(lost);
    }
    let reads = reads.into_iter().map(|lines| lines.into_iter().map(|l| zones.back(l)).collect()).collect();
    Ok(Tooltip { width, title_lines, reads, tiers, stats: Vec::new() })
}

fn several(plain: &Image, clean: &Image, reader: &str) -> [Result<Vec<Line>, String>; 4] {
    std::thread::scope(|scope| {
        let others = [(plain, Size::Same), (clean, Size::Sharp(2)), (clean, Size::Soft)].map(|(image, size)| scope.spawn(move || ocr::read_at(image, reader, size, (0, 0))));
        let first = ocr::read(clean, reader, 1, (0, 0));
        let [a, b, c] = others.map(|o| o.join().unwrap_or_else(|_| Err("a read failed".into())));
        [first, a, b, c]
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A tooltip as it is with the mouse on the item: a title band, black under it, and no frame around.
    fn with_band(left: i32, top: i32, width: i32, magic: bool) -> Image {
        let (w, h) = (1400, 700);
        let mut image = Image { width: w, height: h, pixels: vec![255; (w * h * 4) as usize] };
        for y in 0..h {
            for x in 0..w {
                let inside = x >= left && x < left + width && y >= top;
                let round = x < left + 26 || x >= left + width - 26;
                let v = match y - top {
                    // A magic item's band: one name, its last bright line between the round corners only.
                    0 | 3..=5 if inside && magic => 140,
                    42..=44 if inside && magic => if round { 8 } else { 74 },
                    47 if inside && magic => 40,
                    _ if inside && magic && y < top + 330 => 3,
                    0 | 3..=6 if inside => 180,
                    69..=72 if inside => 100,
                    75 | 76 if inside => 70,
                    _ if inside && y < top + 390 => 3,
                    // The game around: neither flat nor regular.
                    _ => 40 + ((x * 7 + y * 13) % 60) as u8,
                };
                let i = ((y * w + x) * 4) as usize;
                image.pixels[i..i + 3].fill(v);
            }
        }
        image
    }

    #[test]
    fn a_tooltip_without_a_frame_is_found_by_its_title_band() {
        for (left, top, magic) in [(200, 0, false), (330, 150, false), (330, 150, true)] {
            let image = with_band(left, top, 835, magic);
            assert!(frames(&image, 1.0).is_empty());
            let found = banded(&image, 1.0);
            assert_eq!(found.len(), 1, "{found:?}");
            let ((l, t, r, _), lines) = found[0];
            assert_eq!(lines, if magic { 1 } else { 2 });
            assert!((l - (left - 5)).abs() <= 3 && (t - (top - 3)).abs() <= 1 && (r - (left + 835 + 5)).abs() <= 3, "{found:?}");
            // No tier in it: not an advanced tooltip.
            assert!(find(&image, (left - 60, top + 200), 1.0).is_err());
        }
    }

    /// The edge of an inventory's cell at the height of the band's last line goes on from it, for a cell or a whole panel:
    /// the tier column was looked for out there, and nothing was coloured ("no tier seen").
    #[test]
    fn a_line_of_the_game_beside_the_band_does_not_move_the_tier_column() {
        let (left, top, right) = (330, 150, 1165);
        for (from, to) in [(left, right + 45), (left, 1400), (0, right), (0, 1400)] {
            let mut image = with_band(left, top, right - left, false);
            let mut paint = |(l, t, r, b): Corner, step: usize, (red, green, blue): (u8, u8, u8)| {
                for y in t..b {
                    for x in (l..r).step_by(step) {
                        let i = ((y * image.width + x) * 4) as usize;
                        image.pixels[i..i + 3].copy_from_slice(&[blue, green, red]);
                    }
                }
            };
            // The first line is dark over the round corners.
            paint((left, top, left + 37, top + 1), 1, (60, 50, 30));
            paint((right - 37, top, right, top + 1), 1, (60, 50, 30));
            for (l, r) in [(from, left), (right, to)] {
                paint((l, top + 74, r, top + 77), 1, (45, 40, 31));
                paint((l, top + 77, r, top + 82), 1, (9, 9, 9));
            }
            // A title in its middle, and "T1" in the column.
            let middle = (left + right) / 2;
            paint((middle - 100, top + 20, middle + 101, top + 40), 5, (255, 255, 119));
            let (side, foot) = (right + 5 - 14, 310);
            for (n, v) in DIGITS[1].grey.iter().enumerate() {
                let (x, y) = (side - 8 + n as i32 % 8, foot - 12 + n as i32 / 8);
                paint((x, y, x + 1, y + 1), 1, (*v, *v, *v));
            }
            paint((side - 20, foot - 12, side - 10, foot - 10), 1, (230, 230, 230));
            paint((side - 16, foot - 12, side - 14, foot), 1, (230, 230, 230));
            let found = find(&image, (300, 400), 1.0).unwrap_or_else(|m| panic!("{from}..{to}: {}", m.why));
            assert_eq!(found.tiers.iter().filter_map(|t| t.tier).collect::<Vec<_>>(), [1], "{from}..{to}");
            assert!((found.place.left + found.place.width - right - 5).abs() <= 4, "{from}..{to}: {:?}", (found.place.left, found.place.width));
        }
    }

    /// Only a rare or a magic item can be told "read too early": the others never have tiers.
    #[test]
    fn a_title_without_tiers_is_told_apart_by_its_colour() {
        // Letters of this colour in the title, as many as a short name has.
        let named = |magic: bool, (r, g, b): (u8, u8, u8)| {
            let mut image = with_band(330, 150, 835, magic);
            for y in 165..185 {
                for x in (600..900).step_by(5) {
                    let i = ((y * image.width + x) * 4) as usize;
                    image.pixels[i..i + 3].copy_from_slice(&[b, g, r]);
                }
            }
            find(&image, (300, 400), 1.0).err().unwrap().without_tiers
        };
        let title = named(false, (255, 255, 119)).unwrap();
        assert!((title.left - 325).abs() <= 3 && (title.top - 147).abs() <= 1 && title.height == 82);
        assert_eq!(named(true, (136, 136, 255)).unwrap().height, 52);
        assert_eq!(named(true, (190, 235, 255)).unwrap().height, 52);
        // A unique, a currency, a normal item, a gem.
        for other in [(175, 96, 37), (170, 158, 130), (200, 200, 200), (27, 162, 155)] {
            assert!(named(false, other).is_none() && named(true, other).is_none(), "{other:?}");
        }
        // A panel's title ("Inventory"): the same colours, on a gold plate.
        let mut panel = with_band(330, 150, 835, true);
        for y in 160..195 {
            for x in 440..1050 {
                let i = ((y * panel.width + x) * 4) as usize;
                panel.pixels[i..i + 3].copy_from_slice(&[120, 210, 240]);
            }
        }
        assert!(find(&panel, (300, 400), 1.0).err().unwrap().without_tiers.is_none());
        // Too far from the mouse: another item's.
        assert!(find(&with_band(330, 150, 835, false), (300, 400), 1.0).err().unwrap().without_tiers.is_none());
    }

    #[test]
    fn only_the_title_and_the_modifiers_are_read_each_at_its_place() {
        let image = Image { width: 800, height: 600, pixels: vec![0; 800 * 600 * 4] };
        let zones = Zones::of(&image, &[Tier { y: 300, tier: None, league: false }, Tier { y: 400, tier: Some(2), league: false }, Tier { y: 430, tier: Some(1), league: false }], Some(1));
        assert_eq!((zones.image.width, zones.image.height), (800 - 44 - 44, 52 + 12 + 158));
        assert_eq!(zones.image.pixels.len(), (zones.image.width * zones.image.height * 4) as usize);
        let line = |y: i32| Line { text: String::new(), x: 10, y, width: 50, height: 18 };
        let place = |y: i32| { let l = zones.back(line(y)); (l.x, l.y) };
        assert_eq!(place(20), (54, 20));
        assert_eq!(place(64), (54, 336));
        // An implicit of one line is close to the first modifier, one of two lines (a tablet's) further: read whole.
        let from = |implicit: i32| Zones::of(&image, &[Tier { y: implicit, tier: None, league: false }, Tier { y: 400, tier: Some(1), league: false }], Some(1)).mods.0;
        assert_eq!((from(358), from(343)), (336, 309));
    }

    /// "Ranger's Engraved Bracers of the Polar Bear" fills its band: without its first letters, its base isn't known.
    #[test]
    fn a_long_magic_name_is_read_whole_without_the_columns_beside_the_modifiers() {
        let image = Image { width: 729, height: 260, pixels: vec![255; 729 * 260 * 4] };
        let tiers = [Tier { y: 189, tier: Some(2), league: false }, Tier { y: 219, tier: Some(3), league: false }];
        let zones = Zones::of(&image, &tiers, Some(1));
        let lit = |x: i32, y: i32| rgb(&zones.image, x - zones.left, y).0 == 255;
        // Its letters go from 49 to 683.
        assert!(lit(48, 30) && lit(684, 30));
        assert!(!lit(83, zones.mods.1 + 5) && lit(84, zones.mods.1 + 5) && lit(670, zones.mods.1 + 5) && !lit(671, zones.mods.1 + 5));
        assert_eq!(zones.image.width, 729 - 44 - 44);
        // A rare item's name, in two lines: as before.
        assert_eq!(Zones::of(&image, &tiers, Some(2)).left, 84);
    }

    /// The bright game above a magic item's tooltip, down to its first line, passes for a title of two lines.
    #[test]
    fn a_bright_place_above_a_magic_title_is_not_the_title() {
        let mut image = with_band(330, 300, 835, true);
        let mut paint = |(l, t, r, b): Corner, step: usize, (red, green, blue): (u8, u8, u8)| {
            for y in t..b {
                for x in (l..r).step_by(step) {
                    let i = ((y * image.width + x) * 4) as usize;
                    image.pixels[i..i + 3].copy_from_slice(&[blue, green, red]);
                }
            }
        };
        // A bright row of the game, then the line over the title and the dark under it.
        paint((330, 215, 1165, 216), 1, (250, 225, 195));
        paint((330, 301, 1165, 304), 1, (8, 8, 8));
        paint((600, 315, 900, 335), 5, (190, 235, 255));
        // A tier's label: "T1", by the game's own shape of the digit.
        let one = &DIGITS[1];
        let (right, foot) = (1165 + 5 - 14, 460);
        for y in 0..12 {
            for x in 0..8 {
                let v = one.grey[(y * 8 + x) as usize];
                paint((right - 8 + x, foot - 12 + y, right - 7 + x, foot - 11 + y), 1, (v, v, v));
            }
        }
        paint((right - 20, foot - 12, right - 10, foot - 10), 1, (230, 230, 230));
        paint((right - 16, foot - 12, right - 14, foot), 1, (230, 230, 230));
        let bands = banded(&image, 1.0);
        assert_eq!(bands.iter().map(|b| b.1).collect::<Vec<_>>(), [2, 1], "{bands:?}");
        let found = find(&image, (300, 500), 1.0).unwrap();
        assert_eq!((found.title_lines, found.tiers.len()), (Some(1), 1));
    }

    #[test]
    fn a_tooltip_is_known_again_only_when_every_letter_is_the_same() {
        let letters = |v: u8| Image { width: 4, height: 1, pixels: vec![0, 0, 0, 255, v, v, v, 255, 0, 0, 0, 255, 9, 9, 9, 255] };
        let tiers = vec![Tier { y: 300, tier: Some(2), league: false }];
        let known = Known { reader: "en", letters: letters(80), top: None, tooltip: Tooltip { width: 800, title_lines: Some(1), reads: vec![], tiers: tiers.clone(), stats: vec![] } };
        assert!(known.is("en", &letters(80), 800, &tiers, Some(1)));
        assert!(!known.is("ru", &letters(80), 800, &tiers, Some(1)));
        assert!(!known.is("en", &letters(81), 800, &tiers, Some(1)));
        assert!(!known.is("en", &letters(80), 801, &tiers, Some(1)));
        assert!(!known.is("en", &letters(80), 800, &tiers, Some(2)));
        assert!(!known.is("en", &letters(80), 800, &[Tier { y: 300, tier: Some(1), league: false }], Some(1)));
        assert!(!known.is("en", &letters(80), 800, &[Tier { y: 330, tier: Some(2), league: false }], Some(1)));
    }

    /// A waystone's top is read at its place; no other title has a number.
    #[test]
    fn a_waystones_top_is_between_its_title_and_its_modifiers() {
        let image = Image { width: 1060, height: 480, pixels: vec![0; 1060 * 480 * 4] };
        let tiers = [Tier { y: 296, tier: Some(1), league: false }, Tier { y: 325, tier: Some(1), league: false }];
        let top = Top::of(&image, &tiers, Some(2)).unwrap();
        assert_eq!((top.left, top.top, top.image.width, top.image.height), (210, 82, 640, 214));
        assert!(Top::of(&image, &[], Some(2)).is_none());
        let titled = |text: &str, y: i32| Tooltip { width: 1060, title_lines: Some(2), reads: vec![vec![Line { text: text.into(), x: 399, y, width: 260, height: 29 }]], tiers: vec![], stats: vec![] };
        assert!(is_waystone(&titled("WAYSTONE (TIER 15)", 46)) && is_waystone(&titled("換界石（階級 15）", 46)));
        assert!(!is_waystone(&titled("CINCHED BOOTS", 46)) && !is_waystone(&titled("+41(41-45)% TO FIRE RESISTANCE", 280)));
    }

    #[test]
    fn a_part_outside_of_the_image_is_black() {
        let image = Image { width: 2, height: 2, pixels: (1..=16).collect() };
        let part = copy(&image, (-1, 1, 2, 3));
        assert_eq!((part.width, part.height), (3, 2));
        assert_eq!(part.pixels, [0, 0, 0, 255, 9, 10, 11, 12, 13, 14, 15, 16, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
    }

    /// "CoW", in red on a darker red: a mark at the middle of its letters, neither for the red behind it alone nor for grey letters.
    #[test]
    fn a_league_mark_is_known_by_its_red_letters() {
        let column = |letters: [u8; 3], behind: [u8; 3]| {
            let (w, h) = (300, 400);
            let mut image = Image { width: w, height: h, pixels: [0, 0, 0, 255].repeat((w * h) as usize) };
            for y in 285..315 {
                for x in w - SIDE..w {
                    // Three letters, 13 to 50 px from the column's side.
                    let ink = (294..306).contains(&y) && [13..22, 25..33, 36..51].iter().any(|r| r.contains(&(x - w + SIDE)));
                    let [r, g, b] = if ink { letters } else { behind };
                    image.pixels[((y * w + x) * 4) as usize..][..3].copy_from_slice(&[b, g, r]);
                }
            }
            league_marks(&image)
        };
        assert_eq!(column([184, 45, 55], [115, 37, 45]), [300]);
        assert_eq!(column([135, 33, 40], [80, 26, 32]), [300]); // a darker game
        assert!(column([115, 37, 45], [115, 37, 45]).is_empty());
        assert!(column([170, 170, 170], [115, 37, 45]).is_empty());
        assert!(column([190, 45, 55], [190, 45, 55]).is_empty()); // something red, higher than letters
    }

    #[test]
    fn the_tiers_end_where_the_tooltip_does() {
        let at = |y: i32, tier: Option<u32>| Tier { y, tier, league: false };
        // An implicit, a league's mark between two tiers, then something of the game far below.
        let tiers = [at(245, None), at(286, Some(2)), at(316, None), at(400, Some(3)), at(450, None), at(700, Some(1))];
        assert_eq!(end_of_tiers(&tiers), 400);
        assert_eq!(end_of_tiers(&[]), 0);
    }

    /// Reads saved screenshots (private, never in the repository): `TOOLTIP_IMAGES=folder TOOLTIP_OUT=file.json
    /// cargo test tooltip -- --ignored --nocapture`, with a waystone's top unless `NO_STATS` is set. A name ending in "@1080" is a 1080 px high game's.
    #[test]
    #[ignore]
    fn reads_saved_tooltips() {
        let folder = std::env::var("TOOLTIP_IMAGES").expect("TOOLTIP_IMAGES");
        let mut out = serde_json::Map::new();
        let mut files: Vec<_> = std::fs::read_dir(folder).unwrap().map(|f| f.unwrap().path()).filter(|p| p.extension().is_some_and(|e| e == "png")).collect();
        files.sort();
        for path in files {
            let name = path.file_stem().unwrap().to_string_lossy().to_string();
            let height: f32 = name.rsplit_once('@').and_then(|(_, h)| h.parse().ok()).unwrap_or(1440.0);
            let image = ocr::load(&std::fs::read(&path).unwrap()).unwrap();
            let banded = banded(&image, height / 1440.0);
            // Where the cursor was, from a name ending in "+660x480". Not known otherwise: anywhere near.
            let cursor = name.split_once('+').and_then(|(_, at)| at.split_once('x')).and_then(|(x, y)| Some((x.parse().ok()?, y.split('@').next()?.parse().ok()?)));
            let start = std::time::Instant::now();
            let s = height / 1440.0;
            let read = find(&image, cursor.unwrap_or((image.width / 2, image.height / 2)), s).map(|Found { place, image, tiers, title_lines, seen }| {
                let search = start.elapsed().as_millis();
                let (read, _) = read(&image, tiers, title_lines, std::env::var("NO_STATS").is_err(), "en").unwrap();
                serde_json::json!({ "x": place.left, "y": place.top, "width": place.width, "height": place.height, "scale": s, "search": search as u64, "ms": start.elapsed().as_millis() as u64, "seen": seen, "tooltip": read })
            });
            println!("{name}: {banded:?} {}", read.as_ref().map_or_else(|m| format!("{} (without tiers: {:?})", m.why, m.without_tiers.map(|r| (r.left, r.top, r.width, r.height))), |r| format!("{} {} ms, search {}", r["seen"], r["ms"], r["search"])));
            out.insert(name, read.unwrap_or_default());
        }
        if let Ok(file) = std::env::var("TOOLTIP_OUT") {
            std::fs::write(file, serde_json::to_string(&out).unwrap()).unwrap();
        }
    }

    /// How long each step takes on saved screenshots (see `reads_saved_tooltips`), the first one of all apart:
    /// `TOOLTIP_IMAGES=folder;folder cargo test --release times_saved -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn times_saved_tooltips() {
        let folders = std::env::var("TOOLTIP_IMAGES").expect("TOOLTIP_IMAGES");
        let mut files: Vec<_> = folders.split(';').flat_map(|f| std::fs::read_dir(f).unwrap()).map(|f| f.unwrap().path()).filter(|p| p.extension().is_some_and(|e| e == "png")).collect();
        files.sort();
        let mut all: [Vec<f32>; 2] = Default::default();
        for path in files {
            let name = path.file_stem().unwrap().to_string_lossy().to_string();
            let image = ocr::load(&std::fs::read(&path).unwrap()).unwrap();
            let cursor = name.split_once('+').and_then(|(_, at)| at.split_once('x')).and_then(|(x, y)| Some((x.parse().ok()?, y.parse().ok()?)));
            let cursor = cursor.unwrap_or((image.width / 2, image.height / 2));
            let mut took: [Vec<f32>; 2] = Default::default();
            for _ in 0..9 {
                let start = std::time::Instant::now();
                let found = find(&image, cursor, 1.0);
                took[0].push(start.elapsed().as_secs_f32() * 1000.0);
                let Ok(found) = found else { continue };
                let start = std::time::Instant::now();
                KNOWN.lock().unwrap().clear();
                read(&found.image, found.tiers, found.title_lines, std::env::var("NO_STATS").is_err(), "en").unwrap();
                took[1].push(start.elapsed().as_secs_f32() * 1000.0);
            }
            let first: Vec<_> = took.iter().map(|t| t.first().copied().unwrap_or_default().round()).collect();
            let sums = [0, 1].map(|k| median_worst(&mut took[k].clone()));
            println!("{name}: first {first:?}, search {:?}, text {:?}", sums[0], sums[1]);
            if !took[1].is_empty() {
                [0, 1].into_iter().for_each(|k| all[k].extend(&took[k]));
            }
        }
        println!("ALL (median, worst): search {:?}, text {:?}", median_worst(&mut all[0]), median_worst(&mut all[1]));
    }

    fn median_worst(times: &mut [f32]) -> (f32, f32) {
        times.sort_by(f32::total_cmp);
        (times.get(times.len() / 2).copied().unwrap_or_default().round(), times.last().copied().unwrap_or_default().round())
    }
}
