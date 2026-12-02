import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import type { Env, UserSession } from "../types";

/**
 * Moyens de paiement de l'entreprise (Wave, Orange Money, banque…), gérés par la direction.
 * Les clients voient la même liste côté transit et côté boutique.
 */

export const PAYMENT_KINDS = ["MOBILE", "BANK", "OTHER"] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];
const MAX_METHODS = 30;
/** Un logo compressé reste petit : bien en dessous de la limite d'une ligne D1. */
const MAX_LOGO_CHARS = 400_000;

interface PaymentMethodRow {
  id: string;
  name: string;
  kind: PaymentKind;
  account_number: string;
  account_holder: string;
  note: string;
  link: string;
  builtin_logo: string | null;
  logo_version: string | null;
  is_active: number;
  sort_order: number;
}

export interface PaymentMethod {
  id: string;
  name: string;
  kind: PaymentKind;
  accountNumber: string;
  accountHolder: string;
  note: string;
  link: string;
  /** Logo envoyé par la direction (adresse versionnée), sinon null. */
  logoUrl: string | null;
  /** Logo d'origine du site (wave, orange, bank) quand aucune image n'a été envoyée. */
  builtinLogo: string | null;
  active: boolean;
  sortOrder: number;
}

const COLUMNS = `id, name, kind, account_number, account_holder, note, link, builtin_logo, logo_version, is_active, sort_order`;

function toMethod(row: PaymentMethodRow): PaymentMethod {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    accountNumber: row.account_number,
    accountHolder: row.account_holder,
    note: row.note,
    link: row.link,
    logoUrl: row.logo_version
      ? `/api/v1/public/payment-methods/${encodeURIComponent(row.id)}/logo?v=${row.logo_version}`
      : null,
    builtinLogo: row.builtin_logo,
    active: row.is_active === 1,
    sortOrder: row.sort_order,
  };
}

async function listRows(db: D1Database): Promise<PaymentMethodRow[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM payment_methods ORDER BY sort_order, created_at`)
    .all<PaymentMethodRow>();
  return results;
}

/** Ce que voit le client : les moyens actifs dont le numéro ou le RIB est rempli. */
export async function publicPaymentMethods(db: D1Database): Promise<PaymentMethod[]> {
  const rows = await listRows(db);
  return rows.filter((row) => row.is_active === 1 && row.account_number.trim() !== "").map(toMethod);
}

// ============================================================================
// Côté client : logo d'un moyen de paiement
// ============================================================================

export const paymentPublicRouter = new Hono<{ Bindings: Env }>();

paymentPublicRouter.get("/", async (c) => {
  return c.json({ paymentMethods: await publicPaymentMethods(c.env.DB) });
});

/** L'adresse porte la version du logo : elle se garde en cache. */
paymentPublicRouter.get("/:id/logo", async (c) => {
  const logo = await c.env.DB.prepare(`SELECT logo_mime, logo_data FROM payment_methods WHERE id = ?`)
    .bind(c.req.param("id"))
    .first<{ logo_mime: string | null; logo_data: string | null }>();

  if (!logo?.logo_mime || !logo.logo_data) return c.json({ error: "Ce logo n'existe plus." }, 404);

  const bytes = Uint8Array.from(atob(logo.logo_data), (char) => char.charCodeAt(0));
  return c.body(bytes, 200, {
    "Content-Type": logo.logo_mime,
    "Cache-Control": c.req.query("v") ? "public, max-age=31536000, immutable" : "public, max-age=300",
    "X-Content-Type-Options": "nosniff",
  });
});

// ============================================================================
// Côté direction : ajouter, modifier, ranger, retirer
// ============================================================================

export const paymentAdminRouter = new Hono<{ Bindings: Env; Variables: { user: UserSession } }>();

const FORBIDDEN = "Vous n'avez pas l'autorisation de gérer les moyens de paiement. Demandez-la à la direction.";

paymentAdminRouter.use("*", async (c, next) => {
  const user = c.get("user");
  const allowed =
    user?.isSuperAdmin || user?.permissions.includes("*") || user?.permissions.includes("settings.manage");
  if (!allowed) return c.json({ error: FORBIDDEN }, 403);
  await next();
});

const text = (max: number) => z.string().trim().max(max, "Ce texte est trop long.");

const methodSchema = z.object({
  name: z.string().trim().min(2, "Donnez un nom à ce moyen de paiement (par exemple : MTN MoMo).").max(60, "Ce nom est trop long."),
  kind: z.enum(PAYMENT_KINDS),
  accountNumber: text(120),
  accountHolder: text(120),
  note: text(120),
  link: text(300).refine(
    (value) => value === "" || /^(https?:\/\/)?[^\s]+\.[^\s]+$/i.test(value),
    "Le lien n'est pas valide : collez l'adresse complète (par exemple https://pay.wave.com/…)."
  ),
  active: z.boolean(),
});

paymentAdminRouter.get("/", async (c) => {
  const rows = await listRows(c.env.DB);
  return c.json({ paymentMethods: rows.map(toMethod) });
});

paymentAdminRouter.post("/", zValidator("json", methodSchema), async (c) => {
  const data = c.req.valid("json");
  const count = await c.env.DB.prepare(`SELECT COUNT(*) AS total, COALESCE(MAX(sort_order), 0) AS last FROM payment_methods`)
    .first<{ total: number; last: number }>();
  if ((count?.total ?? 0) >= MAX_METHODS) {
    return c.json({ error: `Vous avez déjà ${MAX_METHODS} moyens de paiement : retirez-en un avant d'en ajouter.` }, 400);
  }

  const id = `pm-${crypto.randomUUID()}`;
  await c.env.DB.prepare(`
    INSERT INTO payment_methods (id, name, kind, account_number, account_holder, note, link, is_active, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(id, data.name, data.kind, data.accountNumber, data.accountHolder, data.note, data.link, data.active ? 1 : 0, (count?.last ?? 0) + 1)
    .run();

  const row = await c.env.DB.prepare(`SELECT ${COLUMNS} FROM payment_methods WHERE id = ?`).bind(id).first<PaymentMethodRow>();
  return c.json({ paymentMethod: row ? toMethod(row) : null }, 201);
});

paymentAdminRouter.put("/order", zValidator("json", z.object({ ids: z.array(z.string().max(80)).max(MAX_METHODS) })), async (c) => {
  const { ids } = c.req.valid("json");
  if (ids.length === 0) return c.json({ success: true });
  await c.env.DB.batch(
    ids.map((id, index) =>
      c.env.DB.prepare(`UPDATE payment_methods SET sort_order = ?, updated_at = datetime('now') WHERE id = ?`).bind(index + 1, id)
    )
  );
  return c.json({ success: true });
});

paymentAdminRouter.put("/:id", zValidator("json", methodSchema), async (c) => {
  const data = c.req.valid("json");
  const result = await c.env.DB.prepare(`
    UPDATE payment_methods
    SET name = ?, kind = ?, account_number = ?, account_holder = ?, note = ?, link = ?, is_active = ?, updated_at = datetime('now')
    WHERE id = ?
  `)
    .bind(data.name, data.kind, data.accountNumber, data.accountHolder, data.note, data.link, data.active ? 1 : 0, c.req.param("id"))
    .run();
  if (!result.meta.changes) return c.json({ error: "Ce moyen de paiement n'existe plus. Rechargez la page." }, 404);

  const row = await c.env.DB.prepare(`SELECT ${COLUMNS} FROM payment_methods WHERE id = ?`).bind(c.req.param("id")).first<PaymentMethodRow>();
  return c.json({ paymentMethod: row ? toMethod(row) : null });
});

paymentAdminRouter.delete("/:id", async (c) => {
  const result = await c.env.DB.prepare(`DELETE FROM payment_methods WHERE id = ?`).bind(c.req.param("id")).run();
  if (!result.meta.changes) return c.json({ error: "Ce moyen de paiement n'existe plus. Rechargez la page." }, 404);
  return c.json({ success: true });
});

const logoSchema = z.object({
  dataUrl: z
    .string()
    .max(MAX_LOGO_CHARS, "Ce logo est trop lourd : choisissez une image plus petite.")
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "Ce fichier n'est pas une image : choisissez un JPG, PNG ou WEBP."),
});

paymentAdminRouter.put("/:id/logo", zValidator("json", logoSchema), async (c) => {
  const { dataUrl } = c.req.valid("json");
  const mime = dataUrl.slice(5, dataUrl.indexOf(";"));
  const data = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const version = String(Date.now());

  const result = await c.env.DB.prepare(`
    UPDATE payment_methods SET logo_mime = ?, logo_data = ?, logo_version = ?, updated_at = datetime('now') WHERE id = ?
  `)
    .bind(mime, data, version, c.req.param("id"))
    .run();
  if (!result.meta.changes) return c.json({ error: "Ce moyen de paiement n'existe plus. Rechargez la page." }, 404);

  const row = await c.env.DB.prepare(`SELECT ${COLUMNS} FROM payment_methods WHERE id = ?`).bind(c.req.param("id")).first<PaymentMethodRow>();
  return c.json({ paymentMethod: row ? toMethod(row) : null });
});

/** Retire le logo envoyé : le logo d'origine (Wave, Orange, banque) reprend sa place s'il y en a un. */
paymentAdminRouter.delete("/:id/logo", async (c) => {
  const result = await c.env.DB.prepare(`
    UPDATE payment_methods SET logo_mime = NULL, logo_data = NULL, logo_version = NULL, updated_at = datetime('now') WHERE id = ?
  `)
    .bind(c.req.param("id"))
    .run();
  if (!result.meta.changes) return c.json({ error: "Ce moyen de paiement n'existe plus. Rechargez la page." }, 404);

  const row = await c.env.DB.prepare(`SELECT ${COLUMNS} FROM payment_methods WHERE id = ?`).bind(c.req.param("id")).first<PaymentMethodRow>();
  return c.json({ paymentMethod: row ? toMethod(row) : null });
});
