import { expect, it } from "vitest";
import { buildItems, readFees, readIcons } from "./build-exchange-items.mjs";

it("reads each item's gold from the page", () => {
  const page = `<a href="/us/x">Chaos Orb</a><span>160</span><a href="/us/y">Uruk&#039;s Smelting</a><span>1,000</span><a href="/us/z">No gold</a>`;
  expect(readFees(page)).toEqual({ "Chaos Orb": 160, "Uruk's Smelting": 1000 });
});

it("takes pictures of the official CDN only, the trade site's first", () => {
  const groups = [{ entries: [{ text: "Chaos Orb", image: "/gen/image/abc/1/Chaos.png" }, { text: "Separator" }] }];
  const line = (o) => JSON.stringify(o);
  const lines = [
    line({ namespace: "ITEM", refName: "Chaos Orb", icon: "https://web.poecdn.com/gen/image/other/Chaos.png" }),
    line({ namespace: "GEM", refName: "Uruk's Smelting", icon: "https://web.poecdn.com/gen/image/def/2/Uruk.png" }),
    line({ namespace: "GEM", refName: "Elsewhere", icon: "https://example.com/x.png" }),
    line({ namespace: "UNIQUE", refName: "A unique", icon: "https://web.poecdn.com/gen/image/u/3/U.png" }),
  ];
  expect(readIcons(groups, lines)).toEqual({ "Chaos Orb": "abc/1/Chaos.png", "Uruk's Smelting": "def/2/Uruk.png" });
});

it("refuses a page that looks incomplete", () => {
  expect(() => buildItems({ "Chaos Orb": 160 }, {})).toThrow("only 1 fees");
  const many = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`Item ${i}`, 5]));
  const built = buildItems({ ...many, "Chaos Orb": 160, "Exalted Orb": 120 }, { "Chaos Orb": "abc.png" });
  expect(built["Chaos Orb"]).toEqual([160, "abc.png"]);
  expect(built["Item 7"]).toEqual([5]);
});
