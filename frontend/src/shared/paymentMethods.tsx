"use client";

import { WaveLogo, OrangeMoneyLogo, CompteMarocLogo } from "@/components/PaymentLogos";

/** Moyen de paiement de l'entreprise, tel que la direction l'a saisi dans Paramètres. */
export type PaymentKind = "MOBILE" | "BANK" | "OTHER";

export interface PaymentMethod {
  id: string;
  name: string;
  kind: PaymentKind;
  accountNumber: string;
  accountHolder: string;
  note: string;
  link: string;
  /** Logo envoyé par la direction, sinon null. */
  logoUrl: string | null;
  /** Logo d'origine du site (wave, orange, bank) quand aucune image n'a été envoyée. */
  builtinLogo: string | null;
  active: boolean;
  sortOrder: number;
}

export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = {
  MOBILE: "Mobile Money",
  BANK: "Compte bancaire",
  OTHER: "Autre",
};

/** Le bon mot pour ce qu'on copie : un numéro, un RIB… */
export function accountNumberLabel(kind: PaymentKind): string {
  if (kind === "BANK") return "RIB / IBAN";
  if (kind === "MOBILE") return "Numéro";
  return "Numéro ou référence";
}

/** Lien marchand utilisable tel quel (on ajoute https:// s'il manque). */
export function paymentLinkHref(link: string): string | undefined {
  const value = link.trim();
  if (!value) return undefined;
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/** Wave et Orange Money savent s'ouvrir directement sur le téléphone. */
export function paymentAppKey(method: Pick<PaymentMethod, "name" | "builtinLogo" | "kind">): "wave" | "orange" | null {
  if (method.kind !== "MOBILE") return null;
  const name = `${method.builtinLogo || ""} ${method.name}`.toLowerCase();
  if (name.includes("wave")) return "wave";
  if (name.includes("orange")) return "orange";
  return null;
}

/** Lignes « Wave : 07 … » pour les messages WhatsApp envoyés au client. */
export function paymentMethodLines(methods: PaymentMethod[]): string[] {
  return methods
    .filter((m) => m.active && m.accountNumber.trim())
    .map((m) => `${m.name} : ${m.accountNumber.trim()}`);
}

const INITIAL_COLORS = ["#6B5844", "#0F766E", "#1D4ED8", "#9333EA", "#B45309", "#BE123C"];

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2);
  return letters.toUpperCase();
}

/**
 * Logo d'un moyen de paiement : l'image envoyée par la direction, sinon le logo d'origine
 * (Wave, Orange Money, banque), sinon les initiales du nom sur une pastille.
 */
export function PaymentMethodLogo({
  method,
  size = 34,
}: {
  method: Pick<PaymentMethod, "name" | "logoUrl" | "builtinLogo">;
  size?: number;
}) {
  if (method.logoUrl) {
    return (
      <span
        style={{
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.28),
          overflow: "hidden",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          background: "#FFFFFF",
          border: "1px solid rgba(28, 24, 21, 0.1)",
        }}
        title={method.name}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={method.logoUrl}
          alt={method.name}
          width={size}
          height={size}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      </span>
    );
  }
  if (method.builtinLogo === "wave") return <WaveLogo size={size} />;
  if (method.builtinLogo === "orange") return <OrangeMoneyLogo size={size} />;
  if (method.builtinLogo === "bank") return <CompteMarocLogo size={size} />;

  const color = INITIAL_COLORS[[...method.name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % INITIAL_COLORS.length];
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        background: color,
        color: "#FFFFFF",
        fontWeight: 800,
        fontSize: Math.max(10, Math.round(size * 0.36)),
        letterSpacing: "0.02em",
      }}
      title={method.name}
      aria-label={method.name}
    >
      {initialsOf(method.name)}
    </span>
  );
}

const CACHE_KEY = "roum_payment_methods";

export function cachePaymentMethods(methods: PaymentMethod[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(methods));
  } catch {
    // Le cache n'est qu'un confort d'affichage.
  }
}

export function getCachedPaymentMethods(): PaymentMethod[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
