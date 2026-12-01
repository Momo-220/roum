import { NextResponse, type NextRequest } from "next/server";

/**
 * Porte de l'espace de gestion.
 *
 * Pour un client, /admin n'existe pas : il reçoit la même page « introuvable » que n'importe
 * quelle adresse inconnue. L'équipe entre une seule fois par le lien secret /acces/<clé>, qui
 * dépose un laissez-passer invisible sur son appareil. Chaque visite de /admin le renouvelle,
 * donc en pratique il n'expire jamais tant que l'appareil sert. Sans clé configurée sur le
 * serveur, la porte reste fermée pour tout le monde.
 *
 * Cette porte cache l'interface ; la protection des données reste assurée par l'API, qui exige
 * un compte de l'équipe pour chaque requête.
 */

const GATE_COOKIE = "roum_espace_gestion";
const ENTRY_PREFIX = "/acces/";
const MIN_KEY_LENGTH = 32;
// 400 jours = maximum qu'un navigateur accepte de garder. Renouvelé à chaque visite (ci-dessous),
// il ne s'efface donc jamais tant que la gérante ouvre /admin au moins une fois tous les 400 jours.
const MAX_COOKIE_AGE = 60 * 60 * 24 * 400;

function notFound(request: NextRequest) {
  // Même résultat que n'importe quelle adresse inconnue : page « introuvable » renvoyée en 404.
  return NextResponse.rewrite(new URL("/_porte-fermee", request.url), { status: 404 });
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

/** Le cookie contient une empreinte : la clé elle-même ne quitte jamais le serveur. */
async function gateFingerprint(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`roum-gate:${key}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function applyGuardHeaders(response: NextResponse): NextResponse {
  // L'espace de gestion n'a rien à faire dans les moteurs de recherche.
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function proxy(request: NextRequest) {
  const key = process.env.ADMIN_ACCESS_KEY ?? "";
  if (key.length < MIN_KEY_LENGTH) return notFound(request);

  const { pathname } = request.nextUrl;
  const fingerprint = await gateFingerprint(key);
  const isHttps =
    request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:";

  // 1) Entrée par le lien secret : on dépose le laissez-passer, puis on envoie vers /admin.
  if (pathname.startsWith(ENTRY_PREFIX)) {
    if (!sameText(pathname.slice(ENTRY_PREFIX.length), key)) return notFound(request);

    const host = request.headers.get("host") ?? request.nextUrl.host;
    // On garde l'adresse réellement utilisée : localhost, adresse du réseau local ou domaine.
    const response = NextResponse.redirect(`${isHttps ? "https" : "http"}://${host}/admin`, 303);
    response.headers.set("Referrer-Policy", "no-referrer");
    response.cookies.set(GATE_COOKIE, fingerprint, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/admin",
      maxAge: MAX_COOKIE_AGE,
    });
    return applyGuardHeaders(response);
  }

  // 2) Visite de /admin : sans laissez-passer valide, la page n'existe pas.
  if (!sameText(request.cookies.get(GATE_COOKIE)?.value ?? "", fingerprint)) {
    return notFound(request);
  }

  // Laissez-passer valide : on le renouvelle pour 400 jours (il ne s'éteint donc jamais à l'usage).
  const response = NextResponse.next();
  response.cookies.set(GATE_COOKIE, fingerprint, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/admin",
    maxAge: MAX_COOKIE_AGE,
  });
  return applyGuardHeaders(response);
}

export const config = {
  matcher: ["/admin", "/admin/:path*", "/acces/:path*"],
};
