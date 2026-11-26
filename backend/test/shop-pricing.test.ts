import { describe, expect, it } from "vitest";
import { parseSpecs, runningSale, saleForProduct, saleFromSettings, variantPricing } from "../src/routes/shop";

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

describe("Promotion sur toute la boutique", () => {
  const phone = { price_fcfa: 300_000, promo_price_fcfa: null, promo_ends_at: null };
  const sale = { percent: 20, endsAt: null };

  it("la remise s'applique au prix de l'article et à chaque prix propre", () => {
    expect(variantPricing(phone, null, NOW, sale)).toEqual({ normal: 300_000, promo: 240_000 });
    expect(variantPricing(phone, 360_000, NOW, sale)).toEqual({ normal: 360_000, promo: 288_000 });
  });

  it("le prix est arrondi au franc", () => {
    expect(variantPricing({ ...phone, price_fcfa: 12_345 }, null, NOW, { percent: 15 })).toEqual({
      normal: 12_345,
      promo: 10_493,
    });
  });

  it("les remises ne s'additionnent pas : le client a le prix le plus bas", () => {
    const smallPromo = { ...phone, promo_price_fcfa: 270_000 }; // -10 %
    expect(variantPricing(smallPromo, null, NOW, sale).promo).toBe(240_000);
    const bigPromo = { ...phone, promo_price_fcfa: 150_000 }; // -50 %
    expect(variantPricing(bigPromo, null, NOW, sale).promo).toBe(150_000);
  });

  const base = { active: true, percent: 20, endsAt: null, bannerActive: true, bannerText: "", scope: "ALL" as const, targets: [] };

  it("une remise éteinte, sans pourcentage ou terminée ne compte pas", () => {
    expect(runningSale(base, NOW)).toEqual({ percent: 20, endsAt: null, scope: "ALL", targets: [] });
    expect(runningSale({ ...base, active: false }, NOW)).toBeNull();
    expect(runningSale({ ...base, percent: 0 }, NOW)).toBeNull();
    expect(runningSale({ ...base, endsAt: "2026-11-25" }, NOW)).toBeNull();
    expect(runningSale({ ...base, endsAt: "2026-11-26" }, NOW)?.endsAt).toBe("2026-11-26");
  });

  it("la remise ne touche que les catégories ou les articles choisis", () => {
    const shoe = { id: "p-shoe", category_id: "c-shoes" };
    const bag = { id: "p-bag", category_id: "c-bags" };
    const loose = { id: "p-loose", category_id: null };
    const byCategory = runningSale({ ...base, scope: "CATEGORIES", targets: ["c-shoes"] }, NOW);
    expect(saleForProduct(shoe, byCategory)).not.toBeNull();
    expect(saleForProduct(bag, byCategory)).toBeNull();
    expect(saleForProduct(loose, byCategory)).toBeNull();
    const byProduct = runningSale({ ...base, scope: "PRODUCTS", targets: ["p-bag"] }, NOW);
    expect(saleForProduct(bag, byProduct)).not.toBeNull();
    expect(saleForProduct(shoe, byProduct)).toBeNull();
    expect(saleForProduct(loose, runningSale(base, NOW))).not.toBeNull();
  });

  it("une sélection vide ne remise rien", () => {
    expect(runningSale({ ...base, scope: "PRODUCTS", targets: [] }, NOW)).toBeNull();
  });

  it("des réglages abîmés n'appliquent aucune remise", () => {
    expect(saleFromSettings({ shop_sale_active: "on", shop_sale_percent: "abc" }).percent).toBe(0);
    expect(saleFromSettings({ shop_sale_active: "on", shop_sale_percent: "95" }).percent).toBe(0);
    expect(saleFromSettings({}).active).toBe(false);
    expect(saleFromSettings({ shop_sale_scope: "n'importe quoi" }).scope).toBe("ALL");
    expect(saleFromSettings({ shop_sale_targets: "pas du json" }).targets).toEqual([]);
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
