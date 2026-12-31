// LazyTrader 2: the main window's pin is remembered, after a close to the tray and after a restart.
const KEY = "lazytrader2.main-window-pinned";

export function pinRemembered(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false; // Storage blocked: unpinned at each start.
  }
}

export function rememberPin(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage full or blocked: pinned until the app quits.
  }
}
