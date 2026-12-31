//! The game's "Runeshape Combinations" window, among the lines of a screen read: its rewards are written in
//! small letters and all end at the same place on the right. That part of the same capture is read again at
//! other sizes, until two reads agree, for the rewards the first read missed. The prices go past the window's
//! right edge, never over the window. Every distance comes from the rows themselves, so a game 1080, 1440 or
//! 2160 px high is the same to it. What each reward is worth is the overlay's business (src/item/rune-prices.ts).

use serde::Serialize;

use crate::beside::on_screen;
use crate::ocr::{self, Image, Line, Size};
use crate::tooltip;

/// Rewards further apart than this many rows aren't of the same list.
const APART: f32 = 3.5;
/// The space from one reward to the next, as a part of the game's height: with its runes beside it, and with
/// its runes above it. Measured on six captures of games 870 to 2160 px high.
const ROWS: [f32; 2] = [0.0438, 0.075];
/// Rows further apart than this many heights of their letters have their runes above them.
const TALL: f32 = 3.4;
/// From the end of the rewards to where the prices can start, past the scroll bar and the frame, as a part of
/// the game's height: the frame ends at 0.0525 in the same captures. Its torn pages have no straight line to
/// look for, and the scroll bar has one.
const FRAME: f32 = 0.058;
/// The size of a game window whose text Windows reads well as it is; larger ones are brought to it.
const USUAL: f32 = 1440.0;

/// The rewards on screen, in screen pixels.
#[derive(Clone, Debug, Serialize)]
pub struct Table {
    /// What each read made of the rewards, one line for each. The same reward has the same `y` in every read.
    pub reads: Vec<Vec<Line>>,
    /// From one reward to the next, when its runes are beside it: the size of the prices.
    pub row: i32,
    /// Where the prices can start: past the window's edge.
    pub side: i32,
    /// Where the rewards' texts start.
    pub left: i32,
}

/// The rewards' lines and the space from one to the next.
#[derive(Clone, Debug, PartialEq)]
struct Place {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    /// The usual height of a line.
    height: i32,
    row: i32,
}

/// As the game's windows are written: the names of the loot on the ground are all in capitals.
fn small_letters(text: &str) -> bool {
    let count = |of: fn(char) -> bool| text.chars().filter(|&c| of(c)).count();
    let small = count(char::is_lowercase);
    small > 0 && small >= count(char::is_uppercase)
}

/// "3x Exalted Orb", its number often misread, or a gem: "Skill: Repulsion", "Support Level 20: …".
fn starts_as_reward(text: &str) -> bool {
    let text = text.trim().to_lowercase();
    let (first, rest) = text.split_once(' ').unwrap_or((&text, ""));
    let number = first.strip_suffix(['x', '×']).is_some_and(|n| n.chars().count() <= 3 && n.chars().all(|c| c.is_ascii_digit() || "ilo|'".contains(c)));
    let stack = number && rest.starts_with(char::is_alphabetic);
    let gem = (first.starts_with("ski") || first.starts_with("support")) && text.contains([':', ';']);
    stack || gem
}

fn right(line: &Line) -> i32 {
    line.x + line.width
}

/// A stain of the page read as a sign after the reward: "3x Exalted Orb •". Its line ends further right.
fn stain_after(text: &str) -> bool {
    text.trim().rsplit_once(' ').is_some_and(|(_, last)| !last.contains(char::is_alphanumeric))
}

fn past(line: &Line, end: i32, height: i32) -> bool {
    (0..=2 * height).contains(&(right(line) - end))
}

fn median(mut numbers: Vec<i32>) -> Option<i32> {
    numbers.sort_unstable();
    numbers.get(numbers.len() / 2).copied()
}

/// The biggest group of lines that end at the same place, one under the other. None when too few of them start
/// as a reward does: another list. The window's title, when it was read, is enough with one.
fn place(lines: &[Line]) -> Option<Place> {
    let small: Vec<&Line> = lines.iter().filter(|l| small_letters(&l.text)).collect();
    let titled = lines.iter().any(|l| l.text.to_lowercase().contains("uneshape"));
    let rewards = |list: &[&Line]| {
        let count = list.iter().filter(|l| starts_as_reward(&l.text)).count();
        count * 2 >= list.len() || (titled && count > 0)
    };
    let mut best: Vec<&Line> = Vec::new();
    for line in &small {
        // Something of the ground read as a word is seldom as high as the rewards.
        let ends_there = |l: &Line| (right(l) - right(line)).abs() * 2 <= line.height || (stain_after(&l.text) && past(l, right(line), line.height));
        let alike = |l: &&Line| ends_there(l) && l.height < 2 * line.height && line.height < 2 * l.height;
        let mut column: Vec<&Line> = small.iter().copied().filter(alike).collect();
        column.sort_by_key(|l| l.y);
        for list in column.chunk_by(|a, b| b.y - a.y <= 11 * a.height.max(b.height)) {
            if list.len() > best.len() && rewards(list) {
                best = list.to_vec();
            }
        }
    }
    let (first, last) = (best.first()?, best.last()?);
    let height = median(best.iter().map(|l| l.height).collect())?;
    let gaps: Vec<i32> = best.windows(2).map(|two| two[1].y - two[0].y).filter(|gap| *gap > height).collect();
    // A missed reward leaves a gap twice as large: only those close to the smallest are one row.
    let least = *gaps.iter().min()?;
    let row = median(gaps.into_iter().filter(|gap| gap * 10 <= least * 13).collect())?;
    Some(Place {
        left: best.iter().map(|l| l.x).min()?,
        top: first.y,
        right: median(best.iter().filter(|l| !stain_after(&l.text)).map(|l| right(l)).collect())?,
        bottom: last.y + height,
        height,
        row,
    })
}

/// The rewards of the window in this image, when it is on it. `lines`: its first read; `origin`: the image's
/// place on screen. The image is the one already captured: the screen isn't looked at again.
pub fn table(image: &Image, lines: &[Line], origin: (i32, i32)) -> Option<Table> {
    let place = place(lines)?;
    let rows = |n: f32| (place.row as f32 * n) as i32;
    // A reward missed by the first read may be above, under, or longer than the others.
    let area = (
        (place.left - rows(1.0)).min(place.right - rows(6.5)).max(origin.0) - origin.0,
        (place.top - rows(APART)).max(origin.1) - origin.1,
        (place.right + place.height - origin.0).min(image.width),
        (place.bottom + rows(APART) - origin.1).min(image.height),
    );
    let mut reads = vec![lines.to_vec()];
    if area.2 > area.0 && area.3 > area.1 {
        // Up to 1600 px high, as it is: the first read's own limit (lib.rs).
        let scale = if image.height <= 1600 { 1.0 } else { image.height as f32 / USUAL };
        let part = tooltip::crop(image, area, scale);
        let again = |size: Size| -> Vec<Line> {
            let read = ocr::read_at(&part, "en", size, (0, 0)).unwrap_or_default();
            read.into_iter().map(|l| on_screen(l, scale, (origin.0 + area.0, origin.1 + area.1))).collect()
        };
        reads.push(again(Size::Same));
        // Two reads that say the same are enough. If not, the two slower ones, together.
        if !agree(&rewards(reads.clone(), &place)) {
            let (soft, sharp) = std::thread::scope(|both| {
                let soft = both.spawn(|| again(Size::Soft));
                let sharp = again(Size::Sharp(3));
                (soft.join().unwrap_or_default(), sharp)
            });
            reads.extend([soft, sharp]);
        }
    }
    let one = if place.row as f32 > TALL * place.height as f32 { ROWS[1] } else { ROWS[0] };
    let game = place.row as f32 / one;
    let side = place.right + (game * FRAME) as i32;
    let reads = rewards(reads, &place);
    // Each reward from the read that starts the closest to it: another may have taken a rune beside it for a word.
    let start = |y: i32| reads.iter().flatten().filter(|l| l.y == y).map(|l| l.x).max();
    let left = reads.iter().flatten().filter_map(|l| start(l.y)).min().unwrap_or(place.left);
    Some(Table { reads, row: (game * ROWS[0]).round() as i32, side, left })
}

/// Both reads have the same rewards. "1x" is often read "lx" or "Ix": the same.
fn agree(reads: &[Vec<Line>]) -> bool {
    let said = |read: &Vec<Line>| -> Vec<(i32, String)> { read.iter().map(|l| (l.y, l.text.trim().to_lowercase().replace(['i', '|'], "l"))).collect() };
    !reads[0].is_empty() && reads[1..].iter().all(|read| said(read) == said(&reads[0]))
}

/// The lines of each read that are rewards, put on the same rows. A read may cut one in several parts: put
/// together again.
fn rewards(reads: Vec<Vec<Line>>, place: &Place) -> Vec<Vec<Line>> {
    let (from, to) = (place.top - (place.row as f32 * APART) as i32, place.bottom + (place.row as f32 * APART) as i32);
    let mut tops: Vec<i32> = Vec::new();
    let mut found = Vec::new();
    for mut read in reads {
        read.retain(|l| small_or_number(&l.text) && l.y >= from && l.y + l.height <= to && l.x < place.right && (right(l) <= place.right + place.height || (stain_after(&l.text) && past(l, place.right, place.height))));
        read.sort_by_key(|l| l.x);
        let mut lines: Vec<Line> = Vec::new();
        for part in read {
            match lines.iter_mut().find(|l| (l.y - part.y).abs() * 2 < place.height && (0..=2 * place.height).contains(&(part.x - right(l)))) {
                Some(line) => {
                    line.text = format!("{} {}", line.text.trim(), part.text.trim());
                    line.width = right(&part) - line.x;
                }
                None => lines.push(part),
            }
        }
        // One whose last letters weren't read ends a little before the others.
        lines.retain(|l| small_letters(&l.text) && place.right - right(l) <= 3 * place.height);
        lines.sort_by_key(|l| l.y);
        for line in &mut lines {
            let top = match tops.iter().find(|top| (*top - line.y).abs() * 3 < place.row) {
                Some(top) => *top,
                None => {
                    tops.push(line.y);
                    line.y
                }
            };
            (line.y, line.height) = (top, place.height);
            let text = if stain_after(&line.text) { line.text.trim().rsplit_once(' ').map_or("", |(text, _)| text) } else { &line.text };
            line.text = without_runes(text).into();
        }
        found.push(lines);
    }
    found
}

/// The last rune beside a gem's name is sometimes read as letters: "G) Skill Level 20: Repulsion".
fn without_runes(text: &str) -> &str {
    let start = text.char_indices().take(5).map(|(at, _)| &text[at..]).find(|rest| {
        ["skill", "support"].iter().any(|word| rest.get(..word.len()).is_some_and(|w| w.eq_ignore_ascii_case(word)) && !rest[word.len()..].starts_with(char::is_alphabetic))
    });
    start.unwrap_or(text)
}

/// "3x" read apart from its reward has no letter to tell.
fn small_or_number(text: &str) -> bool {
    small_letters(text) || text.chars().any(|c| c.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, x: i32, y: i32, width: i32, height: i32) -> Line {
        Line { text: text.into(), x, y, width, height }
    }

    /// Rewards read on a real capture, as large as in a game `height` px high (the capture's own taken as 2160).
    fn rows(height: i32) -> Vec<Line> {
        let at = |n: i32| n * height / 2160;
        [
            ("Skill Level 20: Repulsion", 664, 373, 407, 39),
            ("Skill Level 20: Frostflame Nova", 552, 468, 522, 30),
            ("Skill Level 20: Fragments Of The Past", 516, 564, 559, 35),
            ("Verisium Pile", 848, 848, 225, 30),
            ("Support: Concussive Runes", 614, 945, 460, 37),
        ]
        .map(|(text, x, y, w, h)| line(text, at(x), at(y), at(w), at(h)))
        .into()
    }

    #[test]
    fn the_rewards_are_found_at_every_size() {
        for height in [1080, 1440, 2160] {
            let found = place(&rows(height)).unwrap();
            let at = |n: i32| n * height / 2160;
            // Two rewards missed in the middle don't make the rows larger.
            assert!((found.row - at(95)).abs() <= 1 && (found.right - at(1074)).abs() <= 2, "{height}: {found:?}");
        }
    }

    /// Real captures: where the rewards end, the space between two, and where the window's frame ends.
    #[test]
    fn the_prices_start_past_the_frame_of_the_window_at_every_size() {
        for (height, right, row, letters, frame) in [(1440, 671, 63, 26, 745), (1440, 683, 108, 26, 757), (868, 438, 38, 15, 484), (2160, 1074, 95, 35, 1187)] {
            let lines = [line("Skill: Repulsion", right - 200, 100, 200, letters), line("3x Exalted Orb", right - 190, 100 + row, 190, letters)];
            let blank = Image { width: height * 16 / 9, height, pixels: vec![90; (height * 16 / 9 * height * 4) as usize] };
            let table = table(&blank, &lines, (0, 0)).unwrap();
            assert!((frame..frame + height / 60).contains(&table.side), "{height}: {table:?}");
            assert!((table.row - 63 * height / 1440).abs() <= 1, "{height}: {table:?}");
            assert_eq!(table.left, right - 200);
        }
    }

    #[test]
    fn a_rune_read_as_letters_before_a_gem_is_left_out() {
        for (text, clean) in [("G) Skill Level 20: Repulsion", "Skill Level 20: Repulsion"), ("IESkill: Repulsion", "Skill: Repulsion"), ("•X Support: Leylines", "Support: Leylines"), ("3x Skillful Orb", "3x Skillful Orb"), ("Skill: Leylines", "Skill: Leylines"), ("é", "é")] {
            assert_eq!(without_runes(text), clean);
        }
    }

    #[test]
    fn reads_agree_whatever_the_ones_look_like() {
        let read = |text: &str, y| vec![line(text, 100, y, 200, 20)];
        assert!(agree(&[read("lx Prismatic Alloy", 40), read("Ix Prismatic alloy", 40)]));
        assert!(!agree(&[read("3x Prismatic Alloy", 40), read("8x Prismatic Alloy", 40)]));
        assert!(!agree(&[read("3x Prismatic Alloy", 40), vec![]]));
        assert!(!agree(&[vec![], vec![]]));
    }

    #[test]
    fn other_lists_and_the_loot_are_left_alone() {
        assert_eq!(place(&[]), None);
        // The ground's names are in capitals; a stash page has names, no reward.
        let loot: Vec<Line> = rows(1440).into_iter().map(|l| Line { text: l.text.to_uppercase(), ..l }).collect();
        assert_eq!(place(&loot), None);
        assert_eq!(place(&[line("Orb of Chance", 100, 100, 200, 20), line("Orb of Alchemy", 90, 150, 210, 20)]), None);
        // Nor one line alone, nor lines that end anywhere (the chat).
        assert_eq!(place(&[line("3x Exalted Orb", 100, 100, 200, 20)]), None);
        assert_eq!(place(&[line("3x Exalted Orb", 100, 100, 200, 20), line("wts it all", 100, 130, 120, 20)]), None);
        // A stain after a reward doesn't hide it, nor move the prices.
        let stained = [line("3x Perfect Orb of Transmutation •", 319, 421, 393, 21), line("lx The Runefather's Alloy", 401, 529, 282, 26)];
        let found = place(&stained).unwrap();
        assert_eq!(found.right, 683);
        assert_eq!(rewards(vec![stained.to_vec()], &found)[0].iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["3x Perfect Orb of Transmutation", "lx The Runefather's Alloy"]);
        // Numbers under each other, two names by chance.
        assert_eq!(place(&[line("344 max %", 100, 100, 200, 20), line("max %", 100, 130, 200, 20)]), None);
        assert_eq!(place(&[line("Orb of Chance", 100, 100, 200, 20), line("Chaos Orb", 90, 150, 210, 20), line("3x Exalted Orb", 90, 200, 210, 20)]), None);
        // The ground read as letters, ending where the rewards do.
        let ground = [rows(1440), vec![line("ye Ae", 640, 690, 76, 108)]].concat();
        assert_eq!(place(&ground), place(&rows(1440)));
    }

    #[test]
    fn each_read_has_its_lines_on_the_same_rows() {
        let first = rows(2160);
        let place = place(&first).unwrap();
        let second = vec![
            line("Runeshape Combinations", 380, 190, 404, 40),
            line("3x", 700, 660, 40, 30),
            line("Exalted Orb", 760, 657, 312, 30),
            line("Verisium Pil", 848, 852, 205, 26),
            line("EXALTED ORB", 760, 945, 312, 30),
        ];
        let reads = rewards(vec![first, second], &place);
        assert_eq!(reads[0].len(), 5);
        let texts: Vec<(&str, i32)> = reads[1].iter().map(|l| (l.text.as_str(), l.y)).collect();
        assert_eq!(texts, [("3x Exalted Orb", 660), ("Verisium Pil", 848)]);
    }

    #[test]
    fn rewards_are_known_by_their_start() {
        for text in ["3x Exalted Orb", "IX Verisium Pile", "10x Chaos Orb", "'x Rune", "Skill: Repulsion", "Ski11 Level 20: Repulsion", "Support; Concussive Runes"] {
            assert!(starts_as_reward(text), "{text}");
        }
        for text in ["Exalted Orb", "Skill gems", "vertex", "Relax a bit", "Hex", "max %", "Hex Blast", "3x 40"] {
            assert!(!starts_as_reward(text), "{text}");
        }
    }

    /// Saved screenshots of the window, read as the app reads them: `RUNESHAPE_IMAGES`, a file with one path per
    /// line: `cargo test reads_saved_tables -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn reads_saved_tables() {
        let list = std::fs::read_to_string(std::env::var("RUNESHAPE_IMAGES").expect("RUNESHAPE_IMAGES")).unwrap();
        for path in list.lines().map(str::trim).filter(|p| !p.is_empty()) {
            let image = ocr::load(&std::fs::read(path).unwrap()).unwrap();
            let start = std::time::Instant::now();
            let lines = ocr::read_both(&image, "en", if image.height <= 1600 { 2 } else { 1 }, (0, 0)).unwrap();
            let first = start.elapsed().as_millis();
            let table = table(&image, &lines, (0, 0));
            println!("{path}, {}x{}: first read {first} ms, then {} ms", image.width, image.height, start.elapsed().as_millis() - first);
            if let Some(Table { reads, row, side, left }) = table {
                println!("  row {row}, left {left}, right {}, side {side}", place(&lines).unwrap().right);
                for read in reads {
                    println!("  {}: {}", read.len(), read.iter().map(|l| format!("{} {}", l.y, l.text)).collect::<Vec<_>>().join(" | "));
                }
            }
        }
    }
}
