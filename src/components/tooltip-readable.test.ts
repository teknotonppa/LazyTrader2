// @vitest-environment view
// Without a text recognition of Windows to read the tooltip with, the options say so, and what to do. In a language
// that was never tested in the game, they say that too.
import { afterAll, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { createViewApp, ViewNode } from "./view-nodes";
import TooltipMarkSettings from "./TooltipMarkSettings.vue";

const windows = vi.hoisted(() => {
  const state = { language: null as string | null, readable: false, focus: [] as (() => Promise<void>)[] };
  vi.stubGlobal("window", { addEventListener: (_: string, f: () => Promise<void>) => state.focus.push(f), removeEventListener() {} });
  return state;
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (command: string) => (command === "tooltip_readable" ? { language: windows.language, readable: windows.readable } : null) }));
afterAll(() => void vi.unstubAllGlobals());

const UNTESTED = "This language couldn't be tested in the game";

it("says when Windows can't read the tooltip, until it can, and which languages were never tested", async () => {
  const marks = { enabled: true, delayMs: 50, tierLabels: true, tiers: [1, 2], tierColor: "#ffc53d", good: "#00ff00", fair: "#ffaa00", low: "#ff0000" };
  const root = new ViewNode("root");
  createViewApp(TooltipMarkSettings, { marks }).mount(root);
  const settle = async () => {
    await new Promise((done) => setTimeout(done));
    await nextTick();
  };
  const look = async (language: string | null, readable: boolean) => {
    Object.assign(windows, { language, readable });
    await windows.focus[0]!();
    await settle();
  };
  await settle();
  expect(root.text).toContain("Windows has no text recognition");
  expect(root.text).toContain("Language.OCR*en-US*");
  expect(root.text).not.toContain(UNTESTED);
  for (const language of [null, "en"]) {
    await look(language, true);
    expect(root.text).not.toContain("Windows has no text recognition");
    expect(root.text).not.toContain(UNTESTED);
    expect(root.text).toContain("Colour the game's own tooltip");
  }
  for (const language of ["fr", "es", "ru", "ko", "zh-Hant"]) {
    await look(language, true);
    expect(root.text, language).toContain(UNTESTED);
    expect(root.text, language).toContain("Report on Discord");
    expect(root.text, language).not.toContain("Windows has no text recognition");
  }
  for (const [language, name] of [["ru", "ru-RU"], ["ko", "ko-KR"], ["zh-Hant", "zh-TW"]] as const) {
    await look(language, false);
    expect(root.text).toContain(`Language.OCR*${name}*`);
    expect(root.text).toContain(UNTESTED);
  }
});
