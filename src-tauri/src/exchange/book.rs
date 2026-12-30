//! LazyTrader 2: the Currency Exchange's order book read from the screen (Alt held: both sides),
//! phase 2 of docs/lazytrader/. Pure logic: OCR lines in, a checked book out. No Windows calls.
//! Misreads are rejected, never guessed at. Only what the panel's layout fixes is inferred: a lost
//! colon or lone 1 of a ratio from where its number starts (one side is always 1), a total row
//! from its slot (the sixth), a lost "I Want"/"I Have" label's name from the other name's line.

use crate::ocr::Line;
use serde::Serialize;
use std::collections::HashSet;

/// Bumped when the reading changes: saved captures say which parser read them.
pub const PARSER_VERSION: u32 = 7;

// Why a read or a row is refused (English; translated in the overlay).
pub const NOT_FOUND: &str = "Currency Exchange not found: open it and hold Alt before the key.";
pub const HOVER_ONLY: &str = "Only one side of the book is shown: hold Alt before the key.";
pub const COLUMNS_NOT_FOUND: &str = "The Ratio and Stock columns were not found.";
pub const PAIR_NOT_FOUND: &str = "The pair (I Want / I Have) was not read.";
pub const TIER_MISMATCH: &str = "An item's tier (I, II, III on its picture) doesn't fit its name: misread.";
pub const UNKNOWN_NAME: &str = "Currency name not recognised.";
pub const NO_LEVEL: &str = "No level could be read.";
pub const CROSSED: &str = "The two sides cross: a number was misread.";
pub const RATIO_MISSING: &str = "No ratio on this row.";
pub const STOCK_MISSING: &str = "No stock on this row.";
pub const RATIO_UNREADABLE: &str = "Ratio unreadable.";
pub const STOCK_UNREADABLE: &str = "Stock unreadable.";
pub const OUT_OF_ORDER: &str = "Out of order with the rows above: probably misread.";
pub const TAIL_NOT_LAST: &str = "A total row (‹ ›) that isn't last.";
pub const WRONG_TAIL: &str = "A total row mark of the other side.";
pub const NO_REFERENCE: &str = "No market price for this pair yet: refresh the scanner's list (Admin, main window).";
pub const DISAGREE: &str = "The reads of this row disagree: not trusted.";
pub const READ_ONCE: &str = "Read the same too few times: not trusted.";
pub const FAR_OFF: &str = "Far from the pair's market price: probably misread.";
pub const STOCK_PLACE: &str = "Stock not centred under its heading: probably misread.";
pub const RATIO_PLACE: &str = "Ratio's number not aligned with the other rows': probably misread.";
pub const ROW_PLACE: &str = "Row place unclear: not trusted.";
pub const SPREAD: &str = "Far from the book's other prices: probably misread.";
pub const ORIENTATION: &str = "Ratio the other way round (1 : n, n : 1) from this pair's: probably misread.";

/// A box on the captured image (its own pixels).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// What the first pass found: the two headings, the Ratio/Stock heading under each, the pair.
pub struct Anchors {
    pub available: Line,
    pub competing: Line,
    /// "Ratio … Stock" under each heading: one box over both words (OCR may join them).
    pub available_columns: Area,
    pub competing_columns: Area,
    /// The middle of each "Stock" word (x): stock text is centred under it. None when OCR read
    /// it inside other text (where in it can't be told).
    pub available_stock_mid: Option<f64>,
    pub competing_stock_mid: Option<f64>,
    pub want: Option<String>,
    pub have: Option<String>,
    /// The tier numeral read on each name's picture (I = 1 … V = 5), when read.
    pub want_tier: Option<u8>,
    pub have_tier: Option<u8>,
}

/// Letters only, lower case: "AVAILABLE TRADES" → "availabletrades".
fn letters(text: &str) -> String {
    text.chars().filter(|c| c.is_alphabetic()).flat_map(|c| c.to_lowercase()).collect()
}

fn right(l: &Line) -> i32 {
    l.x + l.width
}

fn bottom(l: &Line) -> i32 {
    l.y + l.height
}

fn find_line<'a>(lines: &'a [Line], word: &str) -> Option<&'a Line> {
    lines.iter().find(|l| letters(&l.text).contains(word))
}

/// The Ratio and Stock words under a heading (within three heading heights, roughly under it):
/// one box over both, and the middle of the Stock word. None unless both are there.
fn columns_under(lines: &[Line], heading: &Line) -> Option<(Area, Option<f64>)> {
    let reach = heading.height * 4;
    let below: Vec<&Line> = lines
        .iter()
        .filter(|l| {
            let w = letters(&l.text);
            (w.contains("ratio") || w.contains("stock"))
                && l.y > heading.y
                && l.y < bottom(heading) + 3 * heading.height
                && l.x < right(heading) + reach
                && right(l) > heading.x - reach
        })
        .collect();
    let has = |word: &str| below.iter().any(|l| letters(&l.text).contains(word));
    if !has("ratio") || !has("stock") {
        return None;
    }
    let x = below.iter().map(|l| l.x).min()?;
    let y = below.iter().map(|l| l.y).min()?;
    let r = below.iter().map(|l| right(l)).max()?;
    let b = below.iter().map(|l| bottom(l)).max()?;
    let stock = below.iter().find(|l| letters(&l.text).contains("stock"))?;
    Some((Area { x, y, width: r - x, height: b - y }, stock_mid(stock)))
}

/// The middle of the Stock word in its line: the line's own middle when it is the word alone;
/// joined with other text ("Ratio Stock", OCR's stray `Stock "`), the word is about 2.9 text
/// heights wide from the end it is at. None when it is neither alone nor at an end.
fn stock_mid(l: &Line) -> Option<f64> {
    let text = l.text.trim().to_lowercase();
    let half = 1.45 * l.height as f64;
    if text == "stock" {
        Some(l.x as f64 + l.width as f64 / 2.0)
    } else if text.starts_with("stock") {
        Some(l.x as f64 + half)
    } else if text.ends_with("stock") {
        Some(right(l) as f64 - half)
    } else {
        None
    }
}

/// The width two lines share (negative when apart).
fn overlap_x(a: &Line, b: &Line) -> i32 {
    right(a).min(right(b)) - a.x.max(b.x)
}

/// Whether a line is the label `word` ("want", "have") as OCR reads "I Want" / "I Have": its
/// letters, the I in front optional (or read as l; a 1 has no letters), the word's last letter
/// possibly wrong ("1 WANi", "I •WANi").
fn is_label(text: &str, word: &str) -> bool {
    let all = letters(text);
    let w = all.strip_prefix(['i', 'l']).filter(|rest| rest.len() == word.len()).unwrap_or(&all);
    w.len() == word.len() && w.chars().zip(word.chars()).take(word.len() - 1).all(|(a, b)| a == b)
}

/// A pair's name as its box shows it: one line, or two when the box wraps a long name ("Perfect
/// Orb of" / "Augmentation"), each without the item picture's tier numeral that OCR reads over
/// its left ("III Augmentation" → "Augmentation"), which is kept apart (`tier`).
struct Name<'a> {
    first: &'a Line,
    second: Option<&'a Line>,
}

impl Name<'_> {
    fn text(&self) -> String {
        self.lines().map(|l| without_numeral(l.text.trim())).collect::<Vec<_>>().join(" ")
    }

    fn lines(&self) -> impl Iterator<Item = &Line> {
        std::iter::once(self.first).chain(self.second)
    }

    fn tier(&self) -> Option<u8> {
        self.lines().find_map(|l| numeral(l.text.trim()))
    }

    /// Its middle, top to bottom.
    fn middle(&self) -> i32 {
        (self.first.y + bottom(self.second.unwrap_or(self.first))) / 2
    }
}

/// The first word of a name line when it is the tier numeral drawn over the item's picture: only
/// I, V and what OCR makes of an I (l, i, 1, |), with more words after it.
fn numeral_word(text: &str) -> Option<(&str, &str)> {
    let (first, rest) = text.split_once(' ')?;
    (!rest.trim().is_empty() && first.chars().all(|c| "IVilv1|".contains(c))).then(|| (first, rest.trim()))
}

/// "III Augmentation" → "Augmentation".
fn without_numeral(text: &str) -> String {
    numeral_word(text).map_or(text, |(_, rest)| rest).to_string()
}

/// The tier numeral's value ("Ill Augmentation" → 3): I to III by their strokes, IV, V. None
/// without one, or when it isn't one of those.
fn numeral(text: &str) -> Option<u8> {
    let (word, _) = numeral_word(text)?;
    let fives: Vec<usize> = word.char_indices().filter(|(_, c)| matches!(c, 'V' | 'v')).map(|(i, _)| i).collect();
    match (fives.as_slice(), word.len()) {
        ([], n @ 1..=3) => Some(n as u8),
        ([1], 2) => Some(4),
        ([0], 1) => Some(5),
        _ => None,
    }
}

/// Whether a tier numeral fits a name: II "Greater …", III "Perfect …", I neither. Others (or
/// none read) aren't checked.
fn tier_fits(name: &str, tier: Option<u8>) -> bool {
    let name = name.to_lowercase();
    let (greater, perfect) = (name.starts_with("greater "), name.starts_with("perfect "));
    match tier {
        Some(1) => !greater && !perfect,
        Some(2) => greater,
        Some(3) => perfect,
        _ => true,
    }
}

/// The line that continues `l` in its box: with letters, starting less than half a line height
/// below it, sharing width with it.
fn continuation<'a>(lines: &'a [Line], l: &Line) -> Option<&'a Line> {
    lines.iter().find(|n| {
        n.y >= l.y + l.height / 2 && (n.y - bottom(l)) * 2 < l.height && overlap_x(l, n) > 0 && n.text.chars().any(|c| c.is_alphabetic())
    })
}

/// Whether `l` continues a line above it (the second line of a wrapped name).
fn continues_another(lines: &[Line], l: &Line) -> bool {
    lines.iter().any(|m| !std::ptr::eq(m, l) && continuation(lines, m).is_some_and(|c| std::ptr::eq(c, l)))
}

fn name_from<'a>(lines: &'a [Line], first: &'a Line) -> Name<'a> {
    Name { first, second: continuation(lines, first) }
}

/// The name in the box under a label ("want", "have", left or right of the book panel
/// `heading`): the top line with letters below it, within four label heights, sharing width
/// with it (the amount box beside it shares none), and the line wrapping on from it.
fn name_under<'a>(lines: &'a [Line], label: &str, heading: &Line, right_side: bool) -> Option<Name<'a>> {
    let l = lines.iter().find(|l| is_label(&l.text, label) && if right_side { l.x > right(heading) } else { right(l) < heading.x })?;
    let first = lines
        .iter()
        .filter(|n| n.y > bottom(l) && n.y < bottom(l) + 4 * l.height && n.text.chars().any(|c| c.is_alphabetic()) && overlap_x(l, n) > 0)
        .min_by_key(|n| n.y)?;
    Some(name_from(lines, first))
}

/// The first pass's landmarks. Err: why the book can't be read from this capture.
pub fn find_anchors(lines: &[Line]) -> Result<Anchors, &'static str> {
    let (Some(available), Some(competing)) = (find_line(lines, "availabletrades"), find_line(lines, "competingtrades")) else {
        return Err(if find_line(lines, "marketratio").is_some() { HOVER_ONLY } else { NOT_FOUND });
    };
    let (available_columns, available_stock_mid) = columns_under(lines, available).ok_or(COLUMNS_NOT_FOUND)?;
    // Competing lies below Available's Ratio/Stock line, or these aren't the two sides of a book.
    if competing.y <= available_columns.y + available_columns.height {
        return Err(NOT_FOUND);
    }
    let (competing_columns, competing_stock_mid) = columns_under(lines, competing).ok_or(COLUMNS_NOT_FOUND)?;
    let want = name_under(lines, "want", available, false);
    let have = name_under(lines, "have", available, true);
    // OCR often misses one label (the green "I Want"): its name is the other name's partner.
    let (want, have) = match (want, have) {
        (None, Some(h)) => (name_beside(lines, &h, available, false), Some(h)),
        (Some(w), None) => {
            let have = name_beside(lines, &w, available, true);
            (Some(w), have)
        }
        pair => pair,
    };
    let text = |n: &Option<Name>| n.as_ref().map(|n| n.text());
    let tier = |n: &Option<Name>| n.as_ref().and_then(|n| n.tier());
    Ok(Anchors {
        available: available.clone(),
        competing: competing.clone(),
        available_columns,
        competing_columns,
        available_stock_mid,
        competing_stock_mid,
        want: text(&want),
        have: text(&have),
        want_tier: tier(&want),
        have_tier: tier(&have),
    })
}

/// The other name of the pair: level with `k` (the name read under its label; both boxes centre
/// their one or two lines), on the other side of the book panel (`heading`), with letters. Right
/// of the panel for the "I Have" name, left of it for the "I Want" one.
fn name_beside<'a>(lines: &'a [Line], k: &Name, heading: &Line, right_side: bool) -> Option<Name<'a>> {
    lines
        .iter()
        .filter(|n| {
            n.text.chars().filter(|c| c.is_alphabetic()).count() >= 3
                && if right_side { n.x > right(heading) } else { right(n) < heading.x }
                && !continues_another(lines, n)
        })
        .map(|n| name_from(lines, n))
        .filter(|n| (n.middle() - k.middle()).abs() * 2 < k.first.height)
        .min_by_key(|n| (n.first.x - k.first.x).abs())
}

/// Where the second pass reads: each side's Ratio and Stock columns.
pub struct Grid {
    pub available_ratio: Area,
    pub available_stock: Area,
    pub competing_ratio: Area,
    pub competing_stock: Area,
    /// About the distance between two levels: the heading's distance to its Ratio/Stock line
    /// (measured: the rows' own distance is up to 7 % less). Rows are grouped by it; they are
    /// placed in slots by their own distance when enough are read (`row_step`).
    pub pitch: i32,
    /// Height of the Ratio/Stock text: the panel's scale.
    pub text_height: i32,
    /// Where each side's ratios are placed from: the left of its "Ratio" word. Ratios are colon
    /// aligned: a "1 : n" ratio's 1 starts just right of it and every n at one place further
    /// right; an "n : 1" ratio's n ends at one place, so it starts about here (a few pixels
    /// either side as n is wider or narrower).
    pub available_start: i32,
    pub competing_start: i32,
    /// The middle of each side's "Stock" word: stock text is centred under it (None: unknown).
    pub available_stock_mid: Option<f64>,
    pub competing_stock_mid: Option<f64>,
}

/// The columns, from the landmarks alone (no fixed pixels: any window size). The panel spans the
/// heading and its Ratio/Stock line, a heading height wider on each side (the ‹ › marks stick out);
/// Ratio left of the middle of "Ratio … Stock", Stock right of it. Available runs down to the
/// Competing heading; Competing six and a half levels down (five, a total row, room).
pub fn grid(a: &Anchors) -> Grid {
    let pitch = (a.available_columns.y - a.available.y).max(1);
    let pad = a.available.height.max(1);
    let left = a.available.x.min(a.available_columns.x) - pad;
    let right_edge = right(&a.available).max(a.available_columns.x + a.available_columns.width) + pad;
    let split = a.available_columns.x + a.available_columns.width / 2;
    let side = |top: i32, bottom: i32| {
        (
            Area { x: left, y: top, width: split - left, height: bottom - top },
            Area { x: split, y: top, width: right_edge - split, height: bottom - top },
        )
    };
    let available_top = a.available_columns.y + a.available_columns.height;
    let (available_ratio, available_stock) = side(available_top, a.competing.y);
    let competing_top = a.competing_columns.y + a.competing_columns.height;
    let (competing_ratio, competing_stock) = side(competing_top, competing_top + pitch * 13 / 2);
    Grid {
        available_ratio,
        available_stock,
        competing_ratio,
        competing_stock,
        pitch,
        text_height: a.available_columns.height.max(1),
        available_start: a.available_columns.x,
        competing_start: a.competing_columns.x,
        available_stock_mid: a.available_stock_mid,
        competing_stock_mid: a.competing_stock_mid,
    }
}

/// The second pass's enlargement: digits about 40 px high for the OCR, twice to eight times.
pub fn scale_for(text_height: i32) -> u32 {
    ((40 + text_height / 2) / text_height.max(1)).clamp(2, 8) as u32
}

/// One level of the book as read.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Level {
    /// "1 : 12.27" (want : have), as the game writes it; the raw text when unreadable.
    pub ratio: String,
    pub stock: Option<u64>,
    /// A total row (‹ ›): the levels beyond those shown, together.
    pub tail: bool,
    /// Why it isn't trusted: shown struck out, never counted.
    pub rejected: Option<String>,
    /// What OCR read: "ratio | stock".
    pub raw: String,
}

/// The book read from one capture.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub parser_version: u32,
    /// "I Want" and "I Have" ("" when not read).
    pub want: String,
    pub have: String,
    pub available: Vec<Level>,
    pub competing: Vec<Level>,
    /// Why the whole read isn't trusted.
    pub rejected: Option<String>,
}

/// The second pass: each column's lines.
#[derive(Clone)]
pub struct Columns {
    pub available_ratio: Vec<Line>,
    pub available_stock: Vec<Line>,
    pub competing_ratio: Vec<Line>,
    pub competing_stock: Vec<Line>,
}

/// A book side shows five levels and a total row.
const MAX_LEVELS: usize = 6;

/// One row of a side as the two columns show it: each column's pieces of text, left to right
/// (none: that half is missing).
struct Row {
    ratio: Vec<Line>,
    stock: Vec<Line>,
}

/// A column's lines grouped by row (middles less than half a level apart), top to bottom, each
/// row's pieces left to right. OCR often cuts a row in pieces ("1" and "12.20", "29" and "563").
fn one_per_row(lines: &[Line], pitch: i32) -> Vec<Vec<Line>> {
    let mid = |l: &Line| l.y + l.height / 2;
    let mut sorted: Vec<&Line> = lines.iter().collect();
    sorted.sort_by_key(|l| (l.y, l.x));
    let mut groups: Vec<Vec<Line>> = Vec::new();
    for l in sorted {
        match groups.last_mut() {
            Some(g) if (mid(l) - mid(&g[0])).abs() * 2 < pitch => g.push(l.clone()),
            _ => groups.push(vec![l.clone()]),
        }
    }
    for g in &mut groups {
        g.sort_by_key(|l| l.x);
    }
    groups
}

/// The pieces' text, left to right.
fn joined(pieces: &[Line]) -> String {
    pieces.iter().map(|l| l.text.trim()).collect::<Vec<_>>().join(" ")
}

/// Ratio and stock rows side by side: one level when their middles are less than half a level
/// apart. A row with no partner is a level of its own (its other half missing). Top to bottom.
fn rows(ratios: &[Line], stocks: &[Line], pitch: i32) -> Vec<Row> {
    let mid = |g: &[Line]| g[0].y + g[0].height / 2;
    let ratios = one_per_row(ratios, pitch);
    let stocks = one_per_row(stocks, pitch);
    let mut used = vec![false; stocks.len()];
    let mut out: Vec<Row> = Vec::new();
    for r in ratios {
        let partner = stocks
            .iter()
            .enumerate()
            .filter(|(i, s)| !used[*i] && (mid(s) - mid(&r)).abs() * 2 < pitch)
            .min_by_key(|(_, s)| (mid(s) - mid(&r)).abs())
            .map(|(i, _)| i);
        if let Some(i) = partner {
            used[i] = true;
        }
        out.push(Row { stock: partner.map(|i| stocks[i].clone()).unwrap_or_default(), ratio: r });
    }
    for (i, s) in stocks.into_iter().enumerate() {
        if !used[i] {
            out.push(Row { ratio: Vec::new(), stock: s });
        }
    }
    out.sort_by_key(|row| row.ratio.first().or(row.stock.first()).map_or(0, |l| l.y));
    out
}

/// A ratio from its pieces on one row. One side of a ratio is always 1 ("1 : 12.20", "15.60 : 1"),
/// and OCR often loses the thin colon or the lone 1: a number alone is placed by where it starts.
/// Ratios are colon aligned from `start` (the "Ratio" word, see `Grid::available_start`): a
/// number starting a text height or more right of it is right of the colon, one starting within
/// half a height of it (or left of it) is left of it; in between, or two numbers neither of which
/// is 1, it isn't read. A lone "I", "l" or "|" left of `start` (or a
/// "1" clearly left of it) is a total row's ‹ › mark read wrong, never the ratio's 1: not read.
pub fn ratio_from_pieces(pieces: &[Line], start: i32, text_height: i32) -> Option<(String, Option<Side>)> {
    let lost_mark = |l: &Line| match l.text.trim() {
        "I" | "l" | "|" => l.x < start,
        "1" => (start - l.x) * 4 > text_height,
        _ => false,
    };
    if pieces.iter().any(lost_mark) {
        return None;
    }
    let text = joined(pieces);
    let trimmed = text.trim();
    let (tail, rest) = match trimmed.chars().next() {
        Some(c) if LEFT_TAIL.contains(&c) => (Some(Side::Available), &trimmed[c.len_utf8()..]),
        Some(c) if RIGHT_TAIL.contains(&c) => (Some(Side::Competing), &trimmed[c.len_utf8()..]),
        _ => (None, trimmed),
    };
    // The one separator of a ratio, as OCR also reads it.
    let fixed = digits(rest).replace(['•', '·', ';'], ":");
    let one_sided = |a: &str, b: &str| (as_in_ratio(a) && as_in_ratio(b) && (a == "1" || b == "1")).then(|| (format!("{a} : {b}"), tail));
    if let Some((a, b)) = fixed.split_once(':') {
        let (a, b) = (a.trim(), b.trim());
        // The lone 1 lost beside a colon that was read: ": 11.85" is "1 : 11.85".
        return match (a.is_empty(), b.is_empty()) {
            (true, false) if b != "1" => one_sided("1", b),
            (false, true) if a != "1" => one_sided(a, "1"),
            _ => one_sided(a, b),
        };
    }
    let numbers: Vec<&str> = fixed.split_whitespace().collect();
    match numbers.as_slice() {
        [a, b] => one_sided(a, b),
        [n] if *n != "1" => {
            // Where the number starts: the piece holding it.
            let piece = pieces.iter().rev().find(|l| digits(l.text.trim()).contains(n))?;
            let offset = piece.x - start;
            if offset >= text_height {
                one_sided("1", n)
            } else if offset * 2 <= text_height && tail.is_none() {
                one_sided(n, "1")
            } else {
                None
            }
        }
        _ => None,
    }
}

/// One row read whole ("1 : 12.20 5", ratio and stock in one crop, so that short ones are read
/// too) as the two columns would give it: (ratio, stock) text. One side of a ratio is always 1,
/// which says where the ratio ends: "1 12.20 5" is "1 : 12.20" and 5, "15.60 1 120" is
/// "15.60 : 1" and 120. A ratio whose 1 is lost isn't read here (the columns place it).
pub fn split_row(text: &str) -> Option<(String, String)> {
    let trimmed = text.trim();
    let first = trimmed.chars().next()?;
    let (mark, rest) = if LEFT_TAIL.contains(&first) || RIGHT_TAIL.contains(&first) {
        (first.to_string(), &trimmed[first.len_utf8()..])
    } else {
        (String::new(), trimmed)
    };
    let fixed = digits(rest).replace(['•', '·', ';'], ":");
    let (a, b, stock): (String, String, Vec<&str>) = if let Some((a, after)) = fixed.split_once(':') {
        let mut tokens = after.split_whitespace();
        let b = tokens.next()?;
        let a = a.trim();
        // The lone 1 lost beside a colon that was read.
        let a = if a.is_empty() && b != "1" { "1" } else { a };
        (a.to_string(), b.to_string(), tokens.collect())
    } else {
        let tokens: Vec<&str> = fixed.split_whitespace().collect();
        match tokens.as_slice() {
            ["1", b, stock @ ..] if !stock.is_empty() => ("1".into(), b.to_string(), stock.to_vec()),
            [a, "1", stock @ ..] if !stock.is_empty() => (a.to_string(), "1".into(), stock.to_vec()),
            _ => return None,
        }
    };
    if stock.is_empty() {
        return None;
    }
    Some((format!("{mark}{a} : {b}"), stock.join(" ")))
}

/// Rows read whole, as a read of the two columns. OCR mostly still gives a row in pieces: a piece
/// left of `split` (the line between the Ratio and Stock columns) is ratio, one right of it stock;
/// one across it is split by `split_row`. Both halves of a split piece keep its whole box: where
/// the stock's text lies can't be told, so `side_levels` refuses it by its place (the ratio half
/// still counts against other reads, see `vote`). One that can't be split is ratio: a wide one
/// ("1 : 10.90" reaches past the middle), or whatever it is, the ratio column refuses it.
pub fn columns_from_rows(available: &[Line], competing: &[Line], split: i32) -> Columns {
    let split = |lines: &[Line]| -> (Vec<Line>, Vec<Line>) {
        let (mut ratios, mut stocks) = (Vec::new(), Vec::new());
        for l in lines {
            if right(l) <= split {
                ratios.push(l.clone());
            } else if l.x >= split {
                stocks.push(l.clone());
            } else if let Some((ratio, stock)) = split_row(&l.text) {
                ratios.push(Line { text: ratio, ..l.clone() });
                stocks.push(Line { text: stock, ..l.clone() });
            } else {
                ratios.push(l.clone());
            }
        }
        (ratios, stocks)
    };
    let (available_ratio, available_stock) = split(available);
    let (competing_ratio, competing_stock) = split(competing);
    Columns { available_ratio, available_stock, competing_ratio, competing_stock }
}

/// Where a side's rows lie, for checking each row's place.
struct SidePlace {
    side: Side,
    /// Where ratios are placed from: the left of the side's "Ratio" word (`Grid::available_start`).
    start: i32,
    /// The top of the side's first row.
    top: i32,
    /// The distance between two rows (`row_step`, else the grid's pitch).
    step: f64,
    /// The middle of the side's "Stock" word: stock text is centred under it (None: unknown).
    stock_mid: Option<f64>,
    /// Where a lone number right of the colon starts on this side, when enough reads show one
    /// (`usual_number_start`).
    number_start: Option<f64>,
    /// Where "n : 1" ratios end on this side, by what ends them (`n_to_one_end`), when enough
    /// reads show one.
    n_end: [Option<f64>; 2],
}

/// One row as one read gives it: its place (y), its level, and the values this read says, which
/// `vote` holds against the other reads even when the row is refused: each field read, and if
/// refused, only for its place (a value where it can't be is still a reading of it). A field
/// missing, unreadable or far off says nothing (a lost decimal point mustn't outvote the right
/// value), nor a row whose place is unclear.
struct RowRead {
    y: i32,
    level: Level,
    ratio: Option<String>,
    stock: Option<u64>,
    /// Whether the ratio, and the stock, passed every check of its own (a vote for it).
    ratio_sound: bool,
    stock_sound: bool,
}

/// Where the number of a "1 : n" ratio starts, when it is a piece of its own (no colon in it):
/// that is where its first digit lies, so a digit lost in front ("19.50" read "9.50") moves it.
fn lone_number_start(pieces: &[Line], start: i32, text_height: i32) -> Option<i32> {
    let (ratio, _) = ratio_from_pieces(pieces, start, text_height)?;
    let (a, b) = ratio.split_once(" : ")?;
    if a != "1" {
        return None;
    }
    pieces.iter().rev().find(|l| digits(l.text.trim()) == b).map(|l| l.x)
}

/// Where an "n : 1" ratio ends: (what ends it, x). Rows are colon aligned, so every n ends at
/// one place, and so does every ": 1"; `.0` is whether the last piece ends with the 1 (else it
/// is the lone n). None for other ratios or a last piece that is neither.
fn n_to_one_end(pieces: &[Line], start: i32, text_height: i32) -> Option<(usize, i32)> {
    let (ratio, _) = ratio_from_pieces(pieces, start, text_height)?;
    let (a, b) = ratio.split_once(" : ")?;
    if b != "1" || a == "1" {
        return None;
    }
    let last = pieces.last()?;
    let text = digits(last.text.trim()).replace(['•', '·', ';'], ":");
    if text == a {
        Some((0, right(last)))
    } else if text.ends_with('1') && (text.contains(':') || text == "1") {
        Some((1, right(last)))
    } else {
        None
    }
}

/// The distance between a side's rows, from the rows themselves. A box's top varies a pixel or
/// two with its text ("115" and "848" read 18 px apart, their rows 20), so each read's column
/// gives one step over its whole span: first to last row, by the number of steps between them
/// (`pitch`, the heading's distance, is up to 7 % more: right for up to five steps). The median
/// of those spanning two steps or more (a read's two columns at least); None with fewer than two.
fn row_step<'a>(columns: impl Iterator<Item = &'a [Line]>, pitch: i32) -> Option<f64> {
    let mut steps: Vec<f64> = Vec::new();
    for lines in columns {
        let tops: Vec<i32> = one_per_row(lines, pitch)
            .iter()
            .filter(|row| row.iter().any(|l| l.text.chars().any(|c| c.is_ascii_digit())))
            .filter_map(|row| row.iter().map(|l| l.y).min())
            .collect();
        let (Some(first), Some(last)) = (tops.first(), tops.last()) else { continue };
        let span = (last - first) as f64 / pitch as f64;
        let n = span.round();
        if n >= 2.0 && (span - n).abs() < 0.4 {
            steps.push((last - first) as f64 / n);
        }
    }
    median(steps, 2)
}

/// The middle value (of two, their mean). None with fewer than `least` values.
fn median<T: Into<f64> + Copy>(xs: Vec<T>, least: usize) -> Option<f64> {
    let mut xs: Vec<f64> = xs.into_iter().map(Into::into).collect();
    if xs.is_empty() || xs.len() < least {
        return None;
    }
    xs.sort_by(f64::total_cmp);
    let n = xs.len();
    Some(if n % 2 == 1 { xs[n / 2] } else { (xs[n / 2 - 1] + xs[n / 2]) / 2.0 })
}

/// Where a side's lone numbers right of the colon usually start (rows are colon aligned, so all
/// start at one place): the median over every read's rows. None with fewer than three such
/// numbers (nothing to go by).
fn usual_number_start<'a>(reads: impl Iterator<Item = &'a [Line]>, start: i32, grid: &Grid) -> Option<f64> {
    median(reads.flat_map(|lines| one_per_row(lines, grid.pitch)).filter_map(|pieces| lone_number_start(&pieces, start, grid.text_height)).collect(), 3)
}

/// Where a side's "n : 1" ratios usually end, for each thing that can end them
/// (`n_to_one_end`): the median over every read's rows, None with fewer than three.
fn usual_n_end<'a>(reads: impl Iterator<Item = &'a [Line]> + Clone, start: i32, grid: &Grid) -> [Option<f64>; 2] {
    let ends: Vec<(usize, i32)> = reads.flat_map(|lines| one_per_row(lines, grid.pitch)).filter_map(|pieces| n_to_one_end(&pieces, start, grid.text_height)).collect();
    [0, 1].map(|kind| median(ends.iter().filter(|(k, _)| *k == kind).map(|(_, x)| *x).collect(), 3))
}

/// A side's levels from one read, each parsed and checked on its own, with what this read stands
/// by. A side shows at most five levels and then a total row: the row's slot (counted from `top`,
/// the side's first row, by its place) says whether it is the total row, whatever OCR made of its
/// ‹ › mark; rows below it aren't levels. Slots are `place.step` apart (the rows' own distance)
/// and a row's top lies about a fifth of one below its slot's: a row more than a third of a level
/// off that isn't placed, and two rows in one slot aren't either (the step is wrong). Each value
/// must also be where the panel puts it: a stock centred under its heading, the n of "1 : n"
/// starting where the other rows' do (a digit lost in front moves it), an "n : 1" ending where
/// the others end, and a price within `FAR` of `reference`.
fn side_levels(ratios: &[Line], stocks: &[Line], grid: &Grid, place: &SidePlace, reference: Option<f64>) -> Vec<RowRead> {
    let th = grid.text_height as f64;
    let mut levels = Vec::new();
    let mut slots: Vec<usize> = Vec::new();
    for Row { ratio: r, stock: s } in rows(ratios, stocks, grid.pitch) {
        let ratio_text = joined(&r);
        let stock_text = joined(&s);
        // No digit at all in what OCR read: the window's picture under the book, not a level.
        if !ratio_text.chars().chain(stock_text.chars()).any(|c| c.is_ascii_digit()) {
            continue;
        }
        if levels.len() == MAX_LEVELS {
            break;
        }
        let y = r.first().or(s.first()).map_or(0, |l| l.y);
        let in_slots = (y - place.top) as f64 / place.step - 0.2;
        let slot = in_slots.round();
        if slot < 0.0 || slot >= MAX_LEVELS as f64 {
            continue;
        }
        let row_refused = ((in_slots - slot).abs() > 0.35).then_some(ROW_PLACE);
        let tail = slot as usize + 1 == MAX_LEVELS;
        let ratio = if r.is_empty() { None } else { ratio_from_pieces(&r, place.start, grid.text_height) };
        let stock = parse_stock(&stock_text);
        let ratio_refused = match &ratio {
            _ if r.is_empty() => Some(RATIO_MISSING),
            None => Some(RATIO_UNREADABLE),
            Some((_, Some(mark))) if *mark != place.side => Some(WRONG_TAIL),
            Some((_, Some(_))) if !tail => Some(TAIL_NOT_LAST),
            Some((text, _)) => match price(text) {
                // A zero: no price to compare.
                None => Some(RATIO_UNREADABLE),
                Some(p) if reference.is_some_and(|q| p > q * FAR || p * FAR < q) => Some(FAR_OFF),
                Some(_) => {
                    let off = |usual: Option<f64>, x: Option<i32>| usual.zip(x).is_some_and(|(usual, x)| (x as f64 - usual).abs() * 4.0 > th);
                    let n_end = n_to_one_end(&r, place.start, grid.text_height);
                    let misplaced = off(place.number_start, lone_number_start(&r, place.start, grid.text_height))
                        || n_end.is_some_and(|(kind, x)| off(place.n_end[kind], Some(x)));
                    misplaced.then_some(RATIO_PLACE)
                }
            },
        };
        let stock_refused = if s.is_empty() {
            Some(STOCK_MISSING)
        } else if stock.is_none() {
            Some(STOCK_UNREADABLE)
        } else {
            let left = s.iter().map(|l| l.x).min().unwrap_or(0);
            let right_end = s.iter().map(right).max().unwrap_or(0);
            let off = place.stock_mid.is_some_and(|mid| ((left + right_end) as f64 / 2.0 - mid).abs() * 4.0 > th);
            off.then_some(STOCK_PLACE)
        };
        let rejected = row_refused.or(ratio_refused).or(stock_refused);
        slots.push(slot as usize);
        levels.push(RowRead {
            y,
            ratio_sound: row_refused.or(ratio_refused).is_none(),
            stock_sound: row_refused.or(stock_refused).is_none(),
            ratio: ratio.as_ref().filter(|_| row_refused.is_none() && matches!(ratio_refused, None | Some(RATIO_PLACE))).map(|(text, _)| text.clone()),
            stock: stock.filter(|_| row_refused.is_none() && matches!(stock_refused, None | Some(STOCK_PLACE))),
            level: Level {
                ratio: ratio.as_ref().map_or(ratio_text.clone(), |(text, _)| text.clone()),
                stock,
                tail,
                rejected: rejected.map(String::from),
                raw: format!("{ratio_text} | {stock_text}"),
            },
        });
    }
    for (i, r) in levels.iter_mut().enumerate() {
        if slots.iter().filter(|&&s| s == slots[i]).count() > 1 {
            *r = RowRead { ratio: None, stock: None, ratio_sound: false, stock_sound: false, level: Level { rejected: Some(ROW_PLACE.into()), ..r.level.clone() }, ..*r };
        }
    }
    levels
}

/// What the reads of one half of a row (its ratio or its stock) agree on: a value at least `needed`
/// sound reads give, while none gives another (a misplaced one counts against, never for).
fn half<T: PartialEq>(reads: impl Iterator<Item = (Option<T>, bool)>, needed: usize) -> Result<T, &'static str> {
    let given: Vec<(T, bool)> = reads.filter_map(|(v, sound)| v.map(|v| (v, sound))).collect();
    if given.iter().any(|(v, _)| *v != given[0].0) {
        return Err(DISAGREE);
    }
    if given.iter().filter(|(_, sound)| *sound).count() < needed.max(1) {
        return Err(READ_ONCE);
    }
    given.into_iter().next().map(|(v, _)| v).ok_or(READ_ONCE)
}

/// The levels several reads (enlargements) agree on. Rows are matched by place; the ratio and the
/// stock are voted on apart (`half`), as one read often sees only one of them: each is trusted when
/// at least `needed` reads give it the very same value and none gives another one, and the row when
/// both are. OCR's misreads differ from one enlargement to another; agreeing ones are rare. A
/// majority isn't enough: a misread can come back in several reads (206 read 506 in 4 of 12).
fn vote(reads: Vec<Vec<RowRead>>, pitch: i32, needed: usize) -> Vec<Level> {
    let mut all: Vec<RowRead> = reads.into_iter().flatten().collect();
    all.sort_by_key(|r| r.y);
    let mut rows: Vec<Vec<RowRead>> = Vec::new();
    for r in all {
        match rows.last_mut() {
            Some(row) if (r.y - row[0].y).abs() * 2 < pitch => row.push(r),
            _ => rows.push(vec![r]),
        }
    }
    let mut out = Vec::new();
    for row in rows {
        let ratio = half(row.iter().map(|r| (r.ratio.clone(), r.ratio_sound)), needed);
        let stock = half(row.iter().map(|r| (r.stock, r.stock_sound)), needed);
        let shown = row.iter().map(|r| &r.level).find(|l| l.rejected.is_none()).unwrap_or(&row[0].level);
        let level = match (ratio, stock) {
            _ if row.iter().any(|r| r.level.tail != shown.tail) => Level { rejected: Some(DISAGREE.into()), ..shown.clone() },
            (Ok(ratio), Ok(stock)) => Level { ratio, stock: Some(stock), rejected: None, ..shown.clone() },
            (ratio, stock) => {
                let differ = matches!(ratio, Err(DISAGREE)) || matches!(stock, Err(DISAGREE));
                let why = if differ { DISAGREE.to_string() } else { shown.rejected.clone().unwrap_or(READ_ONCE.into()) };
                Level { rejected: Some(why), ..shown.clone() }
            }
        };
        out.push(level);
    }
    out.truncate(MAX_LEVELS);
    out
}

/// A book's prices lie near the pair's market price: one more than `FAR` times above or below the
/// `reference` (GGG's hourly averages, from the scanner) is a misread. The decimal point is a
/// one-pixel dot that OCR often loses ("12.25" → "1225", 100×), sometimes on every row of a book,
/// where the book alone can't tell; a colon read as a point makes 10×.
const FAR: f64 = 3.0;

/// Which side of a ratio is the 1: "1 : n" or "n : 1" ("1 : 1" is both).
#[derive(Clone, Copy, Debug, PartialEq)]
enum Way {
    OneToN,
    NToOne,
}

fn way(ratio: &str) -> Option<Way> {
    let (a, b) = ratio.split_once(" : ")?;
    match (a == "1", b == "1") {
        (true, false) => Some(Way::OneToN),
        (false, true) => Some(Way::NToOne),
        _ => None,
    }
}

/// The game writes a ratio with its 1 on the smaller side: a pair worth more than one of what is
/// given (`reference` above 1.1) shows "1 : n" only, one worth less (below 0.9) "n : 1" only; a
/// lost lone 1 put on the wrong side shows here. Near 1 the accepted levels' majority tells (no
/// majority: none of either way is kept).
fn check_orientation(available: &mut [Level], competing: &mut [Level], reference: Option<f64>) {
    let count = |w: Way, available: &[Level], competing: &[Level]| {
        available.iter().chain(competing).filter(|l| l.rejected.is_none() && way(&l.ratio) == Some(w)).count()
    };
    let expected = match reference {
        Some(r) if r > 1.1 => Some(Way::OneToN),
        Some(r) if r < 0.9 => Some(Way::NToOne),
        _ => {
            let (one, n) = (count(Way::OneToN, available, competing), count(Way::NToOne, available, competing));
            (one != n).then_some(if one > n { Way::OneToN } else { Way::NToOne })
        }
    };
    for l in available.iter_mut().chain(competing.iter_mut()) {
        if l.rejected.is_none() && way(&l.ratio).is_some_and(|w| Some(w) != expected) {
            l.rejected = Some(ORIENTATION.into());
        }
    }
}

/// A book's prices lie close together: one more than `SPREAD_FACTOR` times above or below the
/// median of its accepted ones (both sides, three at least) is refused. It catches what the
/// market price is too far for and the order can't: a lost leading digit ("19.50 : 1" read
/// "9.50 : 1", 2.1 ×; a right-aligned n keeps its end, so its place doesn't show it either).
fn check_spread(available: &mut [Level], competing: &mut [Level]) {
    let prices: Vec<f64> = available.iter().chain(competing.iter()).filter(|l| l.rejected.is_none()).filter_map(|l| price(&l.ratio)).collect();
    let Some(mid) = median(prices, 3) else { return };
    for l in available.iter_mut().chain(competing.iter_mut()) {
        if l.rejected.is_none() && price(&l.ratio).is_some_and(|p| p > mid * SPREAD_FACTOR || p * SPREAD_FACTOR < mid) {
            l.rejected = Some(SPREAD.into());
        }
    }
}

/// See `check_spread`. The labelled books spread 1.12 × at most.
const SPREAD_FACTOR: f64 = 1.5;

/// Prices in order: Available worse (higher) down the list, Competing lower down; equal allowed.
/// A row out of order and the accepted one above it are both refused, since which one is misread
/// can't be told; the next rows are compared with the one before them. (Total rows are placed by
/// `side_levels`; they are compared like any row.)
fn check_order(levels: &mut [Level], side: Side) {
    let n = levels.len();
    let mut kept: Vec<(usize, f64)> = Vec::new();
    for i in 0..n {
        if levels[i].rejected.is_some() {
            continue;
        }
        let Some(p) = price(&levels[i].ratio) else { continue };
        let fits = match (kept.last(), side) {
            (None, _) => true,
            (Some(&(_, q)), Side::Available) => p >= q - 1e-9,
            (Some(&(_, q)), Side::Competing) => p <= q + 1e-9,
        };
        if fits {
            kept.push((i, p));
        } else {
            let (above, _) = kept.pop().expect("a price to compare with");
            levels[above].rejected = Some(OUT_OF_ORDER.into());
            levels[i].rejected = Some(OUT_OF_ORDER.into());
        }
    }
}

/// A name as `known` spells it when OCR read it in other capitals only ("perfect Orb of
/// Augmentation"); else as read. Letters themselves are never changed.
pub fn known_spelling(name: &str, known: &HashSet<String>) -> String {
    if known.contains(name) {
        return name.to_string();
    }
    let mut same = known.iter().filter(|k| k.to_lowercase() == name.to_lowercase());
    match (same.next(), same.next()) {
        (Some(k), None) => k.clone(),
        _ => name.to_string(),
    }
}

/// The book from both passes. `known`: the currency names the scanner knows; a pair not in it (an empty
/// set too) is refused.
#[cfg(test)]
pub fn assemble(a: &Anchors, grid: &Grid, c: &Columns, known: &HashSet<String>, reference: Option<f64>) -> Book {
    assemble_reads(a, grid, std::slice::from_ref(c), known, reference)
}

/// The book from several second-pass reads of the same capture (different enlargements): a row
/// counts only if two reads agree on its ratio and two on its stock (one, when there is only one
/// read), see `vote`.
/// `reference`: the pair's market price (what is given for one of what is wanted), from the
/// scanner; without it the book is refused (its prices couldn't be checked). A refused book
/// refuses every level with its reason: nothing of it is trusted.
pub fn assemble_reads(a: &Anchors, grid: &Grid, reads: &[Columns], known: &HashSet<String>, reference: Option<f64>) -> Book {
    let needed = reads.len().min(2);
    // Each read's far-off prices refused before the vote (in `side_levels`): a lost decimal point
    // in one read shouldn't outvote, or contradict, the others' right value.
    let side = |ratios: fn(&Columns) -> &[Line], stocks: fn(&Columns) -> &[Line], start: i32, top: i32, stock_mid: Option<f64>, side: Side| {
        let number_start = usual_number_start(reads.iter().map(ratios), start, grid);
        let n_end = usual_n_end(reads.iter().map(ratios), start, grid);
        let step = row_step(reads.iter().map(ratios).chain(reads.iter().map(stocks)), grid.pitch).unwrap_or(grid.pitch as f64);
        let place = SidePlace { side, start, top, step, stock_mid, number_start, n_end };
        let per_read = reads.iter().map(|c| side_levels(ratios(c), stocks(c), grid, &place, reference)).collect();
        vote(per_read, grid.pitch, needed)
    };
    let mut available = side(
        |c| &c.available_ratio,
        |c| &c.available_stock,
        grid.available_start,
        grid.available_ratio.y,
        grid.available_stock_mid,
        Side::Available,
    );
    let mut competing = side(
        |c| &c.competing_ratio,
        |c| &c.competing_stock,
        grid.competing_start,
        grid.competing_ratio.y,
        grid.competing_stock_mid,
        Side::Competing,
    );
    check_orientation(&mut available, &mut competing, reference);
    check_spread(&mut available, &mut competing);
    check_order(&mut available, Side::Available);
    check_order(&mut competing, Side::Competing);
    let want = known_spelling(a.want.as_deref().unwrap_or_default(), known);
    let have = known_spelling(a.have.as_deref().unwrap_or_default(), known);
    let count = |ls: &[Level]| ls.iter().filter(|l| l.rejected.is_none()).count();
    let best = |ls: &[Level]| ls.iter().find(|l| l.rejected.is_none() && !l.tail).and_then(|l| price(&l.ratio));
    let rejected = if want.is_empty() || have.is_empty() {
        Some(PAIR_NOT_FOUND)
    } else if !tier_fits(&want, a.want_tier) || !tier_fits(&have, a.have_tier) {
        Some(TIER_MISMATCH)
    } else if !(known.contains(&want) && known.contains(&have)) {
        Some(UNKNOWN_NAME)
    } else if reference.is_none() {
        Some(NO_REFERENCE)
    } else if count(&available) + count(&competing) == 0 {
        Some(NO_LEVEL)
    } else if matches!((best(&available), best(&competing)), (Some(x), Some(y)) if x < y - 1e-9) {
        // What can be bought now is never cheaper than what one's own side offers: misread.
        Some(CROSSED)
    } else {
        None
    };
    if let Some(reason) = rejected {
        for l in available.iter_mut().chain(competing.iter_mut()).filter(|l| l.rejected.is_none()) {
            l.rejected = Some(reason.into());
        }
    }
    Book { parser_version: PARSER_VERSION, want, have, available, competing, rejected: rejected.map(String::from) }
}

/// The two sides of the book, as the game names them with Alt held.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Side {
    /// Orders you can fill now (the other side's).
    Available,
    /// Orders on your own side.
    Competing,
}

/// OCR's usual mix-ups in a number: O → 0, l/I → 1, comma → point. Nothing else is guessed
/// (a `|` is not a one: it is as likely a stray line).
fn digits(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            'O' | 'o' => '0',
            'l' | 'I' => '1',
            ',' => '.',
            c => c,
        })
        .collect()
}

/// "12" or "12.27": digits, at most one point with digits after it, no leading zero ("0.5" is
/// fine, "012" is a misread).
fn is_number(s: &str) -> bool {
    let mut parts = s.split('.');
    let int = parts.next().unwrap_or("");
    let frac = parts.next();
    parts.next().is_none()
        && !int.is_empty()
        && (int == "0" || !int.starts_with('0'))
        && int.chars().all(|c| c.is_ascii_digit())
        && frac.is_none_or(|f| !f.is_empty() && f.chars().all(|c| c.is_ascii_digit()))
}

/// A number as the game writes it in a ratio: whole, or with exactly two decimals ("12", "12.20").
fn as_in_ratio(s: &str) -> bool {
    is_number(s) && s.split_once('.').is_none_or(|(_, frac)| frac.len() == 2)
}

/// The marks of a total row: ‹ on the Available side, › on the Competing side (and OCR's stand-ins).
const LEFT_TAIL: [char; 4] = ['‹', '<', '«', '('];
const RIGHT_TAIL: [char; 4] = ['›', '>', '»', ')'];

/// "29 563" → 29563: digits, thousands apart by a space (or what OCR makes of it: a point, a
/// comma, a narrow space). Groups after the first must be three digits. None when unsure or 0.
pub fn parse_stock(raw: &str) -> Option<u64> {
    let fixed = digits(raw.trim());
    let groups: Vec<&str> = fixed.split([' ', '.', '\u{202f}', '\u{a0}']).filter(|g| !g.is_empty()).collect();
    if groups.is_empty() || !groups.iter().all(|g| g.chars().all(|c| c.is_ascii_digit())) {
        return None;
    }
    if groups[0].starts_with('0') {
        return None;
    }
    if groups.len() > 1 && (groups[0].len() > 3 || groups[1..].iter().any(|g| g.len() != 3)) {
        return None;
    }
    groups.concat().parse::<u64>().ok().filter(|&n| n > 0)
}

/// The price a ratio stands for: what is given for one of what is wanted (b ÷ a). None when
/// either number is zero.
fn price(ratio: &str) -> Option<f64> {
    let (a, b) = ratio.split_once(" : ")?;
    let (a, b): (f64, f64) = (a.parse().ok()?, b.parse().ok()?);
    (a > 0.0 && b > 0.0).then(|| b / a)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One piece of text read as a ratio, starting a text height right of where rows start (a lone
    /// number there is right of the colon).
    fn r1(text: &str) -> Option<(String, Option<Side>)> {
        ratio_from_pieces(&[Line { text: text.into(), x: 832, y: 228, width: 60, height: 13 }], 812, 13)
    }

    #[test]
    fn ratio_as_the_game_writes_it() {
        assert_eq!(r1("1 : 12.27"), Some(("1 : 12.27".to_string(), None)));
        assert_eq!(r1("1:12"), Some(("1 : 12".to_string(), None)));
        assert_eq!(r1("15.60 : 1"), Some(("15.60 : 1".to_string(), None)));
    }

    #[test]
    fn ratio_fixes_only_digit_mixups() {
        assert_eq!(r1("1 : 12.4O"), Some(("1 : 12.40".to_string(), None)));
        assert_eq!(r1("l : l2,41"), Some(("1 : 12.41".to_string(), None)));
    }

    #[test]
    fn ratio_tail_marks() {
        assert_eq!(r1("‹ 1 : 12.44"), Some(("1 : 12.44".to_string(), Some(Side::Available))));
        assert_eq!(r1("< 1 : 12.44"), Some(("1 : 12.44".to_string(), Some(Side::Available))));
        assert_eq!(r1("› 1 : 11.90"), Some(("1 : 11.90".to_string(), Some(Side::Competing))));
    }

    #[test]
    fn ratio_rejects_what_it_cant_be_sure_of() {
        // ("12.27" alone is "1 : 12.27" here: a number right of where rows start, see a_ratio_from_its_pieces.)
        for bad in ["1 : 12..4", "1 : ", "1 : 12.4.1", "1 : 1a", "1 : 12.4", "1 : 12.405"] {
            assert_eq!(r1(bad), None, "{bad}");
        }
        // A semicolon is OCR's colon: refused only for its one decimal.
        assert_eq!(r1("1 ; 12.40"), Some(("1 : 12.40".to_string(), None)));
        assert_eq!(r1("1 ; 12.4"), None);
    }

    #[test]
    fn stock_with_thousands() {
        assert_eq!(parse_stock("22"), Some(22));
        assert_eq!(parse_stock("29 563"), Some(29563));
        assert_eq!(parse_stock("2 261"), Some(2261));
        assert_eq!(parse_stock("29.563"), Some(29563));
        assert_eq!(parse_stock("29,563"), Some(29563));
        assert_eq!(parse_stock("4O8"), Some(408));
        assert_eq!(parse_stock("90\u{202f}758"), Some(90758));
    }

    #[test]
    fn stock_rejects_odd_groups() {
        for bad in ["2 2", "29 56", "", "abc", "0", "1234 567"] {
            assert_eq!(parse_stock(bad), None, "{bad}");
        }
    }

    #[test]
    fn leading_zeros_are_misreads() {
        assert_eq!(r1("1 : 0.50"), Some(("1 : 0.50".to_string(), None)));
        for bad in ["1 : 012.27", "01 : 12", "1 : 00.50"] {
            assert_eq!(r1(bad), None, "{bad}");
        }
        for bad in ["012", "05", "0 123"] {
            assert_eq!(parse_stock(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_pipe_is_not_a_one() {
        assert_eq!(r1("| : 12"), None);
        assert_eq!(r1("1 : 1|"), None);
        assert_eq!(parse_stock("1|2"), None);
    }

    #[test]
    fn a_zero_has_no_price() {
        assert_eq!(price("0 : 5"), None);
        assert_eq!(price("1 : 0"), None);
        assert_eq!(price("1 : 0.0"), None);
        assert_eq!(price("2 : 5"), Some(2.5));
    }

    #[test]
    fn odd_input_never_panics() {
        for odd in ["‹", "€ 1 : 2", "ä", "›››", ""] {
            assert_eq!(r1(odd), None, "{odd}");
            assert_eq!(parse_stock(odd), None, "{odd}");
        }
    }

    fn line(text: &str, x: i32, y: i32, width: i32, height: i32) -> Line {
        Line { text: text.into(), x, y, width, height }
    }

    /// The first OCR pass on the 21.12. capture (Chaos Orb ← Exalted Orb, Alt held).
    fn alt_view() -> Vec<Line> {
        vec![
            line("CURRENCY EXCHANGE", 764, 142, 204, 18),
            line("AVAILABLE TRADES", 805, 187, 147, 14),
            line("I Want", 613, 202, 57, 14),
            line("I Have", 1066, 202, 63, 14),
            line("Ratio", 812, 209, 39, 13),
            line("Stock", 892, 209, 39, 13),
            line("Chaos Orb", 581, 240, 68, 14),
            line("11", 757, 241, 10, 12),
            line("Exalted Orb", 1032, 240, 75, 14),
            line("0/10", 1168, 323, 22, 11),
            line("COMPETING TRADES", 798, 363, 161, 14),
            line("Ratio Stock", 812, 385, 119, 13),
        ]
    }

    #[test]
    fn anchors_of_the_alt_view() {
        let a = find_anchors(&alt_view()).unwrap();
        assert_eq!(a.available.y, 187);
        assert_eq!(a.competing.y, 363);
        assert_eq!(a.available_columns, Area { x: 812, y: 209, width: 119, height: 13 });
        assert_eq!(a.competing_columns, Area { x: 812, y: 385, width: 119, height: 13 });
        // The Stock word's middle: its own box (892 + 39 / 2), or, joined with Ratio, its end
        // less 1.45 text heights (931 − 18.85).
        assert_eq!(a.available_stock_mid, Some(911.5));
        assert!((a.competing_stock_mid.unwrap() - 912.15).abs() < 1e-9);
        let g = grid(&a);
        assert_eq!((g.available_stock_mid, g.competing_stock_mid), (a.available_stock_mid, a.competing_stock_mid));
        assert_eq!(a.want.as_deref(), Some("Chaos Orb"));
        assert_eq!(a.have.as_deref(), Some("Exalted Orb"));
    }

    #[test]
    fn hover_view_is_one_side_only() {
        let hover = vec![line("MARKET RATIO", 830, 92, 120, 14), line("1 : 12.40", 840, 112, 60, 13), line("Ratio", 812, 135, 39, 13), line("Stock", 892, 135, 39, 13)];
        assert_eq!(find_anchors(&hover).err(), Some(HOVER_ONLY));
    }

    #[test]
    fn no_exchange_on_screen() {
        assert_eq!(find_anchors(&[line("Shrine Hideout", 1596, 80, 124, 16)]).err(), Some(NOT_FOUND));
    }

    #[test]
    fn headings_without_columns() {
        let lines: Vec<Line> = alt_view().into_iter().filter(|l| !l.text.contains("Ratio") && !l.text.contains("Stock")).collect();
        assert_eq!(find_anchors(&lines).err(), Some(COLUMNS_NOT_FOUND));
    }

    #[test]
    fn competing_heading_must_be_below_the_available_columns() {
        let lines: Vec<Line> = alt_view().into_iter().map(|l| if l.text == "COMPETING TRADES" { Line { y: 210, ..l } } else { l }).collect();
        assert_eq!(find_anchors(&lines).err(), Some(NOT_FOUND));
    }

    #[test]
    fn pair_names_missing_are_none() {
        let lines: Vec<Line> = alt_view().into_iter().filter(|l| !l.text.starts_with("I ")).collect();
        let a = find_anchors(&lines).unwrap();
        assert_eq!((a.want, a.have), (None, None));
    }

    #[test]
    fn grid_of_the_alt_view() {
        let g = grid(&find_anchors(&alt_view()).unwrap());
        assert_eq!(g.pitch, 22);
        assert_eq!(g.text_height, 13);
        // Panel from the heading's left less a heading height (805 − 14) to its right plus one
        // (952 + 14); split in the middle of "Ratio … Stock" (812 + 119 / 2).
        assert_eq!(g.available_ratio, Area { x: 791, y: 222, width: 80, height: 141 });
        assert_eq!(g.available_stock, Area { x: 871, y: 222, width: 95, height: 141 });
        // Competing: under its columns, six and a half levels.
        assert_eq!(g.competing_ratio, Area { x: 791, y: 398, width: 80, height: 143 });
        assert_eq!(g.competing_stock, Area { x: 871, y: 398, width: 95, height: 143 });
    }

    #[test]
    fn grid_follows_a_smaller_window() {
        // The same panel at 70 %: the grid shrinks with it, no fixed pixels.
        let small: Vec<Line> = alt_view()
            .into_iter()
            .map(|l| Line { x: l.x * 7 / 10, y: l.y * 7 / 10, width: l.width * 7 / 10, height: l.height * 7 / 10, ..l })
            .collect();
        let g = grid(&find_anchors(&small).unwrap());
        assert_eq!(g.pitch, 16); // 209·7/10 = 146 and 187·7/10 = 130, each rounded down
        assert_eq!(g.text_height, 9);
        // Scaled landmarks: heading (563, 130, 102 × 9), columns (568, 146, 83 × 9), Competing
        // heading at y 254. Left 563 − 9, split 568 + 83 / 2, from 146 + 9 down to 254.
        assert_eq!(g.available_ratio, Area { x: 554, y: 155, width: 55, height: 99 });
        assert!(g.available_ratio.y < g.competing_ratio.y);
    }

    #[test]
    fn enlargement_brings_digits_to_about_40_px() {
        assert_eq!(scale_for(13), 3);
        assert_eq!(scale_for(9), 4);
        assert_eq!(scale_for(30), 2);
        assert_eq!(scale_for(3), 8);
    }

    /// A stock as the panel shows it: centred under the Stock word (911.5), 8 px a character.
    fn stock(text: &str, y: i32) -> Line {
        let width = 8 * text.chars().count() as i32;
        line(text, 912 - width / 2, y, width, 13)
    }

    /// The second pass on the 21.12. capture: each column's lines (image pixels).
    fn columns() -> Columns {
        let col = |x: i32, rows: &[(&str, i32)]| rows.iter().map(|(t, y)| line(t, x, *y, 60, 13)).collect::<Vec<_>>();
        let stocks = |rows: &[(&str, i32)]| rows.iter().map(|(t, y)| stock(t, *y)).collect::<Vec<_>>();
        Columns {
            available_ratio: col(806, &[("1 : 12.27", 228), ("1 : 12.39", 249), ("1 : 12.40", 269), ("1 : 12.41", 290), ("1 : 12.44", 311), ("‹ 1 : 12.44", 332)]),
            available_stock: stocks(&[("22", 228), ("100", 249), ("635", 269), ("22", 290), ("18", 311), ("29 563", 332)]),
            competing_ratio: col(806, &[("1 : 12", 405), ("1 : 11.93", 425), ("1 : 11.93", 446), ("1 : 11.91", 467), ("1 : 11.90", 487), ("› 1 : 11.90", 508)]),
            competing_stock: stocks(&[("408", 405), ("167", 425), ("489", 446), ("131", 467), ("2 261", 487), ("90 758", 508)]),
        }
    }

    fn known() -> HashSet<String> {
        ["Chaos Orb", "Exalted Orb"].map(String::from).into()
    }

    fn read(c: &Columns, known: &HashSet<String>) -> Book {
        let a = find_anchors(&alt_view()).unwrap();
        assemble(&a, &grid(&a), c, known, Some(12.0))
    }

    fn accepted(levels: &[Level]) -> Vec<(&str, Option<u64>, bool)> {
        levels.iter().filter(|l| l.rejected.is_none()).map(|l| (l.ratio.as_str(), l.stock, l.tail)).collect()
    }

    #[test]
    fn the_whole_book() {
        let b = read(&columns(), &known());
        assert_eq!(b.rejected, None);
        assert_eq!((b.want.as_str(), b.have.as_str()), ("Chaos Orb", "Exalted Orb"));
        assert_eq!(
            accepted(&b.available),
            vec![("1 : 12.27", Some(22), false), ("1 : 12.39", Some(100), false), ("1 : 12.40", Some(635), false), ("1 : 12.41", Some(22), false), ("1 : 12.44", Some(18), false), ("1 : 12.44", Some(29563), true)]
        );
        assert_eq!(accepted(&b.competing).len(), 6);
        assert_eq!(b.competing[0].ratio, "1 : 12");
        assert_eq!(b.competing[5], Level { ratio: "1 : 11.90".into(), stock: Some(90758), tail: true, rejected: None, raw: "› 1 : 11.90 | 90 758".into() });
        assert_eq!(b.parser_version, PARSER_VERSION);
    }

    #[test]
    fn an_unreadable_row_is_struck_out_only() {
        let mut c = columns();
        c.available_ratio[2].text = "1 : 12.4.0".into();
        let b = read(&c, &known());
        assert_eq!(b.rejected, None);
        assert_eq!(b.available[2].rejected.as_deref(), Some(RATIO_UNREADABLE));
        assert_eq!(b.available[2].raw, "1 : 12.4.0 | 635");
        assert_eq!(accepted(&b.available).len(), 5);
    }

    #[test]
    fn out_of_order_rejects_both_rows_it_cant_tell_apart() {
        let mut c = columns();
        c.available_ratio[1].text = "1 : 13.39".into(); // 12.39 misread
        let b = read(&c, &known());
        assert_eq!(b.available[1].rejected.as_deref(), Some(OUT_OF_ORDER));
        assert_eq!(b.available[2].rejected.as_deref(), Some(OUT_OF_ORDER));
        assert_eq!(b.available[3].rejected, None);
        assert!(accepted(&b.available).iter().all(|(r, _, _)| *r != "1 : 13.39"));
    }

    #[test]
    fn a_book_without_a_market_price_is_refused() {
        let a = find_anchors(&alt_view()).unwrap();
        assert_eq!(assemble(&a, &grid(&a), &columns(), &known(), None).rejected.as_deref(), Some(NO_REFERENCE));
    }

    #[test]
    fn decimal_points_lost_on_every_row_are_caught_by_the_market_price() {
        // The whole Available side without its points: in order, so only the price tells.
        let mut c = columns();
        for (l, t) in c.available_ratio.iter_mut().zip(["1 : 1227", "1 : 1239", "1 : 1240", "1 : 1241", "1 : 1244", "‹ 1 : 1244"]) {
            l.text = t.into();
        }
        let b = read(&c, &known());
        assert!(b.available.iter().all(|l| l.rejected.as_deref() == Some(FAR_OFF)));
        assert_eq!(accepted(&b.competing).len(), 6);
    }

    #[test]
    fn a_price_far_from_the_book_is_a_misread() {
        // Decimal points lost at the end of a side, where the order can't catch them
        // ("12.44" → "1244"), and a colon read as a point at the top ("1 : 12" → "1.12").
        let mut c = columns();
        c.available_ratio[4].text = "1 : 1244".into();
        c.available_ratio[5].text = "‹ 1 : 1244".into();
        c.competing_ratio[0].text = "1.12 :".into();
        let b = read(&c, &known());
        assert_eq!(b.rejected, None);
        assert_eq!(b.available[4].rejected.as_deref(), Some(FAR_OFF));
        assert_eq!(b.available[5].rejected.as_deref(), Some(FAR_OFF));
        assert_eq!(b.competing[0].rejected.as_deref(), Some(FAR_OFF));
        // Their neighbours still read.
        assert_eq!(accepted(&b.available).len(), 4);
        assert_eq!(accepted(&b.competing).len(), 5);
    }

    #[test]
    fn total_rows_last_and_on_their_own_side() {
        let mut c = columns();
        c.available_ratio[1].text = "‹ 1 : 12.39".into();
        c.competing_ratio[5].text = "‹ 1 : 11.90".into();
        let b = read(&c, &known());
        assert_eq!(b.available[1].rejected.as_deref(), Some(TAIL_NOT_LAST));
        assert_eq!(b.competing[5].rejected.as_deref(), Some(WRONG_TAIL));
    }

    #[test]
    fn missing_halves_of_a_row() {
        let mut c = columns();
        c.available_stock.remove(0);
        c.competing_ratio.remove(1);
        let b = read(&c, &known());
        assert_eq!(b.available[0].rejected.as_deref(), Some(STOCK_MISSING));
        assert_eq!(b.competing[1].rejected.as_deref(), Some(RATIO_MISSING));
    }

    #[test]
    fn the_windows_picture_below_is_not_a_level() {
        let mut c = columns();
        c.competing_ratio.push(line("Faustus", 806, 535, 50, 13));
        assert_eq!(read(&c, &known()).competing.len(), 6);
    }

    #[test]
    fn rows_below_the_total_row_are_not_levels() {
        let mut c = columns();
        c.competing_ratio.push(line("1 : 11.50", 806, 529, 60, 13));
        c.competing_stock.push(line("5", 889, 529, 60, 13));
        assert_eq!(read(&c, &known()).competing.len(), 6);
    }

    #[test]
    fn crossed_sides_reject_the_book() {
        let mut c = columns();
        c.competing_ratio[0].text = "1 : 12.50".into(); // above the best Available (12.27)
        assert_eq!(read(&c, &known()).rejected.as_deref(), Some(CROSSED));
    }

    #[test]
    fn pair_must_be_read_and_known() {
        // Neither label read: no pair (one label is enough, see the_wanted_name_beside…).
        let lines: Vec<Line> = alt_view().into_iter().filter(|l| !l.text.starts_with("I ")).collect();
        let a = find_anchors(&lines).unwrap();
        assert_eq!(assemble(&a, &grid(&a), &columns(), &known(), Some(12.0)).rejected.as_deref(), Some(PAIR_NOT_FOUND));
        assert_eq!(read(&columns(), &known()).rejected, None);
        let only_chaos: HashSet<String> = ["Chaos Orb"].map(String::from).into();
        assert_eq!(read(&columns(), &only_chaos).rejected.as_deref(), Some(UNKNOWN_NAME));
    }

    #[test]
    fn an_empty_known_set_checks_nothing_off() {
        // The pair read, but no name known (the scanner never ran): refused, not let through.
        assert_eq!(read(&columns(), &HashSet::new()).rejected.as_deref(), Some(UNKNOWN_NAME));
    }

    #[test]
    fn a_refused_book_trusts_none_of_its_levels() {
        let only_chaos: HashSet<String> = ["Chaos Orb"].map(String::from).into();
        let b = read(&columns(), &only_chaos);
        assert!(b.available.iter().chain(&b.competing).all(|l| l.rejected.as_deref() == Some(UNKNOWN_NAME)));
        let a = find_anchors(&alt_view()).unwrap();
        let b = assemble(&a, &grid(&a), &columns(), &known(), None);
        assert!(b.available.iter().chain(&b.competing).all(|l| l.rejected.as_deref() == Some(NO_REFERENCE)));
        // A row refused for its own reason keeps it.
        let mut c = columns();
        c.available_ratio[2].text = "1 : 12.4.0".into();
        let b = read(&c, &only_chaos);
        assert_eq!(b.available[2].rejected.as_deref(), Some(RATIO_UNREADABLE));
        assert_eq!(b.available[3].rejected.as_deref(), Some(UNKNOWN_NAME));
    }

    #[test]
    fn a_zero_ratio_row_is_struck_out() {
        let mut c = columns();
        c.available_ratio[2].text = "0 : 5".into();
        c.available_ratio[3].text = "1 : 0".into();
        let b = read(&c, &known());
        assert_eq!(b.available[2].rejected.as_deref(), Some(RATIO_UNREADABLE));
        assert_eq!(b.available[3].rejected.as_deref(), Some(RATIO_UNREADABLE));
        assert_eq!(accepted(&b.available).len(), 4);
    }

    #[test]
    fn the_sixth_row_is_the_total_row_whatever_its_mark() {
        let mut c = columns();
        c.available_ratio[5].text = "1 : 12.44".into(); // the ‹ lost
        let b = read(&c, &known());
        assert_eq!(b.available[5].rejected, None);
        assert!(b.available[5].tail);
        assert!(!b.available[4].tail);
    }

    #[test]
    fn a_row_missed_whole_leaves_the_total_row_in_its_slot() {
        // The fourth level missed in both columns, and the total row's mark lost: by its place
        // it is still the total row, not a fifth level (its stock is the sum of the rest).
        let mut c = columns();
        c.available_ratio.remove(3);
        c.available_stock.remove(3);
        c.available_ratio[4].text = "1 : 12.44".into();
        let b = read(&c, &known());
        assert_eq!(b.available.len(), 5);
        assert!(b.available[4].tail);
        assert_eq!(b.available[4].stock, Some(29563));
        assert!(!b.available[3].tail);
    }

    #[test]
    fn a_row_in_pieces_is_joined() {
        let mut c = columns();
        // "1 : 12.39 | 100" read as "1", "12.39" and "1", "00": no colon, a stock in two groups.
        c.available_ratio[1] = line("1", 818, 249, 4, 13);
        c.available_ratio.push(line("12.39", 838, 249, 32, 13));
        c.competing_stock[4] = line("2", 895, 487, 8, 13);
        c.competing_stock.push(line("261", 905, 487, 24, 13));
        let b = read(&c, &known());
        assert_eq!(b.available[1].ratio, "1 : 12.39");
        assert_eq!(b.available[1].rejected, None);
        assert_eq!(b.competing[4].stock, Some(2261));
        assert_eq!(b.competing[4].rejected, None);
    }

    #[test]
    fn a_row_read_whole_is_split_by_its_ratio() {
        let s = split_row;
        assert_eq!(s("1 : 12.20 5"), Some(("1 : 12.20".into(), "5".into())));
        assert_eq!(s("1 12.20 5"), Some(("1 : 12.20".into(), "5".into())));
        assert_eq!(s("1 • 12 1 136"), Some(("1 : 12".into(), "1 136".into())));
        assert_eq!(s("‹ 1 : 12.25 29 688"), Some(("‹1 : 12.25".into(), "29 688".into())));
        assert_eq!(s(": 11.50 886"), Some(("1 : 11.50".into(), "886".into())));
        assert_eq!(s("15.60 1 120"), Some(("15.60 : 1".into(), "120".into())));
        // Without a 1 where it must be, or without a stock: not split.
        assert_eq!(s("12.20 5"), None);
        assert_eq!(s("12 5 40"), None);
        assert_eq!(s("1 : 12.20"), None);
        assert_eq!(s(""), None);
        // Whole rows as columns: pieces by their side of the split (871), a piece across it split,
        // each half at the row's place, then parsed as usual (one that can't be split is ratio:
        // the picture's "Faustus x" there has no digit, so it is no level).
        let rows = vec![
            line("1 12.27 22", 806, 228, 120, 13),
            line("1", 817, 249, 4, 13),
            line("12.39", 837, 249, 30, 13),
            line("100", 900, 249, 25, 13),
            line("‹ 1 : 12.44 29 563", 798, 332, 130, 13),
            line("Faustus x", 806, 300, 90, 13),
        ];
        let c = columns_from_rows(&rows, &[], 871);
        assert_eq!(c.available_ratio.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["1 : 12.27", "1", "12.39", "‹1 : 12.44", "Faustus x"]);
        assert_eq!(c.available_stock.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["22", "100", "29 563"]);
        assert_eq!(c.available_ratio[3].y, 332);
    }

    #[test]
    fn a_wide_ratio_across_the_split_is_ratio() {
        // "1 : 10.90" ends 5 px past the split (871): no stock in it to split off: a ratio. So is
        // one reaching further that can't be split (refused there: it isn't a ratio either).
        let rows = vec![line("1 : 10.90", 812, 228, 64, 13), line("1", 818, 249, 4, 13), line("10.90", 838, 249, 38, 13), line("10.90 5", 838, 269, 60, 13)];
        let c = columns_from_rows(&rows, &[], 871);
        assert_eq!(c.available_ratio.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["1 : 10.90", "1", "10.90", "10.90 5"]);
        assert!(c.available_stock.is_empty());
        assert_eq!(ratio_from_pieces(&c.available_ratio[1..3], 812, 13), Some(("1 : 10.90".into(), None)));
    }

    #[test]
    fn a_split_rows_stock_is_refused_by_its_place() {
        // Split off a whole-row piece, the stock keeps the row's box: not where stocks are.
        let mut c = columns();
        let whole = columns_from_rows(&[line("1 : 12.27 22", 806, 228, 110, 13)], &[], 871);
        c.available_ratio[0] = whole.available_ratio[0].clone();
        c.available_stock[0] = whole.available_stock[0].clone();
        let b = read(&c, &known());
        assert_eq!(b.available[0].rejected.as_deref(), Some(STOCK_PLACE));
    }

    #[test]
    fn a_stock_off_its_heading_lost_a_digit() {
        // "1 136" centred under Stock, read "136": the box moved right of the middle.
        let mut c = columns();
        c.available_stock[1] = line("1 136", 892, 249, 40, 13);
        assert_eq!(read(&c, &known()).available[1].rejected, None);
        c.available_stock[1] = line("136", 908, 249, 24, 13);
        let b = read(&c, &known());
        assert_eq!(b.available[1].stock, Some(136));
        assert_eq!(b.available[1].rejected.as_deref(), Some(STOCK_PLACE));
        // Within a quarter text height (3.25 px) of the middle (911.5): fine; past it, not.
        c.available_stock[1] = line("100", 902, 249, 24, 13); // 914
        assert_eq!(read(&c, &known()).available[1].rejected, None);
        c.available_stock[1] = line("100", 903, 249, 24, 13); // 915
        assert_eq!(read(&c, &known()).available[1].rejected.as_deref(), Some(STOCK_PLACE));
    }

    /// A side of ratios in pieces, as OCR often gives them: the lone 1 (818) and the number (838).
    fn in_pieces(rows: &[(&str, i32)]) -> Vec<Line> {
        rows.iter().flat_map(|(n, y)| [line("1", 818, *y, 4, 13), line(n, 838, *y, 32, 13)]).collect()
    }

    #[test]
    fn a_ratio_number_off_the_others_start_lost_a_digit() {
        // "1 : 19.50" read as "1" and "9.50": the 9 starts where the others' second digit does.
        // Refused by its place alone: in order, near the market price (14); without this check
        // it would refuse the whole book as crossed (and the book's spread would refuse it).
        let ys = [228, 249, 269];
        let mut c = Columns {
            available_ratio: in_pieces(&[("19.50", ys[0]), ("19.60", ys[1]), ("19.70", ys[2])]),
            available_stock: ys.iter().map(|y| stock("5", *y)).collect(),
            competing_ratio: in_pieces(&[("19.40", 405), ("19.30", 425), ("19.20", 446)]),
            competing_stock: [405, 425, 446].iter().map(|y| stock("5", *y)).collect(),
        };
        let a = find_anchors(&alt_view()).unwrap();
        let g = grid(&a);
        let b = assemble(&a, &g, &c, &known(), Some(14.0));
        assert_eq!(accepted(&b.available).len(), 3);
        c.available_ratio[1] = line("9.50", 846, ys[0], 24, 13);
        let b = assemble(&a, &g, &c, &known(), Some(14.0));
        assert_eq!(b.available[0].ratio, "1 : 9.50");
        assert_eq!(b.available[0].rejected.as_deref(), Some(RATIO_PLACE));
        assert_eq!((b.rejected.as_deref(), accepted(&b.available).len()), (None, 2));
        // The number alone (its 1 lost too) is checked the same way.
        c.available_ratio.remove(0);
        assert_eq!(assemble(&a, &g, &c, &known(), Some(14.0)).available[0].rejected.as_deref(), Some(RATIO_PLACE));
    }

    /// An "n : 1" ratio as the panel shows it: colon aligned, so every one ends at 866 whatever
    /// the width of its n (6 px a character; the "Ratio" word at 812).
    fn n_to_one(n: &str, y: i32) -> Line {
        let text = format!("{n} : 1");
        let width = 6 * text.len() as i32;
        line(&text, 866 - width, y, width, 13)
    }

    fn n_to_one_book(available: &[&str]) -> Columns {
        let rows = |ns: &[&str], top: i32| -> (Vec<Line>, Vec<Line>) {
            let ys = ns.iter().enumerate().map(|(i, _)| top + 6 + 21 * i as i32);
            (ns.iter().zip(ys.clone()).map(|(n, y)| n_to_one(n, y)).collect(), ys.map(|y| stock("5", y)).collect())
        };
        let (available_ratio, available_stock) = rows(available, 222);
        let (competing_ratio, competing_stock) = rows(&["20.00", "20.10", "20.20"], 398);
        Columns { available_ratio, available_stock, competing_ratio, competing_stock }
    }

    #[test]
    fn an_n_to_one_number_lost_in_front_is_out_of_the_book() {
        // "19.50 : 1" read as "9.50 : 1" (every read): the n is right aligned, so its end stays
        // where the others' end; in order (Available's price rises down), 2.07 × the market
        // price: only the book's other prices show it.
        let a = find_anchors(&alt_view()).unwrap();
        let g = grid(&a);
        let reference = Some(1.0 / 19.7);
        let ok = assemble(&a, &g, &n_to_one_book(&["19.80", "19.70", "19.60", "19.50"]), &known(), reference);
        assert_eq!((ok.rejected.as_deref(), accepted(&ok.available).len()), (None, 4));
        assert_eq!(ok.available[0].ratio, "19.80 : 1");
        let b = assemble(&a, &g, &n_to_one_book(&["19.80", "19.70", "19.60", "9.50"]), &known(), reference);
        assert_eq!(b.available[3].ratio, "9.50 : 1");
        assert_eq!(b.available[3].rejected.as_deref(), Some(SPREAD));
        assert_eq!(accepted(&b.available).len(), 3);
    }

    #[test]
    fn an_n_to_one_number_ends_where_the_others_end() {
        // Colon aligned: an n ending elsewhere than the side's usual end isn't where it is drawn.
        let a = find_anchors(&alt_view()).unwrap();
        let g = grid(&a);
        let mut c = n_to_one_book(&["19.80", "19.70", "19.60", "19.50"]);
        c.available_ratio[3].x += 5;
        let b = assemble(&a, &g, &c, &known(), Some(1.0 / 19.7));
        assert_eq!(b.available[3].rejected.as_deref(), Some(RATIO_PLACE));
        assert_eq!(accepted(&b.available).len(), 3);
    }

    #[test]
    fn the_usual_number_start_needs_three_numbers() {
        let a = find_anchors(&alt_view()).unwrap();
        let g = grid(&a);
        let two = in_pieces(&[("12.20", 228), ("12.30", 249)]);
        assert_eq!(usual_number_start([two.as_slice()].into_iter(), 812, &g), None);
        // Over reads: 838, 838 and 841 → 838; colon pieces and n : 1 ratios don't count.
        let mut other = in_pieces(&[("12.20", 228)]);
        other[1].x = 841;
        other.push(line("1 : 12.30", 806, 249, 60, 13));
        other.push(line("15.60", 812, 269, 32, 13));
        assert_eq!(usual_number_start([two.as_slice(), other.as_slice()].into_iter(), 812, &g), Some(838.0));
    }

    #[test]
    fn a_ratio_from_its_pieces() {
        let p = |pieces: &[(&str, i32)]| -> Vec<Line> { pieces.iter().map(|(t, x)| line(t, *x, 228, 30, 13)).collect() };
        let r = |pieces: &[(&str, i32)]| ratio_from_pieces(&p(pieces), 812, 13);
        assert_eq!(r(&[("1", 818), ("12.20", 838)]), Some(("1 : 12.20".into(), None)));
        assert_eq!(r(&[("1 : 12.20", 818)]), Some(("1 : 12.20".into(), None)));
        // The lone 1 lost: right of the colon by where it starts, or by the colon read.
        assert_eq!(r(&[("11.85", 838)]), Some(("1 : 11.85".into(), None)));
        assert_eq!(r(&[(": 11.85", 830)]), Some(("1 : 11.85".into(), None)));
        // Starting where rows start: left of the colon.
        assert_eq!(r(&[("15.60", 814)]), Some(("15.60 : 1".into(), None)));
        assert_eq!(r(&[("15.60 :", 814)]), Some(("15.60 : 1".into(), None)));
        // In between: not read.
        assert_eq!(r(&[("11.85", 821)]), None);
        // A total row: its mark ("(" is how OCR often reads ‹).
        assert_eq!(r(&[("(1", 809), ("12.21", 839)]), Some(("1 : 12.21".into(), Some(Side::Available))));
        assert_eq!(r(&[("> 1 : 11.44", 809)]), Some(("1 : 11.44".into(), Some(Side::Competing))));
        // One side is always 1.
        assert_eq!(r(&[("12", 818), ("5", 838)]), None);
        assert_eq!(r(&[("12 : 5", 818)]), None);
        assert_eq!(r(&[("1", 818), ("1", 838)]), Some(("1 : 1".into(), None)));
        // Only the 1, or nothing that is a number.
        assert_eq!(r(&[("1", 818)]), None);
        assert_eq!(r(&[("1", 818), ("12.2.0", 838)]), None);
        assert_eq!(r(&[("1", 818), ("12.20", 838), ("5", 860)]), None);
        // A total row's mark read as a stroke or a 1, left of where rows start, is never the
        // ratio's 1 ("15.60 : 1" with its 1 lost would read "1 : 15.60").
        for mark in ["I", "l", "|"] {
            assert_eq!(r(&[(mark, 806), ("15.60", 816)]), None, "{mark}");
            assert_eq!(r(&[(mark, 806), ("12.21", 838)]), None, "{mark}");
        }
        assert_eq!(r(&[("1", 806), ("15.60", 816)]), None);
        // The lone 1 where it is drawn (at or just right of the Ratio word) still is one.
        assert_eq!(r(&[("1", 811), ("12.20", 838)]), Some(("1 : 12.20".into(), None)));
        assert_eq!(r(&[("l", 815), ("12.20", 838)]), Some(("1 : 12.20".into(), None)));
    }

    #[test]
    fn the_wanted_name_beside_the_other_when_its_label_is_missed() {
        let lines: Vec<Line> = alt_view().into_iter().filter(|l| l.text != "I Want").collect();
        let a = find_anchors(&lines).unwrap();
        assert_eq!(a.want.as_deref(), Some("Chaos Orb"));
        assert_eq!(a.have.as_deref(), Some("Exalted Orb"));
        let lines: Vec<Line> = alt_view().into_iter().filter(|l| l.text != "I Have").collect();
        let a = find_anchors(&lines).unwrap();
        assert_eq!((a.want.as_deref(), a.have.as_deref()), (Some("Chaos Orb"), Some("Exalted Orb")));
    }

    #[test]
    fn picture_text_with_ocr_lookalike_digits_is_not_a_level() {
        let mut c = columns();
        c.competing_ratio.truncate(3);
        c.competing_stock.truncate(3);
        c.competing_ratio.push(line("Doryani", 806, 535, 50, 13));
        assert_eq!(read(&c, &known()).competing.len(), 3);
    }

    #[test]
    fn nothing_read_rejects_the_book() {
        let empty = Columns { available_ratio: vec![], available_stock: vec![], competing_ratio: vec![], competing_stock: vec![] };
        assert_eq!(read(&empty, &known()).rejected.as_deref(), Some(NO_LEVEL));
    }

    #[test]
    fn the_other_name_is_beside_the_one_under_its_label() {
        // The same name elsewhere in the window (a stash tab, listed first) with another name
        // beside it: the pair's other name is beside the one under the label.
        let mut lines: Vec<Line> = alt_view().into_iter().filter(|l| l.text != "I Want").collect();
        lines.insert(0, line("Divine Orb", 560, 600, 70, 14));
        lines.insert(0, line("Exalted Orb", 1030, 600, 75, 14));
        let a = find_anchors(&lines).unwrap();
        assert_eq!((a.want.as_deref(), a.have.as_deref()), (Some("Chaos Orb"), Some("Exalted Orb")));
    }

    #[test]
    fn a_row_between_two_slots_is_not_placed() {
        // Rows lie about a fifth of a level below their slot (228 is slot 0 from 222). One
        // half way between two slots can't be told a total row or not: refused.
        let mut c = columns();
        c.available_ratio.remove(2);
        c.available_stock.remove(2);
        c.available_ratio[1].y = 259; // (259 − 222) / 20.8 − 0.2 = 1.58
        c.available_stock[1].y = 259;
        let b = read(&c, &known());
        assert_eq!(b.available[1].rejected.as_deref(), Some(ROW_PLACE));
        assert_eq!(b.available[0].rejected, None);
        // The total row drawn high: unclear. The rows' own step (first to last row: 94 px, four
        // steps by the heading's 22) is 23.5, by which it shares slot 4 with the row above. A
        // little high (101 px, five steps of 20.2) it still is the total row.
        let mut c = columns();
        c.available_ratio[5].y = 322;
        c.available_stock[5].y = 322;
        let b = read(&c, &known());
        assert_eq!(b.available[5].rejected.as_deref(), Some(ROW_PLACE));
        c.available_ratio[5].y = 329; // (329 − 222) / 20.2 − 0.2 = 5.10
        c.available_stock[5].y = 329;
        let b = read(&c, &known());
        assert_eq!((b.available[5].rejected.as_deref(), b.available[5].tail), (None, true));
    }

    fn level(ratio: &str) -> Level {
        Level { ratio: ratio.into(), stock: Some(5), tail: false, rejected: None, raw: String::new() }
    }

    fn reasons(levels: &[Level]) -> Vec<Option<&str>> {
        levels.iter().map(|l| l.rejected.as_deref()).collect()
    }

    #[test]
    fn ratios_the_way_round_the_pairs_price_says() {
        // Worth more than one: "1 : n" only ("1 : 1" either way).
        let mut a = vec![level("1 : 1.50"), level("1.40 : 1"), level("1 : 1")];
        let mut c = vec![level("1 : 1.45")];
        check_orientation(&mut a, &mut c, Some(1.5));
        assert_eq!(reasons(&a), [None, Some(ORIENTATION), None]);
        assert_eq!(reasons(&c), [None]);
        // Worth less: "n : 1" only.
        let mut a = vec![level("1.50 : 1"), level("1 : 1.40")];
        check_orientation(&mut a, &mut [], Some(0.7));
        assert_eq!(reasons(&a), [None, Some(ORIENTATION)]);
        // Near 1: the majority of both sides' accepted levels; without one, neither way.
        let mut a = vec![level("1 : 1.02"), level("1.01 : 1")];
        let mut c = vec![level("1 : 1.01"), Level { rejected: Some(DISAGREE.into()), ..level("1.03 : 1") }];
        check_orientation(&mut a, &mut c, Some(1.0));
        assert_eq!(reasons(&a), [None, Some(ORIENTATION)]);
        assert_eq!(reasons(&c), [None, Some(DISAGREE)]);
        let mut a = vec![level("1 : 1.02"), level("1.01 : 1")];
        check_orientation(&mut a, &mut [], None);
        assert_eq!(reasons(&a), [Some(ORIENTATION), Some(ORIENTATION)]);
    }

    fn read_all(reads: &[Columns]) -> Book {
        let a = find_anchors(&alt_view()).unwrap();
        assemble_reads(&a, &grid(&a), reads, &known(), Some(12.0))
    }

    #[test]
    fn reads_that_agree_are_trusted() {
        let b = read_all(&[columns(), columns(), columns()]);
        assert_eq!(b.rejected, None);
        assert_eq!((accepted(&b.available).len(), accepted(&b.competing).len()), (6, 6));
        assert_eq!(b, read(&columns(), &known()));
    }

    #[test]
    fn reads_that_disagree_are_not_trusted() {
        let mut c = columns();
        c.available_ratio[1].text = "1 : 12.30".into(); // 12.39 misread, still in order
        c.competing_stock[2].text = "439".into(); // 489 misread
        let b = read_all(&[columns(), columns(), c]);
        assert_eq!(b.available[1].rejected.as_deref(), Some(DISAGREE));
        assert_eq!(b.competing[2].rejected.as_deref(), Some(DISAGREE));
        assert_eq!((accepted(&b.available).len(), accepted(&b.competing).len()), (5, 5));
    }

    #[test]
    fn a_row_read_once_is_not_trusted() {
        // Two of three reads can't read row 2's ratio (their stock agrees): one read is too few.
        let (mut c, mut d) = (columns(), columns());
        c.available_ratio[1].text = "1 : 12.3.9".into();
        d.available_ratio[1].text = "1 : 12..39".into();
        let b = read_all(&[columns(), c, d]);
        assert_eq!(b.available[1].rejected.as_deref(), Some(READ_ONCE));
        assert_eq!(b.available[1].ratio, "1 : 12.39");
        assert_eq!(accepted(&b.available).len(), 5);
    }

    #[test]
    fn ratio_and_stock_may_be_agreed_on_by_different_reads() {
        // Two reads see row 2's ratio only, two others its stock only: each is read twice.
        let (mut no_stock, mut no_ratio) = (columns(), columns());
        no_stock.available_stock[1].text = "1O0x".into();
        no_ratio.available_ratio[1].text = "1 : 12.3.9".into();
        let b = read_all(&[no_stock.clone(), no_stock.clone(), no_ratio.clone(), no_ratio.clone()]);
        assert_eq!(accepted(&b.available)[1], ("1 : 12.39", Some(100), false));
        // The stock seen by one read only: not trusted.
        let b = read_all(&[no_stock.clone(), no_stock, no_ratio]);
        assert!(b.available[1].rejected.is_some());
        assert_eq!(accepted(&b.available).len(), 5);
    }

    #[test]
    fn a_far_off_read_neither_outvotes_nor_contradicts_the_others() {
        // One read lost the decimal point: refused before the vote, the two others agree.
        let mut c = columns();
        c.available_ratio[1].text = "1 : 1239".into();
        let b = read_all(&[columns(), columns(), c]);
        assert_eq!(b.available[1].rejected, None);
        assert_eq!(b.available[1].ratio, "1 : 12.39");
        // Two of them lost it: the one right read is read once.
        let mut c = columns();
        c.available_ratio[1].text = "1 : 1239".into();
        let b = read_all(&[columns(), c.clone(), c]);
        assert_eq!(b.available[1].rejected.as_deref(), Some(READ_ONCE));
        assert_eq!(b.available[1].ratio, "1 : 12.39");
    }

    #[test]
    fn a_row_refused_for_one_half_still_contradicts_with_the_other() {
        // Stock unreadable, ratio read otherwise: the two agreeing reads aren't trusted.
        let mut c = columns();
        c.available_ratio[1].text = "1 : 12.38".into();
        c.available_stock[1].text = "1O0x".into();
        assert_eq!(read_all(&[columns(), columns(), c]).available[1].rejected.as_deref(), Some(DISAGREE));
        // Ratio unreadable, stock read otherwise: the same.
        let mut c = columns();
        c.available_ratio[1].text = "1 : 12.3.9".into();
        c.available_stock[1].text = "101".into();
        assert_eq!(read_all(&[columns(), columns(), c]).available[1].rejected.as_deref(), Some(DISAGREE));
        // A half refused (here far off) while the other half agrees: no contradiction.
        let mut c = columns();
        c.available_ratio[1].text = "1 : 1239".into();
        assert_eq!(read_all(&[columns(), columns(), c]).available[1].rejected, None);
        // A stock off its heading still says what it read: "10" (a digit lost) contradicts 100;
        // one where 100 is read off its place agrees.
        let mut c = columns();
        c.available_stock[1] = line("10", 912, 249, 16, 13);
        assert_eq!(read_all(&[columns(), columns(), c]).available[1].rejected.as_deref(), Some(DISAGREE));
        let mut c = columns();
        c.available_stock[1] = line("100", 908, 249, 24, 13);
        let b = read_all(&[columns(), columns(), c.clone()]);
        assert_eq!(read(&c, &known()).available[1].rejected.as_deref(), Some(STOCK_PLACE));
        assert_eq!(b.available[1].rejected, None);
    }

    #[test]
    fn labels_as_ocr_reads_them() {
        for want in ["I Want", "I WANT", "1 WANi", "I •WANi", "lWant", "Want"] {
            assert!(is_label(want, "want"), "{want}");
        }
        assert!(is_label("I Have", "have"));
        for other in ["I Have", "Wanted", "I Wa", "Swant", "I Xant", ""] {
            assert!(!is_label(other, "want"), "{other}");
        }
    }

    #[test]
    fn a_tier_numeral_over_a_name_is_not_part_of_it() {
        assert_eq!(without_numeral("Ill Augmentation"), "Augmentation");
        assert_eq!(without_numeral("ill Augmentation"), "Augmentation");
        assert_eq!(without_numeral("IV Exalted Orb"), "Exalted Orb");
        assert_eq!(without_numeral("Exalted Orb"), "Exalted Orb");
        assert_eq!(without_numeral("Ill"), "Ill");
    }

    #[test]
    fn the_stock_words_middle_beside_stray_text() {
        let l = |t: &str, w: i32| line(t, 381, 435, w, 14);
        assert_eq!(stock_mid(&l("Stock", 39)), Some(400.5));
        // OCR's `Stock "`: from its start (381 + 1.45 · 14).
        assert!((stock_mid(&l("Stock \"", 61)).unwrap() - 401.3).abs() < 1e-9);
        assert!((stock_mid(&l("Ratio Stock", 119)).unwrap() - 479.7).abs() < 1e-9);
        assert_eq!(stock_mid(&l("x Stock y", 80)), None);
    }

    /// Pass 1 of the 21.12. 20:40 captures (the panel elsewhere, an order card on the left): no
    /// "I Have" label read, "I Want" misread, long names wrapped with the tier numeral over them.
    fn wrapped_view(want_wraps: bool) -> Vec<Line> {
        let mut lines = vec![
            line("AVAILABLE TRADES", 293, 238, 148, 12),
            line("Stock", 381, 259, 39, 14),
            line("Ratio", 302, 260, 38, 13),
            line("COMPETING TRADES", 287, 414, 161, 13),
            line("Stock \"", 381, 435, 61, 14),
            line("Ratio", 302, 436, 38, 13),
            line("ORDERLISTED", 158, 340, 74, 11),
        ];
        if want_wraps {
            lines.extend([
                line("1 WANi", 121, 93, 57, 14),
                line("perfect Orb of", 90, 125, 93, 13),
                line("Ill Augmentation", 73, 143, 110, 15),
                line("51", 427, 135, 13, 12),
                line("Exalted Orb", 541, 133, 74, 13),
            ]);
        } else {
            lines.extend([
                line("I •WANi", 112, 101, 57, 14),
                line("Chaos Orb", 80, 141, 68, 13),
                line("79", 254, 143, 15, 12),
                line("perfect Orb of", 532, 133, 93, 13),
                line("ill Augmentation", 516, 150, 109, 16),
            ]);
        }
        lines
    }

    #[test]
    fn a_name_wrapped_over_two_lines() {
        let a = find_anchors(&wrapped_view(true)).unwrap();
        assert_eq!((a.want.as_deref(), a.have.as_deref()), (Some("perfect Orb of Augmentation"), Some("Exalted Orb")));
        assert_eq!(a.competing_stock_mid, Some(381.0 + 1.45 * 14.0));
        // The wrapped name on the other side: found level with the one under the label, by the
        // middle of its two lines (its first line alone is too high).
        let a = find_anchors(&wrapped_view(false)).unwrap();
        assert_eq!((a.want.as_deref(), a.have.as_deref()), (Some("Chaos Orb"), Some("perfect Orb of Augmentation")));
    }

    #[test]
    fn the_tier_numeral_must_fit_the_name() {
        assert_eq!(numeral("Ill Augmentation"), Some(3));
        assert_eq!(numeral("Il Augmentation"), Some(2));
        assert_eq!(numeral("I Augmentation"), Some(1));
        assert_eq!(numeral("IV Augmentation"), Some(4));
        assert_eq!(numeral("Augmentation"), None);
        let known: HashSet<String> = ["Perfect Orb of Augmentation", "Greater Orb of Augmentation", "Exalted Orb"].map(String::from).into();
        let empty = Columns { available_ratio: vec![], available_stock: vec![], competing_ratio: vec![], competing_stock: vec![] };
        let book = |second: &str| {
            let lines: Vec<Line> = wrapped_view(true).into_iter().map(|l| if l.text == "Ill Augmentation" { Line { text: second.into(), ..l } } else { l }).collect();
            let a = find_anchors(&lines).unwrap();
            assemble(&a, &grid(&a), &empty, &known, Some(50.0))
        };
        // III with "Perfect …": the pair stands (no level here).
        assert_eq!(book("Ill Augmentation").rejected.as_deref(), Some(NO_LEVEL));
        // II, or none of I–III, with "Perfect …": one of the two is misread.
        assert_eq!(book("Il Augmentation").rejected.as_deref(), Some(TIER_MISMATCH));
        assert_eq!(book("I Augmentation").rejected.as_deref(), Some(TIER_MISMATCH));
        // No numeral read: nothing to check.
        assert_eq!(book("Augmentation").rejected.as_deref(), Some(NO_LEVEL));
    }

    #[test]
    fn names_are_matched_whatever_their_case() {
        let a = find_anchors(&wrapped_view(true)).unwrap();
        let known: HashSet<String> = ["Perfect Orb of Augmentation", "Exalted Orb"].map(String::from).into();
        let empty = Columns { available_ratio: vec![], available_stock: vec![], competing_ratio: vec![], competing_stock: vec![] };
        let b = assemble(&a, &grid(&a), &empty, &known, Some(50.0));
        assert_eq!((b.want.as_str(), b.have.as_str()), ("Perfect Orb of Augmentation", "Exalted Orb"));
        assert_eq!(b.rejected.as_deref(), Some(NO_LEVEL));
    }

    #[test]
    fn rows_are_placed_by_their_own_step() {
        // Rows 20.5 px apart while the heading's distance says 22 (7 % more, as on the 19:17:44
        // capture), the first a little high: by 22 the total row (327) would be 0.43 of a level
        // off its slot ((327 − 222) / 22 − 0.2 = 4.57); by the rows' own step it is 0.08.
        let ys: Vec<i32> = (0..6).map(|i| 224 + (i as f64 * 20.5).round() as i32).collect();
        assert_eq!(ys[5], 327);
        let mut c = columns();
        for (i, y) in ys.iter().enumerate() {
            c.available_ratio[i].y = *y;
            c.available_stock[i].y = *y;
        }
        let a = find_anchors(&alt_view()).unwrap();
        let g = grid(&a);
        let step = row_step([c.available_ratio.as_slice(), c.available_stock.as_slice()].into_iter(), g.pitch);
        assert_eq!(step, Some(20.6));
        let b = read(&c, &known());
        assert_eq!((b.available[5].rejected.as_deref(), b.available[5].tail), (None, true));
        assert_eq!(accepted(&b.available).len(), 6);
        // Too few rows to tell: the heading's distance.
        assert_eq!(row_step([&c.available_ratio[..2]].into_iter(), g.pitch), None);
    }
}
