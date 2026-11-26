import { describe, expect, it } from "vitest";
import { parseSpecs, variantPricing } from "../src/routes/shop";

const NOW = Date.parse("2026-11-26T12:00:00Z");

describe("Prix d'une version d'article", () => {
  const phone = { price_fcfa: 300_000, promo_price_fcfa: null, promo_ends_at: null };

  it("sans prix propre, la version suit le prix de l'article", () => {
    expect(variantPricing(phone, null, NOW)).toEqual({ normal: 300_000, promo: null });
  });

  it("avec un prix propre, la version garde son prix", () => {
    expect(variantPricing(phone, 360_000, NOW)).toEqual({ normal: 360_000, promo: null });
  });

  it("une promo garde le même pourcentage sur une version à prix propre", () => {
    const promo = { ...phone, promo_price_fcfa: 270_000 }; // -10 %
    expect(variantPricing(promo, null, NOW)).toEqual({ normal: 300_000, promo: 270_000 });
    expect(variantPricing(promo, 360_000, NOW)).toEqual({ normal: 360_000, promo: 324_000 });
  });

  it("une promo terminée ne compte plus", () => {
    const ended = { ...phone, promo_price_fcfa: 270_000, promo_ends_at: "2026-11-01" };
    expect(variantPricing(ended, 360_000, NOW)).toEqual({ normal: 360_000, promo: null });
  });

  it("une version à 0 FCFA ne reçoit pas de prix promo", () => {
    const promo = { ...phone, promo_price_fcfa: 270_000 };
    expect(variantPricing(promo, 0, NOW)).toEqual({ normal: 0, promo: null });
  });
});

describe("Caractéristiques techniques", () => {
  it("lit la liste enregistrée", () => {
    expect(parseSpecs('[{"label":"Stockage","value":"128 Go"}]')).toEqual([{ label: "Stockage", value: "128 Go" }]);
  });

  it("une valeur vide ou abîmée donne une liste vide", () => {
    expect(parseSpecs(null)).toEqual([]);
    expect(parseSpecs("")).toEqual([]);
    expect(parseSpecs("pas du json")).toEqual([]);
    expect(parseSpecs('{"label":"x"}')).toEqual([]);
    expect(parseSpecs('[{"label":"RAM"},{"label":"Écran","value":"6,1 pouces"}]')).toEqual([
      { label: "Écran", value: "6,1 pouces" },
    ]);
  });
});
