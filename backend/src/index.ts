import { Hono } from "hono";
import { z } from "zod";
import { cors } from "hono/cors";
import { healthRouter } from "./routes/health";
import { publicRouter } from "./routes/public";
import { shopPublicRouter } from "./routes/shop";
import { authRouter } from "./routes/auth";
import { adminRouter } from "./routes/admin";
import { paymentPublicRouter } from "./routes/payments";
import type { Env } from "./types";

/**
 * Un formulaire mal rempli : sans message écrit pour ce champ, Zod répondrait en anglais technique
 * (« Too small: expected string… »). Ce message simple le remplace partout.
 */
z.config({
  customError: () => "Une information est manquante ou incorrecte. Vérifiez le formulaire puis réessayez.",
});

const app = new Hono<{ Bindings: Env }>();

// En-têtes de sécurité HTTP (Durcissement OWASP)
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  c.header("X-XSS-Protection", "0");
});

// Middleware CORS restreint aux origines autorisées
app.use(
  "*",
  cors({
    origin: (origin, c) => {
      if (!origin) return "*";
      const allowed = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "https://roumtransit.com",
        "https://www.roumtransit.com",
        "https://admin.roumtransit.com",
      ];
      if (allowed.includes(origin) || c.env?.ENVIRONMENT !== "production") {
        return origin;
      }
      return "https://roumtransit.com";
    },
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
    maxAge: 86400,
  })
);

// Route de base et santé
app.route("/", healthRouter);

// Routes publiques (suivi direct, tarifs, devis)
app.route("/api/public", publicRouter);
app.route("/api/v1/public", publicRouter);

// Roum Boutique : catalogue, livraison, commandes et preuves de paiement
app.route("/api/public/shop", shopPublicRouter);
app.route("/api/v1/public/shop", shopPublicRouter);

// Moyens de paiement de l'entreprise (liste et logos)
app.route("/api/public/payment-methods", paymentPublicRouter);
app.route("/api/v1/public/payment-methods", paymentPublicRouter);

// Routes d'authentification
app.route("/api/auth", authRouter);
app.route("/api/v1/auth", authRouter);

// Routes d'administration sécurisées
app.route("/api/admin", adminRouter);
app.route("/api/v1/admin", adminRouter);

// Gestionnaire 404
app.notFound((c) => {
  return c.json({ error: "Cette action n'est pas disponible pour le moment. Réessayez dans quelques minutes." }, 404);
});

// Gestionnaire d'erreurs global (masque les détails internes SQL/stack en production)
app.onError((err, c) => {
  console.error("Erreur serveur :", err);
  return c.json(
    {
      // Le détail reste dans les journaux du serveur : l'écran n'affiche jamais de message technique.
      error: "Un petit souci est survenu. Réessayez dans un instant.",
    },
    500
  );
});

export default app;
