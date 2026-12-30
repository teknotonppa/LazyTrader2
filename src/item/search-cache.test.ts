import { beforeEach, describe, expect, it } from "vitest";
import { SEARCH_TTL, cachedSearch, clearSearches, rememberSearch } from "./search-cache";

describe("search cache", () => {
  beforeEach(clearSearches);
  const search = { id: "abc", total: 3, ids: ["1", "2", "3"], listings: [{ amount: 1 }], fetched: 3 };

  it("gives a search back for a minute, with the time it was made", () => {
    rememberSearch("k", search, 1000);
    expect(cachedSearch("k", 1000 + SEARCH_TTL)).toEqual({ ...search, at: 1000 });
    expect(cachedSearch("k", 1001 + SEARCH_TTL)).toBeUndefined();
    expect(cachedSearch("other", 1000)).toBeUndefined();
  });

  it("keeps the last 30 searches", () => {
    for (let i = 0; i < 31; i++) rememberSearch(`k${i}`, search, 1000);
    expect(cachedSearch("k0", 1000)).toBeUndefined();
    expect(cachedSearch("k30", 1000)).toEqual({ ...search, at: 1000 });
  });
});
