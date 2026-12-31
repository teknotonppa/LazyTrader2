//! Copies the hovered item's text from Path of Exile 2.
//!
//! GGG compliance: one user key press triggers exactly one in-game action,
//! the game's own item copy (Ctrl+C, advanced text included), and the clipboard is read once:
//! "Reading from the screen or clipboard may only be performed once per manual key press."
//! We never read game memory or network traffic; the only data source is the clipboard.
//!
//! The copy is detected with Windows' clipboard sequence number, which goes up whenever
//! anything is copied: checking it doesn't read the clipboard. Only once it changed is the
//! text read, a single time. Nothing is saved, cleared or put back: after a check the item's
//! text stays on the clipboard, as after the game's own Ctrl + C.

use std::sync::Mutex;
use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_KEYUP, SendInput, VIRTUAL_KEY, VK_C,
    VK_CONTROL, VK_MENU, VK_SHIFT,
};

use crate::win::{Rights, is_key_down};

const COPY_TIMEOUT: Duration = Duration::from_millis(1000);
/// How often the sequence number (not the clipboard) is checked.
const SEQUENCE_POLL: Duration = Duration::from_millis(10);
/// Once the number moved, how long it must hold still (the game done writing) before the one read.
const SETTLE: Duration = Duration::from_millis(60);

// The errors are shown to the user, translated by the window from these texts; the log keeps them in English.
const NOTHING_COPIED: &str = "Nothing was copied (is the cursor over an item?). If this happens every time, close the game and Steam (or its launcher) completely, then start them again.";
const GAME_ABOVE: &str = "The game runs as administrator and LazyPoe2 doesn't: Windows keeps LazyPoe2's keys from it. Close the game and Steam (or its launcher) completely, then start them again without administrator rights.";

fn nothing_copied(rights: Rights) -> &'static str {
    if rights.game_above() { GAME_ABOVE } else { NOTHING_COPIED }
}

/// How the last item copy went, for the diagnostic: never what was copied.
static LAST: Mutex<Option<String>> = Mutex::new(None);

pub fn last_copy() -> String {
    LAST.lock().unwrap_or_else(|e| e.into_inner()).clone().unwrap_or_else(|| "none since the start".into())
}

fn remember(sent: &str, result: &str) {
    *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some(format!("{sent}; {result}"));
}

/// Sends Ctrl+C to the game and returns the copied item text (one clipboard read).
pub fn copy_hovered_item(shortcut_keys: &[u16]) -> Result<String, String> {
    // SAFETY: plain Windows call, no arguments.
    let before = unsafe { GetClipboardSequenceNumber() };

    crate::hotkeys::forget_released_keys();
    release_held(shortcut_keys);
    let sent = send_copy();

    let started = Instant::now();
    // SAFETY: as above.
    let mut seen = unsafe { GetClipboardSequenceNumber() };
    while seen == before {
        if started.elapsed() > COPY_TIMEOUT {
            let rights = Rights::now();
            remember(&sent, "nothing copied");
            crate::log::line(format!(
                "Mod check: the game copied nothing in {} ms ({sent}; rights: LazyPoe2 {}, game {}).",
                COPY_TIMEOUT.as_millis(),
                Rights::name(rights.own),
                Rights::name(rights.game)
            ));
            return Err(nothing_copied(rights).to_string());
        }
        sleep(SEQUENCE_POLL);
        // SAFETY: as above.
        seen = unsafe { GetClipboardSequenceNumber() };
    }
    // The game may write in several steps (a long unique): wait until the number holds still.
    let mut still = Instant::now();
    while still.elapsed() < SETTLE && started.elapsed() < COPY_TIMEOUT * 2 {
        sleep(SEQUENCE_POLL);
        // SAFETY: as above.
        let now = unsafe { GetClipboardSequenceNumber() };
        if now != seen {
            seen = now;
            still = Instant::now();
        }
    }

    // The one read of this key press.
    let text = arboard::Clipboard::new().and_then(|mut c| c.get_text()).map_err(|e| {
        remember(&sent, "clipboard unreadable");
        format!("The clipboard couldn't be read ({e})")
    })?;
    if is_item_text(&text) {
        remember(&sent, "an item copied");
        crate::log::line(format!("Mod check: copied in {} ms ({} lines).", started.elapsed().as_millis(), text.lines().count()));
        Ok(text)
    } else {
        remember(&sent, "something else copied");
        // Only its size in the log: it may be anything the user had copied.
        Err(format!("The game copied something that isn't an item's text ({} characters)", text.chars().count()))
    }
}

/// Time between the injected key events. Sent all at once, the game (which reads the keyboard
/// once per frame) can miss the Alt release: it then believes Alt is still held and leaves the
/// item's detailed tooltip open and stuck. Same keys, same single copy, just spaced out.
pub(crate) const KEY_GAP: Duration = Duration::from_millis(25);

/// Releases the shortcut's own key if the user still holds it (key-up only, nothing pressed):
/// otherwise its key repeats reach the game once Alt joins the held keys (D moves the character).
fn release_held(keys: &[u16]) {
    for &vk in keys {
        let vk = VIRTUAL_KEY(vk);
        if is_key_down(vk) {
            crate::hotkeys::released_by_copy(vk.0);
            // SAFETY: a fully initialised keyboard event.
            unsafe {
                SendInput(&[key(vk, true)], std::mem::size_of::<INPUT>() as i32);
            }
        }
    }
}

/// Presses Ctrl+C once, as Exiled Exchange 2 does: the game now puts the advanced text (modifier
/// headers, tiers, ranges) in its plain copy, and it answers Ctrl+C on items where it ignores
/// Ctrl+Alt+C (a Vaal unique such as Zerphi's Genesis). Alt and Shift still held from the user's
/// shortcut (Alt + V) are released first, else the game would get Ctrl+Alt+C again; a held Ctrl is
/// reused and left down. Says what Windows answered, and whether it saw the shortcut's Alt held: it says
/// neither to a program with fewer rights than the one in front.
fn send_copy() -> String {
    let ctrl_held = is_key_down(VK_CONTROL);
    let alt_held = is_key_down(VK_MENU);

    let mut inputs = Vec::new();
    for vk in [VK_SHIFT, VK_MENU] {
        if is_key_down(vk) {
            crate::hotkeys::released_by_copy(vk.0);
            inputs.push(key(vk, true));
        }
    }
    if !ctrl_held {
        inputs.push(key(VK_CONTROL, false));
    }
    inputs.push(key(VK_C, false));
    inputs.push(key(VK_C, true));
    if !ctrl_held {
        inputs.push(key(VK_CONTROL, true));
    }

    let mut accepted = 0;
    for (i, input) in inputs.iter().enumerate() {
        if i > 0 {
            sleep(KEY_GAP);
        }
        // SAFETY: a fully initialised keyboard event.
        accepted += unsafe { SendInput(std::slice::from_ref(input), std::mem::size_of::<INPUT>() as i32) };
    }
    let held = if alt_held { "seen held" } else { "not seen held" };
    format!("{accepted} of {} key events accepted by Windows, Alt {held}", inputs.len())
}

pub(crate) fn key(vk: VIRTUAL_KEY, up: bool) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

/// Matches only the item-class headers supported by the clipboard parser.
fn is_item_text(text: &str) -> bool {
    ["Item Class: ", "Classe d'objet : ", "Classe d’objet : ",
     "Classe d'objet: ", "Classe d’objet: ", "Clase de objeto: ", "Класс предмета: ", "아이템 종류: ", "物品種類: ", "物品種類："]
        .iter().any(|header| text.starts_with(header))
}

#[cfg(test)]
mod tests {
    use super::{GAME_ABOVE, NOTHING_COPIED, is_item_text, nothing_copied};
    use crate::win::Rights;
    #[test]
    fn tells_of_the_rights_only_when_the_game_has_more() {
        for (own, game, text) in [
            (Some(0x2000), Some(0x3000), GAME_ABOVE),
            (Some(0x2000), Some(0x2000), NOTHING_COPIED),
            (Some(0x3000), Some(0x3000), NOTHING_COPIED),
            (Some(0x3000), Some(0x2000), NOTHING_COPIED),
            // Refused by Windows, or no game: nothing is assumed.
            (Some(0x2000), None, NOTHING_COPIED),
            (None, Some(0x3000), NOTHING_COPIED),
        ] {
            assert_eq!(nothing_copied(Rights { own, game }), text, "{own:?} {game:?}");
        }
        assert_eq!([None, Some(0x1000), Some(0x2000), Some(0x2100), Some(0x3000), Some(0x4000)].map(Rights::name), ["unknown", "low", "normal", "normal", "administrator", "administrator"]);
        assert!(Rights::now().own.is_some());
    }
    #[test]
    fn accepts_supported_clipboard_headers() {
        assert!(is_item_text(include_str!("../../src/item/fixtures/rare-dagger-es.txt")));
        assert!(is_item_text(include_str!("../../src/item/fixtures/ru/pairs/rare-crossbow.ru.txt")));
        assert!(is_item_text(include_str!("../../src/item/fixtures/ko/pairs/rare-crossbow.ko.txt")));
        assert!(is_item_text(include_str!("../../src/item/fixtures/zh-Hant/pairs/rare-crossbow.zh-Hant.txt")));
        for text in ["Item Class: Daggers", "Classe d'objet : Dagues", "Classe d’objet: Dagues"] {
            assert!(is_item_text(text));
        }
        for text in ["", "Clase de objeto", "Clase de objeto inventado", "Classe de texte", "Класс предмета", "Класс предметов: Кинжалы", "아이템 종류", "아이템 희귀도: 희귀", "物品種類", "物品类别: 弩", "物品等級: 80", "稀有度: 稀有", "hello", "Rareza: Raro"] {
            assert!(!is_item_text(text));
        }
    }
}
