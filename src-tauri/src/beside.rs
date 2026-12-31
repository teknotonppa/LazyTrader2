//! A list in one of the game's windows, with a column of ours to put beside it: its part of a capture read again
//! at other sizes. The screen isn't looked at again.

use crate::ocr::{self, Image, Line, Size};
use crate::tooltip;

/// The size of a game window whose text Windows reads well as it is; larger ones are brought to it.
const USUAL: f32 = 1440.0;

/// What each other size makes of this part (left, top, right, bottom) of the image, in screen pixels.
/// `origin`: the image's place on screen. `enough`: the first of them needs no other.
pub fn read_again(image: &Image, area: (i32, i32, i32, i32), origin: (i32, i32), enough: impl Fn(&[Line]) -> bool) -> Vec<Vec<Line>> {
    if area.2 <= area.0 || area.3 <= area.1 {
        return Vec::new();
    }
    // Up to 1600 px high, as it is: the first read's own limit (lib.rs).
    let scale = if image.height <= 1600 { 1.0 } else { image.height as f32 / USUAL };
    let part = tooltip::crop(image, area, scale);
    let corner = (origin.0 + area.0, origin.1 + area.1);
    let again = |size: Size| -> Vec<Line> { ocr::read_at(&part, "en", size, (0, 0)).unwrap_or_default().into_iter().map(|l| on_screen(l, scale, corner)).collect() };
    let mut reads = vec![again(Size::Same)];
    if !enough(&reads[0]) {
        // The two slower ones, together.
        let (soft, sharp) = std::thread::scope(|both| {
            let soft = both.spawn(|| again(Size::Soft));
            let sharp = again(Size::Sharp(3));
            (soft.join().unwrap_or_default(), sharp)
        });
        reads.extend([soft, sharp]);
    }
    reads
}

/// A line of a part read at another size, back in screen pixels.
pub fn on_screen(line: Line, scale: f32, (x, y): (i32, i32)) -> Line {
    let at = |n: i32| (n as f32 * scale).round() as i32;
    Line { x: x + at(line.x), y: y + at(line.y), width: at(line.width), height: at(line.height), ..line }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_part_read_smaller_goes_back_to_its_place() {
        let back = on_screen(Line { text: "Verisium Pile".into(), x: 100, y: 40, width: 150, height: 20 }, 1.5, (300, 200));
        assert_eq!((back.x, back.y, back.width, back.height), (450, 260, 225, 30));
    }
}
