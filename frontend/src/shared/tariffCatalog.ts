import type { OfficialTariff } from "./services-data";

/**
 * Lecture des tarifs saisis par la direction, pour les pages client.
 * Tout vient de la base : un trajet ou une formule ajouté dans l'admin apparaît ici sans toucher au code,
 * et rien n'est affiché (ni prix, ni délai) qui n'y soit pas enregistré.
 */

/** Ordre d'affichage des grands départs ; les autres suivent par ordre alphabétique. */
const PREFERRED_ORIGINS = ["chine", "émirats", "maroc", "france", "côte d'ivoire"];

const norm = (value: string | undefined | null) => (value || "").trim().toLowerCase();

export function sameCountry(a: string | undefined | null, b: string | undefined | null): boolean {
  return norm(a) !== "" && norm(a) === norm(b);
}

/** « Émirats Arabes Unis (Dubaï) » s'affiche « Dubaï » ; les autres pays gardent leur nom. */
export function originShortLabel(country: string): string {
  const value = country.trim();
  if (/duba/i.test(value) || /émirat/i.test(value)) return "Dubaï";
  return value;
}

/** Ville de départ la plus courante pour ce pays (ex. Casablanca pour le Maroc). */
export function originCity(tariffs: OfficialTariff[], origin: string): string {
  const counts = new Map<string, number>();
  for (const t of tariffs) {
    if (!sameCountry(t.origin_country, origin)) continue;
    const city = (t.origin_city || "").trim();
    if (city) counts.set(city, (counts.get(city) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}

function originRank(country: string): number {
  const value = norm(country);
  const index = PREFERRED_ORIGINS.findIndex((key) => value.startsWith(key) || value.includes(key));
  return index === -1 ? PREFERRED_ORIGINS.length : index;
}

/** Pays de départ ayant au moins un tarif actif. */
export function listOrigins(tariffs: OfficialTariff[]): string[] {
  const seen = new Map<string, string>();
  for (const t of tariffs) {
    const country = (t.origin_country || "").trim();
    if (country && !seen.has(norm(country))) seen.set(norm(country), country);
  }
  return [...seen.values()].sort((a, b) => originRank(a) - originRank(b) || a.localeCompare(b, "fr"));
}

/** Destinations proposées depuis ce départ. */
export function listDestinations(tariffs: OfficialTariff[], origin: string): string[] {
  const seen = new Map<string, string>();
  for (const t of tariffs) {
    if (!sameCountry(t.origin_country, origin)) continue;
    const country = (t.destination_country || "").trim();
    if (country && !seen.has(norm(country))) seen.set(norm(country), country);
  }
  return [...seen.values()];
}

/** Formules (tarifs) disponibles pour un trajet, de la moins chère à la plus chère par unité. */
export function routeTariffs(tariffs: OfficialTariff[], origin: string, destination: string): OfficialTariff[] {
  return tariffs
    .filter((t) => sameCountry(t.origin_country, origin) && sameCountry(t.destination_country, destination))
    .sort((a, b) => {
      const kind = Number(isVolumeTariff(a)) - Number(isVolumeTariff(b));
      return kind || a.price_per_unit_minor - b.price_per_unit_minor;
    });
}

export function isVolumeTariff(t: OfficialTariff): boolean {
  return t.pricing_basis === "PER_CBM";
}

/** Prix à la pièce (« FIXED » en base, par exemple High-Tech & PC). */
export function isUnitTariff(t: OfficialTariff): boolean {
  const basis = String(t.pricing_basis || "");
  return basis === "PER_UNIT" || basis === "FIXED";
}

export function isSeaTariff(t: OfficialTariff): boolean {
  return t.shipping_mode_type === "SEA" || t.pricing_basis === "PER_CBM";
}

export function tariffUnit(t: OfficialTariff): string {
  if (isVolumeTariff(t)) return "m³";
  if (isUnitTariff(t)) return "unité";
  return "kg";
}

/** Nom de la formule, sans les émojis éventuels. */
export function tariffName(t: OfficialTariff): string {
  return (t.service_name || t.shipping_mode_name || t.category_tag || "Transport")
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function tariffDelay(t: OfficialTariff): string {
  const min = Number(t.estimated_days_min) || 0;
  const max = Number(t.estimated_days_max) || 0;
  if (!min && !max) return "";
  if (!max || min === max) return `${min || max} jours`;
  if (!min) return `${max} jours`;
  return `${min} à ${max} jours`;
}

export function tariffRate(t: OfficialTariff): number {
  return Math.round((t.price_per_unit_minor || 0) / 100);
}

/** Minimum facturé pour ce tarif (0 s'il n'y en a pas). */
export function tariffMinimum(t: OfficialTariff): number {
  return Math.round((t.minimum_charge_minor || 0) / 100);
}

/** Prix d'un envoi : quantité × tarif, sans descendre sous le minimum facturé. */
export function tariffTotal(t: OfficialTariff, quantity: number): number {
  return Math.max(Math.round(quantity * tariffRate(t)), tariffMinimum(t));
}

export function formatTariffPrice(t: OfficialTariff): string {
  return `${tariffRate(t).toLocaleString("fr-FR")} ${t.currency || "FCFA"} / ${tariffUnit(t)}`;
}
