// The background the user chose for the column of prices (Options > Experimental), as the variables of theme.css:
// its panes, lines and texts follow from it, so that they can be read on any colour.
import { MIN_CONTRAST, contrast, readable } from "./readable-color";

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** `color`, `part` of the way to `other`. */
function mixed(color: string, other: string, part: number): string {
  const to = channels(other);
  return `#${channels(color).map((v, i) => Math.round(v + (to[i]! - v) * part).toString(16).padStart(2, "0")).join("")}`;
}

/** The colour chosen; undefined when there is none: the theme's own background. */
export const chosenColumnColor = (value: string | undefined) => (value && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined);

/** A text's colour, brought towards `ink` only as much as needed to be read on every pane. */
function toRead(color: string, ink: string, panes: string[]): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return ink;
  for (let part = 0; part < 1; part += 0.04) if (panes.every((pane) => contrast(mixed(color, ink, part), pane) >= MIN_CONTRAST)) return mixed(color, ink, part);
  return ink;
}

/** The column's variables for this background. `best`: the colour of the highest price, `accent`: the theme's. */
export function columnColors(background: string, glass: number, best: string, accent: string): Record<string, string> {
  const see = (hex: string, solid = 1) => `rgb(${channels(hex).join(" ")} / ${Math.round(glass * solid * 100) / 100})`;
  const [ink, far] = contrast("#ffffff", background) >= contrast("#000000", background) ? ["#ffffff", "#000000"] : ["#000000", "#ffffff"];
  // Away from the letters: they are read on it even better than on the background itself.
  const [pane, button, hovered] = [0.22, 0.4, 0.6].map((part) => mixed(background, far, part)) as [string, string, string];
  const read = (color: string) => toRead(color, ink, [background, hovered]);
  return {
    background: see(background),
    "--pane": see(pane), "--head": see(pane), "--btn": see(button), "--btn-hover": see(hovered),
    "--text": ink, "--text2": read(mixed(ink, background, 0.12)), "--muted": read(mixed(ink, background, 0.25)),
    "--accent": read(accent), "--best": read(best), "--edge": mixed(background, ink, 0.4), "--rule": mixed(background, ink, 0.4),
    // The edge of the letters over a bright or dark scene, on the other side of them.
    "--edge-ink": `rgb(${channels(far).join(" ")} / ${Math.round((1 - glass) * 100) / 100})`,
  };
}

/** The highest price's colour on the theme's own background. */
export const bestOnTheme = (own: string | undefined) => (own ? readable(own) : "var(--accent)");
