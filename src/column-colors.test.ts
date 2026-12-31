import { expect, it } from "vitest";
import { chosenColumnColor, columnColors } from "./column-colors";
import { contrast } from "./readable-color";

const hex = (value: string) => `#${value.match(/\d+/g)!.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
const steps = ["00", "33", "66", "80", "99", "cc", "ff"];
const ALL = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));

it("keeps every text readable on every background, whatever the highlight's colour", () => {
  for (const background of ALL) {
    for (const own of ["#2fd6a6", "#000000", "#ffffff", "#7f7f7f", "#ff0000", background]) {
      const colors = columnColors(background, 1, own, "#ffd257");
      for (const text of ["--text", "--text2", "--muted", "--accent", "--best"]) {
        for (const pane of [background, hex(colors["--pane"]!), hex(colors["--btn"]!), hex(colors["--btn-hover"]!)]) {
          expect(contrast(colors[text]!, pane), `${text} ${own} on ${pane} of ${background}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  }
});
it("is as see-through as the overlay", () => {
  const colors = columnColors("#204060", 0.5, "#2fd6a6", "#ffd257");
  expect(colors.background).toBe("rgb(32 64 96 / 0.5)");
  expect(colors["--pane"]).toMatch(/ 0\.5\)$/);
  expect(colors["--edge-ink"]).toBe("rgb(0 0 0 / 0.5)");
});
it("knows when no colour was chosen", () => {
  expect([undefined, "", "red", "#12", "#A0B0C0"].map(chosenColumnColor)).toEqual([undefined, undefined, undefined, undefined, "#a0b0c0"]);
});
