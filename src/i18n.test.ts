import { describe, expect, it } from "vitest";
import { itemModText, language, modText, ownName, t, gameName } from "./i18n";

describe("French interface", () => {
  it("translates fixed texts, templates and texts built in code", () => {
    language.value = "fr";
    expect(t("Prefixes")).toBe("Préfixes");
    expect(t("{n} free", { n: 2 })).toBe("2 libre(s)");
    expect(t("Needs a Rare item.")).toBe("Demande un objet rare.");
    expect(t("No free affix: 3 prefixes and 3 suffixes at most.")).toBe("Aucun affixe libre : au plus 3 préfixes et 3 suffixes.");
    expect(t("Removes a random prefix first: the removed one's family can come back too.")).toBe(
      "Retire d'abord un préfixe aléatoire : la famille retirée peut revenir aussi.",
    );
    // Several sentences joined in code.
    expect(t("The item is full: a random modifier is removed first. Omen: adds two modifiers.")).toBe(
      "L'objet est plein : un modificateur aléatoire est d'abord retiré. Omen : ajoute deux modificateurs.",
    );
    expect(t("Something not in the dictionary.")).toBe("Something not in the dictionary.");
    expect(gameName("Exalted Orb")).toBe("Orbe exalté");
    expect(modText("+(80-89) to maximum Mana")).toBe("+(80-89) de Mana maximal");
  });

  it("keeps English as is", () => {
    language.value = "en";
    expect(t("Prefixes")).toBe("Prefixes");
    expect(t("{n} free", { n: 2 })).toBe("2 free");
    expect(gameName("Exalted Orb")).toBe("Exalted Orb");
  });
});

describe("possible mods of an item", () => {
  it("follow a French item's language even with an English interface", () => {
    language.value = "en";
    const english = "+(25-27) to Intelligence";
    expect(itemModText(english, "en")).toBe(english);
    expect(itemModText(english, "fr")).not.toBe(english);
    expect(itemModText(english, "fr")).toMatch(/Intelligence/);
  });
});

describe("the local version's own name", () => {
  it("says LazyTrader 2 where the texts say LazyPoe2, and GitHub only", () => {
    expect(ownName("What LazyPoe2 does", "What LazyPoe2 does", "LazyTrader 2")).toBe("What LazyTrader 2 does");
    expect(ownName("x", "Collez-le sur Discord ou GitHub. Il contient ce qu'a fait LazyPoe2", "LazyTrader 2")).toBe("Collez-le sur GitHub. Il contient ce qu'a fait LazyTrader 2");
    expect(ownName("x", "paste it (Ctrl + V) on Discord or GitHub.", "LazyTrader 2")).toBe("paste it (Ctrl + V) on GitHub.");
  });

  it("keeps LazyPoe2 where the text is about LazyPoe2 itself, and in LazyPoe2", () => {
    expect(ownName("based on LazyPoe2 {base} by andyanthoine", "based on LazyPoe2 0.3.27 by andyanthoine", "LazyTrader 2")).toBe("based on LazyPoe2 0.3.27 by andyanthoine");
    expect(ownName("Check the newest LazyPoe2", "Check the newest LazyPoe2", "LazyTrader 2")).toBe("Check the newest LazyPoe2");
    expect(ownName("What LazyPoe2 does", "What LazyPoe2 does", "")).toBe("What LazyPoe2 does");
    expect(ownName("What LazyPoe2 does", "What LazyPoe2 does", "LazyPoe2")).toBe("What LazyPoe2 does");
  });
});
