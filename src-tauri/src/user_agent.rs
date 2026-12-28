//! The name the app's web requests carry (trade site, poe.ninja, GitHub). Built as LazyTrader 2,
//! its own name and page, so the sites know whose requests they are, not the original author's.

use std::sync::OnceLock;

const UPSTREAM: &str = concat!("LazyPoe2/", env!("CARGO_PKG_VERSION"), " (contact: https://github.com/andyanthoine/LazyPoe2)");

static AGENT: OnceLock<String> = OnceLock::new();

/// Sets the name from the app's product name and version (once, at start).
pub fn set(name: &str, version: &str) {
    let _ = AGENT.set(agent_for(name, version));
}

/// The name to send: LazyTrader 2's once set, LazyPoe2's otherwise.
pub fn get() -> &'static str {
    AGENT.get().map(String::as_str).unwrap_or(UPSTREAM)
}

fn agent_for(name: &str, version: &str) -> String {
    if name == "LazyTrader 2" {
        format!("LazyTrader2/{version} (contact: https://github.com/teknotonppa/LazyTrader2)")
    } else {
        UPSTREAM.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_lazytrader_by_its_own_page() {
        assert_eq!(agent_for("LazyTrader 2", "1.0.3"), "LazyTrader2/1.0.3 (contact: https://github.com/teknotonppa/LazyTrader2)");
        assert!(agent_for("LazyPoe2", "0.3.27").starts_with("LazyPoe2/"));
    }
}
