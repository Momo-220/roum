"use client";

import { useShop } from "@/shared/useShop";
import { isPastEndDate } from "@/shared/shop";

/** Copies du texte par moitié de bande : assez pour couvrir un grand écran sans trou. */
const COPIES = 8;

/**
 * Bandeau qui défile en continu avec le texte de la gérante.
 * Deux moitiés identiques glissent d'une demi-largeur : la boucle ne se voit pas.
 * Sans animation (réglage du téléphone), le texte reste fixe, centré.
 */
export function SaleMarquee({ text }: { text: string }) {
  // Environ 55 px par seconde, quelle que soit la longueur du texte.
  const seconds = Math.max(16, Math.round((COPIES * (text.length * 8 + 56)) / 55));
  const half = (
    <span className="sb-half">
      {Array.from({ length: COPIES }, (_, i) => (
        <span key={i} className="sb-item">
          {text}
        </span>
      ))}
    </span>
  );
  return (
    <div className="sb-bar" role="region" aria-label="Promotion en cours">
      <p className="sb-static">{text}</p>
      <div className="sb-track" aria-hidden="true" style={{ animationDuration: `${seconds}s` }}>
        {half}
        {half}
      </div>
      <style dangerouslySetInnerHTML={{ __html: SALE_BANNER_STYLES }} />
    </div>
  );
}

/** La bannière de la boutique : visible pendant la promotion si la gérante l'a allumée. */
export function ShopSaleBanner() {
  const { catalog } = useShop();
  const sale = catalog?.sale;
  if (!sale?.banner || isPastEndDate(sale.endsAt)) return null;
  return <SaleMarquee text={sale.banner} />;
}

const SALE_BANNER_STYLES = `
  .sb-bar { position: relative; overflow: hidden; background: #3A2A21; color: #FFFBF4; }
  .sb-static {
    position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap;
  }
  .sb-track { display: flex; width: max-content; animation: sb-scroll 40s linear infinite; }
  .sb-bar:hover .sb-track { animation-play-state: paused; }
  .sb-half { display: flex; flex-shrink: 0; }
  .sb-item {
    display: inline-flex; align-items: center; gap: 26px; padding: 11px 0 11px 26px;
    font-size: 0.86rem; font-weight: 700; letter-spacing: 0.02em; line-height: 1.2; white-space: nowrap;
  }
  .sb-item::after { content: "\\2726"; color: #D9B98C; font-size: 0.7rem; }
  @keyframes sb-scroll { from { transform: translateX(0); } to { transform: translateX(-50%); } }
  @media (prefers-reduced-motion: reduce) {
    .sb-track { display: none; }
    .sb-static {
      position: static; width: auto; height: auto; overflow: visible; clip: auto; white-space: normal;
      padding: 11px 20px; text-align: center; font-size: 0.86rem; font-weight: 700; line-height: 1.35;
    }
  }
  @media (max-width: 640px) {
    .sb-item { gap: 20px; padding: 9px 0 9px 20px; font-size: 0.8rem; }
  }
`;
