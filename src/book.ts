// LazyTrader 2 (admin): the order book read from the screen (Alt+X), as the overlay gets it from
// the Rust side (src-tauri/src/exchange/book.rs).

export interface BookLevel {
  /** "1 : 12.27" (want : have); the raw text when unreadable. */
  ratio: string;
  stock: number | null;
  /** A total row (‹ ›): the levels beyond those shown, together. */
  tail: boolean;
  /** Why it isn't trusted (English, translated when shown). */
  rejected: string | null;
  /** What OCR read: "ratio | stock". */
  raw: string;
}

export interface Book {
  parserVersion: number;
  want: string;
  have: string;
  available: BookLevel[];
  competing: BookLevel[];
  rejected: string | null;
}

/** The "book-read" event. */
export interface BookEvent {
  book: Book | null;
  error: string | null;
  file: string | null;
  window: string;
}

/** What the overlay shows: the event, when it came, or "Reading…" before it. */
export interface BookRead extends BookEvent {
  readAt: string;
  reading: boolean;
}

/** 29563 → "29 563", as the game writes a stock. */
export function thousands(n: number | null): string {
  return n === null ? "?" : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}
