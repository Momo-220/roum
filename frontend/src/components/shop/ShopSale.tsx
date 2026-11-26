"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BadgePercent, Megaphone } from "lucide-react";
import { apiRequest } from "@/shared/api";
import { applySalePercent, formatDayMonth, formatFcfa, isPastEndDate } from "@/shared/shop";
import type { AdminCatalog, AdminSale } from "./ShopProducts";
import type { Notify } from "./ShopAdmin";
import { Switch } from "./ShopAdminUi";
import { SaleMarquee } from "./SaleBanner";

const MIN_PERCENT = 1;
const MAX_PERCENT = 90;
const PERCENT_CHOICES = [10, 15, 20, 25, 30, 40, 50];

export const DEFAULT_SALE: AdminSale = { active: false, percent: 0, endsAt: null, bannerActive: false, bannerText: "" };

interface SaleDraft {
  active: boolean;
  percent: string;
  endsAt: string;
  bannerActive: boolean;
  bannerText: string;
}

const toDraft = (sale: AdminSale): SaleDraft => ({
  active: sale.active,
  percent: sale.percent ? String(sale.percent) : "20",
  endsAt: sale.endsAt || "",
  bannerActive: sale.bannerActive,
  bannerText: sale.bannerText,
});

const sameDraft = (a: SaleDraft, b: SaleDraft) => JSON.stringify(a) === JSON.stringify(b);

/** Textes proposés pour la bannière, avec la remise et la date choisies. */
function bannerSuggestions(percent: number, endsAt: string) {
  const until = endsAt ? ` jusqu'au ${formatDayMonth(endsAt)}` : "";
  return [
    `BLACK FRIDAY · -${percent} % sur toute la boutique`,
    `-${percent} % sur tous les articles${until}`,
    `Soldes : -${percent} % sur tout${until}`,
  ];
}

/**
 * Promotion sur toute la boutique : une remise en pourcentage sur tous les prix, et une bannière
 * qui défile en haut du site tant qu'elle dure. Le serveur fait le calcul : site, panier et commande suivent.
 */
export function ShopSale({
  catalog,
  token,
  notify,
  reload,
}: {
  catalog: AdminCatalog;
  token: string | null;
  notify: Notify;
  reload: () => Promise<void>;
}) {
  const saved = catalog.sale ?? DEFAULT_SALE;
  const savedDraft = useMemo(() => toDraft(saved), [saved]);
  const [draft, setDraft] = useState<SaleDraft>(savedDraft);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const dirty = !sameDraft(draft, savedDraft);

  // Après un enregistrement, ou une modification faite sur un autre appareil, le formulaire reprend
  // les réglages enregistrés, sauf si la gérante est en train de le changer.
  const savedKey = JSON.stringify(savedDraft);
  const lastSavedKey = useRef(savedKey);
  useEffect(() => {
    const previous = lastSavedKey.current;
    lastSavedKey.current = savedKey;
    setDraft((current) => (saving.current || JSON.stringify(current) === previous ? JSON.parse(savedKey) : current));
  }, [savedKey]);

  const percent = Number(draft.percent);
  const percentValid = Number.isInteger(percent) && percent >= MIN_PERCENT && percent <= MAX_PERCENT;
  const shownPercent = percentValid ? percent : 20;
  const today = new Date().toISOString().slice(0, 10);

  const onSale = catalog.products.filter((p) => p.isActive);
  const example = onSale.find((p) => p.priceFcfa > 0);
  const suggestions = bannerSuggestions(shownPercent, draft.endsAt);
  const previewText = draft.bannerText.trim() || suggestions[0];

  const status = saved.active
    ? catalog.saleRunning
      ? { tone: "on", label: `En cours · -${saved.percent} %` }
      : { tone: "ended", label: saved.endsAt ? `Terminée le ${formatDayMonth(saved.endsAt)}` : "Arrêtée" }
    : { tone: "off", label: "Désactivée" };

  const set = (patch: Partial<SaleDraft>) =>
    setDraft((d) => {
      const next = { ...d, ...patch };
      // Un texte proposé suit la remise et la date ; un texte écrit à la main ne bouge pas.
      const suggestionFor = (s: SaleDraft) => {
        const p = Number(s.percent);
        return bannerSuggestions(Number.isInteger(p) && p >= MIN_PERCENT && p <= MAX_PERCENT ? p : 20, s.endsAt);
      };
      const index = suggestionFor(d).indexOf(d.bannerText);
      if (index >= 0 && patch.bannerText === undefined) next.bannerText = suggestionFor(next)[index];
      return next;
    });

  const toggleBanner = (on: boolean) => set({ bannerActive: on, bannerText: on && !draft.bannerText.trim() ? suggestions[0] : draft.bannerText });

  const save = async () => {
    if (!percentValid) {
      notify(`Indiquez une remise entre ${MIN_PERCENT} et ${MAX_PERCENT} %.`, "Promotion", "error");
      return;
    }
    if (draft.active && isPastEndDate(draft.endsAt)) {
      notify("La date de fin est déjà passée : choisissez une date à venir.", "Promotion", "error");
      return;
    }
    setBusy(true);
    saving.current = true;
    try {
      await apiRequest("/api/admin/shop/sale", {
        method: "PUT",
        token,
        body: {
          active: draft.active,
          percent,
          endsAt: draft.endsAt || null,
          bannerActive: draft.bannerActive,
          bannerText: draft.bannerText.trim(),
        },
      });
      notify(
        draft.active
          ? `Promotion en ligne : -${percent} % sur toute la boutique${draft.endsAt ? `, jusqu'au ${formatDayMonth(draft.endsAt)}` : ""}.`
          : "Promotion arrêtée : les prix normaux sont revenus.",
        "Promotion"
      );
      await reload();
    } catch (err: any) {
      notify(err?.message || "La promotion n'a pas pu être enregistrée.", "Promotion", "error");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="ps-root">
      <div className="ps-grid">
        <section className="sa-card">
          <div className="sa-card-head">
            <h3>
              <BadgePercent size={17} /> Promotion sur toute la boutique
            </h3>
            <span className={`ps-status ${status.tone}`}>{status.label}</span>
          </div>
          <p className="sa-hint">
            Une remise en pourcentage sur tous les articles, par exemple pour le Black Friday. Les prix remisés se calculent tout seuls, sur le site, dans
            le panier et dans la commande.
          </p>

          <Switch checked={draft.active} onChange={(active) => set({ active })} label="Activer la promotion" />

          <div className={`ps-settings ${draft.active ? "" : "muted"}`}>
            <div className="ps-fields">
              <label className="sa-field">
                <span>Remise</span>
                <span className="ps-percent">
                  <input
                    className="input-clean"
                    inputMode="numeric"
                    maxLength={2}
                    value={draft.percent}
                    onChange={(e) => set({ percent: e.target.value.replace(/[^\d]/g, "") })}
                    aria-invalid={!percentValid}
                    aria-label="Remise en pourcentage"
                  />
                  <b>%</b>
                </span>
              </label>
              <label className="sa-field">
                <span>Jusqu&apos;au (facultatif)</span>
                <input className="input-clean" type="date" min={today} value={draft.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />
              </label>
            </div>

            <div className="sa-chips ps-chips" aria-label="Remises courantes">
              {PERCENT_CHOICES.map((p) => (
                <button key={p} type="button" className={`sa-chip ${percent === p ? "active" : ""}`} onClick={() => set({ percent: String(p) })}>
                  -{p} %
                </button>
              ))}
            </div>

            <div className="ps-example">
              {example ? (
                <p>
                  <span className="sa-muted">Exemple · {example.name}</span>
                  <span className="ps-prices">
                    <s>{formatFcfa(example.priceFcfa)}</s>
                    <strong>{formatFcfa(applySalePercent(example.priceFcfa, shownPercent))}</strong>
                  </span>
                </p>
              ) : null}
              <p className="sa-hint">
                S&apos;applique aux {onSale.length} article{onSale.length > 1 ? "s" : ""} en vente, à chaque taille et capacité.
                {draft.endsAt ? ` S'arrête toute seule le ${formatDayMonth(draft.endsAt)} au soir.` : " Sans date de fin, elle dure jusqu'à ce que vous l'arrêtiez."}{" "}
                Un article qui a déjà son propre prix promo garde le plus bas des deux prix.
              </p>
            </div>
          </div>
        </section>

        <section className="sa-card">
          <div className="sa-card-head">
            <h3>
              <Megaphone size={17} /> Bannière défilante
            </h3>
          </div>
          <p className="sa-hint">Un bandeau qui défile en haut de toutes les pages de la boutique pendant la promotion. Il disparaît tout seul à la fin.</p>

          <Switch checked={draft.bannerActive} onChange={toggleBanner} label="Afficher la bannière pendant la promotion" />

          <div className={`ps-settings ${draft.bannerActive ? "" : "muted"}`}>
            <label className="sa-field">
              <span>
                Texte de la bannière <em className="ps-count">{draft.bannerText.length}/160</em>
              </span>
              <input
                className="input-clean"
                maxLength={160}
                placeholder={suggestions[0]}
                value={draft.bannerText}
                onChange={(e) => set({ bannerText: e.target.value })}
              />
            </label>
            <div className="sa-chips ps-chips ps-suggestions" aria-label="Textes proposés">
              {suggestions.map((text) => (
                <button key={text} type="button" className={`sa-chip ${draft.bannerText === text ? "active" : ""}`} onClick={() => set({ bannerText: text })}>
                  {text}
                </button>
              ))}
            </div>
            <div className="ps-preview">
              <span className="sa-muted">Aperçu</span>
              <SaleMarquee text={previewText} />
            </div>
          </div>
        </section>
      </div>

      <div className={`ps-actions ${dirty ? "dirty" : ""}`}>
        <span className="sa-muted">{dirty ? "Modifications non enregistrées" : "Tout est enregistré"}</span>
        <button type="button" className="sa-btn soft" onClick={() => setDraft(savedDraft)} disabled={!dirty || busy}>
          Annuler
        </button>
        <button type="button" className="sa-btn" onClick={save} disabled={!dirty || busy}>
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>

      <style dangerouslySetInnerHTML={{ __html: SHOP_SALE_STYLES }} />
    </div>
  );
}

const SHOP_SALE_STYLES = `
  .ps-root { display: grid; gap: 16px; }
  .ps-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .ps-grid .sa-card h3 { display: inline-flex; align-items: center; gap: 8px; }
  .ps-status { display: inline-flex; align-items: center; gap: 6px; padding: 4px 11px; border-radius: 9999px; font-size: 0.74rem; font-weight: 800; background: #F3EBDF; color: #6B5844; }
  .ps-status::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: 0.6; }
  .ps-status.on { background: #3A2A21; color: #FFFBF4; }
  .ps-status.on::before { background: #7CD08B; opacity: 1; }
  .ps-status.ended { background: #FBEAEA; color: #A12B2B; }
  .ps-settings { display: grid; gap: 12px; transition: opacity 0.15s ease; }
  .ps-settings.muted { opacity: 0.55; }
  .ps-fields { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); gap: 10px; }
  .ps-percent { position: relative; display: block; }
  .ps-percent .input-clean { width: 100%; padding-right: 34px; font-size: 1.05rem; font-weight: 800; font-variant-numeric: tabular-nums; }
  .ps-percent b { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); color: #8C7D75; font-weight: 800; pointer-events: none; }
  .ps-percent .input-clean[aria-invalid="true"] { border-color: #E3A6A6; }
  .ps-chips { flex-wrap: wrap; overflow: visible; }
  .ps-suggestions .sa-chip { white-space: normal; text-align: left; height: auto; min-height: 32px; padding-top: 6px; padding-bottom: 6px; line-height: 1.3; }
  .ps-example { display: grid; gap: 8px; padding: 14px; border-radius: 14px; background: #FAF5F0; }
  .ps-example p { margin: 0; }
  .ps-example > p:first-child { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 12px; }
  .ps-prices { display: inline-flex; align-items: baseline; gap: 8px; font-variant-numeric: tabular-nums; }
  .ps-prices s { color: #8C7D75; font-size: 0.84rem; }
  .ps-prices strong { color: #1B1411; font-size: 1rem; }
  .ps-count { margin-left: 6px; font-style: normal; font-weight: 600; color: #A99A90; }
  .ps-preview { display: grid; gap: 6px; }
  .ps-preview .sb-bar { border-radius: 12px; }
  .ps-actions { display: flex; align-items: center; justify-content: flex-end; gap: 10px; padding: 10px 12px 10px 18px; border-radius: 9999px; background: rgba(255, 255, 255, 0.96); border: 1px solid #EFE6D9; box-shadow: 0 14px 30px -22px rgba(58, 42, 33, 0.6); }
  .ps-actions .sa-muted { margin-right: auto; }
  /* La barre reste à portée de main seulement quand il y a quelque chose à enregistrer. */
  .ps-actions.dirty { position: sticky; bottom: 12px; z-index: 5; border-color: #D9CBB8; }
  .ps-actions.dirty .sa-muted { color: #8A5A1F; font-weight: 700; }
  .ps-actions .sa-btn:disabled { cursor: default; }
  @media (max-width: 1000px) {
    .ps-grid { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 520px) {
    .ps-fields { grid-template-columns: minmax(0, 1fr); }
    .ps-actions { border-radius: 18px; flex-wrap: wrap; padding: 12px; }
    .ps-actions .sa-muted { width: 100%; }
    .ps-actions .sa-btn { flex: 1; justify-content: center; }
  }
`;
