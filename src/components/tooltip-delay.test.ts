// @vitest-environment view
// The delay before reading the game's tooltip is saved while it is typed: going back to the game to try it doesn't
// always leave the box, and the value was lost.
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { h, nextTick, reactive } from "vue";
import { createViewApp, ViewNode } from "./view-nodes";
import TooltipMarkSettings from "./TooltipMarkSettings.vue";

const saved = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  return [] as number[];
});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string, args: { changes: { tooltipMarks: { delayMs: number } } }) => {
    if (command === "tooltip_readable") return { language: "en", readable: true };
    saved.push(args.changes.tooltipMarks.delayMs);
    return { tooltipMarks: { ...marks, ...args.changes.tooltipMarks } };
  },
}));
const marks = reactive({ enabled: true, delayMs: 50, tierLabels: true, tiers: [1, 2], tierColor: "#ffc53d", good: "#00ff00", fair: "#ffaa00", low: "#ff0000" });

beforeEach(() => {
  vi.useFakeTimers();
  saved.length = 0;
  marks.delayMs = 50;
});
afterEach(() => void vi.useRealTimers());
afterAll(() => void vi.unstubAllGlobals());

function shown() {
  const root = new ViewNode("root");
  const app = createViewApp({ render: () => h(TooltipMarkSettings, { marks, onSaved: (s: { tooltipMarks: typeof marks }) => Object.assign(marks, s.tooltipMarks) }) });
  app.mount(root);
  const box = root.all("input").find((node) => node.props.type === "number")!;
  const type = (value: string) => (box.props.onInput as (e: object) => void)({ target: { value } });
  const leave = async (value: string) => {
    const target = { value };
    await (box.props.onChange as (e: object) => Promise<void>)({ target });
    await nextTick();
    return target.value;
  };
  return { app, box, type, leave };
}

it("saves what is typed without leaving the box, once", async () => {
  const { box, type } = shown();
  for (const value of ["1", "15", "150"]) type(value);
  expect(saved).toEqual([]);
  await vi.advanceTimersByTimeAsync(500);
  expect(saved).toEqual([150]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(saved).toEqual([150]);
  expect(box.props.value).toBe("150");
});

it("saves at once when the box is left or the options closed", async () => {
  const { app, type, leave } = shown();
  type("200");
  expect(await leave("200")).toBe("200");
  expect(saved).toEqual([200]);
  type("90");
  app.unmount();
  expect(saved).toEqual([200, 90]);
});

it("doesn't save an emptied box while another value is typed, and keeps to what is allowed", async () => {
  const { type, leave } = shown();
  type("");
  await vi.advanceTimersByTimeAsync(2000);
  expect(saved).toEqual([]);
  type("9000");
  expect(await leave("9000")).toBe("500");
  type("");
  expect(await leave("")).toBe("50");
  expect(saved).toEqual([500, 50]);
});
