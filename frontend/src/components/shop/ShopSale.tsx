"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BadgePercent, Megaphone, Search, ShoppingBag, Store, Tags } from "lucide-react";
import { apiRequest, friendlyError } from "@/shared/api";
import { applySalePercent, formatDayMonth, formatFcfa, isPastEndDate, shopImageUrl } from "@/shared/shop";
import type { AdminCatalog, AdminProduct, AdminSale, SaleScope } from "./ShopProducts";
import type { Notify } from "./ShopAdmin";
import { Switch } from "./ShopAdminUi";
import { SaleMarquee } from "./SaleBanner";

const MIN_PERCENT = 1;
const MAX_PERCENT = 90;
const PERCENT_CHOICES = [5, 10, 15, 20, 25, 30, 40, 50];

export const DEFAULT_SALE: AdminSale = { active: false, percent: 0, endsAt: null, bannerActive: false, bannerText: "", scope: "ALL", targets: [] };

const SCOPES: Array<{ id: SaleScope; label: string; icon: typeof Store }> = [
  { id: "ALL", label: "Toute la boutique", icon: Store },
  { id: "CATEGORIES", label: "Des catégories", icon: Tags },
  { id: "PRODUCTS", label: "Des articles", icon: ShoppingBag },
];

interface SaleDraft {
  active: boolean;
  percent: string;
  endsAt: string;
  bannerActive: boolean;
  bannerText: string;
  scope: SaleScope;
  /** Catégories ou articles choisis, triés pour comparer facilement. */
  targets: string[];
}

const toDraft = (sale: AdminSale): SaleDraft => ({
  active: sale.active,
  percent: sale.percent ? String(sale.percent) : "20",
  endsAt: sale.endsAt || "",
  bannerActive: sale.bannerActive,
  bannerText: sale.bannerText,
  scope: sale.scope || "ALL",
  targets: [...(sale.targets || [])].sort(),
});

const sameDraft = (a: SaleDraft, b: SaleDraft) => JSON.stringify(a) === JSON.stringify(b);

/** Ce qui part au serveur : le texte sans espaces autour, la remise sans zéro devant. */
const normalize = (d: SaleDraft): SaleDraft => ({
  ...d,
  percent: d.percent ? String(Number(d.percent)) : d.percent,
  bannerText: d.bannerText.trim(),
  targets: [...d.targets].sort(),
});

/** Textes proposés pour la bannière, avec la remise, la date et les articles choisis. */
function bannerSuggestions(percent: number, endsAt: string, scope: SaleScope) {
  const until = endsAt ? ` jusqu'au ${formatDayMonth(endsAt)}` : "";
  if (scope !== "ALL") {
    return [
      `BLACK FRIDAY · -${percent} % sur une sélection d'articles`,
      `-${percent} % sur une sélection d'articles${until}`,
      `Soldes : jusqu'à -${percent} %${until}`,
    ];
  }
  return [
    `BLACK FRIDAY · -${percent} % sur toute la boutique`,
    `-${percent} % sur tous les articles${until}`,
    `Soldes : -${percent} % sur tout${until}`,
  ];
}

/** L'article est-il concerné par la promotion réglée dans le formulaire ? */
function inSale(p: AdminProduct, d: Pick<SaleDraft, "scope" | "targets">) {
  if (d.scope === "ALL") return true;
  if (d.scope === "CATEGORIES") return Boolean(p.categoryId && d.targets.includes(p.categoryId));
  return d.targets.includes(p.id);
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
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [query, setQuery] = useState("");
  // Rien n'est écrit tant que la gérante n'a rien changé (ouvrir l'onglet ne modifie pas la boutique).
  const touched = useRef(false);
  // Un interrupteur s'enregistre tout de suite ; une saisie, quand elle marque une pause.
  const nextDelay = useRef(0);
  const sentKey = useRef<string | null>(null);

  // Après un enregistrement, ou une modification faite sur un autre appareil, le formulaire reprend
  // les réglages enregistrés, sauf si la gérante est en train d'écrire autre chose.
  const savedKey = JSON.stringify(savedDraft);
  const lastSavedKey = useRef(savedKey);
  useEffect(() => {
    const previous = lastSavedKey.current;
    lastSavedKey.current = savedKey;
    setDraft((current) => {
      const key = JSON.stringify(normalize(current));
      return key === previous || key === sentKey.current ? JSON.parse(savedKey) : current;
    });
  }, [savedKey]);

  const percent = Number(draft.percent);
  const percentValid = Number.isInteger(percent) && percent >= MIN_PERCENT && percent <= MAX_PERCENT;
  // Pendant une saisie impossible (ex. 95), l'exemple garde la remise en vigueur.
  const shownPercent = percentValid ? percent : saved.percent || 20;
  const today = new Date().toISOString().slice(0, 10);

  const onSale = catalog.products.filter((p) => p.isActive);
  const affected = onSale.filter((p) => inSale(p, draft));
  const example = affected.find((p) => p.priceFcfa > 0);
  const suggestions = bannerSuggestions(shownPercent, draft.endsAt, draft.scope);
  const previewText = draft.bannerText.trim() || suggestions[0];
  const categoryName = (id: string | null) => catalog.categories.find((c) => c.id === id)?.name || "Sans catégorie";
  const countByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of catalog.products) if (p.categoryId) counts.set(p.categoryId, (counts.get(p.categoryId) || 0) + 1);
    return counts;
  }, [catalog.products]);
  const words = query.trim().toLowerCase();
  const listed = catalog.products.filter((p) => !words || p.name.toLowerCase().includes(words) || categoryName(p.categoryId).toLowerCase().includes(words));

  const percentError = draft.percent && !percentValid ? `Entre ${MIN_PERCENT} et ${MAX_PERCENT} %` : "";
  const dateError = draft.active && isPastEndDate(draft.endsAt) ? "Cette date est passée : choisissez une date à venir." : "";
  const targetsError =
    draft.active && draft.scope !== "ALL" && draft.targets.length === 0
      ? draft.scope === "CATEGORIES"
        ? "Choisissez au moins une catégorie."
        : "Choisissez au moins un article."
      : "";
  const blocker = !percentValid ? "corrigez la remise" : dateError ? "corrigez la date" : targetsError ? (draft.scope === "CATEGORIES" ? "choisissez des catégories" : "choisissez des articles") : "";

  // L'étiquette suit l'interrupteur : jamais « Désactivée » quand elle est allumée à l'écran.
  const status =
    draft.active && !saved.active
      ? blocker
        ? { tone: "warn", label: `Pas encore active · ${blocker}` }
        : { tone: "off", label: "Activation…" }
      : !draft.active && saved.active
        ? { tone: "off", label: "Arrêt…" }
        : saved.active
          ? catalog.saleRunning
            ? { tone: "on", label: `En cours · -${saved.percent} %` }
            : { tone: "ended", label: saved.endsAt ? `Terminée le ${formatDayMonth(saved.endsAt)}` : "Arrêtée" }
          : { tone: "off", label: "Désactivée" };

  const bannerStatus = !saved.bannerActive
    ? { tone: "off", label: "Masquée" }
    : catalog.saleRunning
      ? { tone: "on", label: "Affichée" }
      : { tone: "off", label: "S'affichera avec la promotion" };

  /** `delay` : 0 pour un interrupteur, une courte pause pour une saisie ou une série de cases cochées. */
  const set = (patch: Partial<SaleDraft>, delay = 0) => {
    touched.current = true;
    nextDelay.current = delay;
    setDraft((d) => {
      const next = { ...d, ...patch };
      // Un texte proposé suit la remise et la date ; un texte écrit à la main ne bouge pas.
      const suggestionFor = (s: SaleDraft) => {
        const p = Number(s.percent);
        return bannerSuggestions(Number.isInteger(p) && p >= MIN_PERCENT && p <= MAX_PERCENT ? p : 20, s.endsAt, s.scope);
      };
      const index = suggestionFor(d).indexOf(d.bannerText);
      if (index >= 0 && patch.bannerText === undefined) next.bannerText = suggestionFor(next)[index];
      return next;
    });
  };

  const toggleBanner = (on: boolean) => set({ bannerActive: on, bannerText: on && !draft.bannerText.trim() ? suggestions[0] : draft.bannerText });

  // Changer de choix repart de la sélection enregistrée pour ce choix-là, sinon d'une sélection vide.
  const chooseScope = (scope: SaleScope) =>
    scope !== draft.scope && set({ scope, targets: scope === savedDraft.scope ? savedDraft.targets : [] });

  const toggleTarget = (id: string) =>
    set({ targets: draft.targets.includes(id) ? draft.targets.filter((t) => t !== id) : [...draft.targets, id] }, 700);

  const pickListed = (on: boolean) => {
    const ids = new Set(listed.map((p) => p.id));
    set({ targets: on ? [...new Set([...draft.targets, ...ids])] : draft.targets.filter((t) => !ids.has(t)) }, 700);
  };

  // Enregistrement automatique : chaque changement valable part tout seul, sans bouton.
  useEffect(() => {
    if (!touched.current || !percentValid || dateError || targetsError) return;
    const wanted = normalize(draft);
    if (sameDraft(wanted, savedDraft)) return;
    const timer = setTimeout(async () => {
      const before = savedDraft;
      sentKey.current = JSON.stringify(wanted);
      setSaveState("saving");
      try {
        await apiRequest("/api/admin/shop/sale", {
          method: "PUT",
          token,
          body: {
            active: wanted.active,
            percent: Number(wanted.percent),
            endsAt: wanted.endsAt || null,
            bannerActive: wanted.bannerActive,
            bannerText: wanted.bannerText,
            scope: wanted.scope,
            targets: wanted.scope === "ALL" ? [] : wanted.targets,
          },
        });
        // Un message seulement quand la boutique change pour les clients : promo ou bannière allumée, éteinte.
        if (wanted.active !== before.active) {
          notify(
            wanted.active
              ? `Promotion en ligne : -${wanted.percent} % ${
                  wanted.scope === "ALL" ? "sur toute la boutique" : `sur ${affected.length} article${affected.length > 1 ? "s" : ""}`
                }${wanted.endsAt ? `, jusqu'au ${formatDayMonth(wanted.endsAt)}` : ""}.`
              : "Promotion arrêtée : les prix normaux sont revenus.",
            "Promotion"
          );
        } else if (wanted.bannerActive !== before.bannerActive) {
          notify(wanted.bannerActive ? "La bannière s'affichera pendant la promotion." : "La bannière est retirée.", "Promotion");
        }
        setSaveState("saved");
        await reload();
      } catch (err) {
        setSaveState("idle");
        notify(friendlyError(err, "La promotion n'a pas pu être enregistrée. Réessayez dans un instant."), "Promotion", "error");
      }
    }, nextDelay.current);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, savedKey]);

  // « Enregistré » s'efface après quelques secondes.
  useEffect(() => {
    if (saveState !== "saved") return;
    const timer = setTimeout(() => setSaveState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [saveState]);

  return (
    <div className="ps-root">
      <div className="ps-grid">
        <section className="sa-card ps-card">
          <div className="ps-head">
            <h3>
              <BadgePercent size={17} /> Promotion
            </h3>
            <span className={`ps-status ${status.tone}`}>{status.label}</span>
          </div>
          <p className="sa-hint">
            Une remise en pourcentage, sur toute la boutique ou sur les articles de votre choix, par exemple pour le Black Friday. Les prix remisés se
            calculent tout seuls, sur le site, dans le panier et dans la commande.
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
                    onChange={(e) => set({ percent: e.target.value.replace(/[^\d]/g, "") }, 900)}
                    aria-invalid={!percentValid}
                    aria-label="Remise en pourcentage"
                  />
                  <b>%</b>
                </span>
                {percentError && <small className="ps-field-note">{percentError}</small>}
              </label>
              <label className="sa-field">
                <span>Jusqu&apos;au (facultatif)</span>
                <input className="input-clean" type="date" min={today} value={draft.endsAt} onChange={(e) => set({ endsAt: e.target.value }, 900)} />
                {dateError && <small className="ps-field-note">{dateError}</small>}
              </label>
            </div>

            <div className="sa-chips ps-chips" aria-label="Remises courantes">
              {PERCENT_CHOICES.map((p) => (
                <button key={p} type="button" className={`sa-chip ${percent === p ? "active" : ""}`} onClick={() => set({ percent: String(p) })}>
                  -{p} %
                </button>
              ))}
            </div>

            <div className="ps-target">
              <span className="ps-label">S&apos;applique à</span>
              <div className="ps-scopes" role="radiogroup" aria-label="Articles concernés">
                {SCOPES.map(({ id, label, icon: Icon }) => (
                  <button key={id} type="button" role="radio" aria-checked={draft.scope === id} className={`ps-scope ${draft.scope === id ? "active" : ""}`} onClick={() => chooseScope(id)}>
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {draft.scope === "CATEGORIES" &&
                (catalog.categories.length === 0 ? (
                  <p className="sa-hint">Vous n&apos;avez pas encore de catégorie. Créez-en dans « Catégories &amp; livraison ».</p>
                ) : (
                  <div className="ps-cats">
                    {catalog.categories.map((c) => (
                      <button key={c.id} type="button" aria-pressed={draft.targets.includes(c.id)} className={`sa-chip ${draft.targets.includes(c.id) ? "active" : ""}`} onClick={() => toggleTarget(c.id)}>
                        {c.name}
                        <span className="ps-chip-count">{countByCategory.get(c.id) || 0}</span>
                      </button>
                    ))}
                  </div>
                ))}

              {draft.scope === "PRODUCTS" && (
                <div className="ps-picker">
                  <div className="ps-picker-bar">
                    <label className="ps-search">
                      <Search size={15} />
                      <input className="input-clean" placeholder="Chercher un article" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Chercher un article" />
                    </label>
                    <button type="button" className="sa-link" onClick={() => pickListed(true)} disabled={listed.length === 0}>
                      Tout cocher
                    </button>
                    <button type="button" className="sa-link" onClick={() => pickListed(false)} disabled={draft.targets.length === 0}>
                      Tout décocher
                    </button>
                  </div>
                  <div className="ps-list" role="group" aria-label="Articles en promotion">
                    {listed.length === 0 ? (
                      <p className="sa-hint ps-list-empty">{catalog.products.length ? "Aucun article ne correspond." : "Aucun article dans la boutique pour l'instant."}</p>
                    ) : (
                      listed.map((p) => {
                        const on = draft.targets.includes(p.id);
                        return (
                          <label key={p.id} className={`ps-item ${on ? "on" : ""}`}>
                            <input type="checkbox" checked={on} onChange={() => toggleTarget(p.id)} />
                            <span className="ps-thumb">{p.images[0] ? <img src={shopImageUrl(p.images[0])} alt="" loading="lazy" /> : p.name.slice(0, 1)}</span>
                            <span className="ps-item-text">
                              <strong>{p.name}</strong>
                              <small>
                                {categoryName(p.categoryId)}
                                {p.isActive ? "" : " · masqué"}
                              </small>
                            </span>
                            <span className="ps-prices">
                              {on ? (
                                <>
                                  <s>{formatFcfa(p.priceFcfa)}</s>
                                  <strong>{formatFcfa(applySalePercent(p.priceFcfa, shownPercent))}</strong>
                                </>
                              ) : (
                                <strong className="ps-normal">{formatFcfa(p.priceFcfa)}</strong>
                              )}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
              {targetsError && <small className="ps-field-note">{targetsError}</small>}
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
                {affected.length === 0
                  ? draft.scope === "ALL"
                    ? "Aucun article n'est en vente pour l'instant."
                    : "Aucun article en vente n'est encore choisi."
                  : affected.length === 1
                    ? "S'applique à 1 article en vente, à chaque taille et capacité."
                    : `S'applique à ${affected.length} articles en vente, à chaque taille et capacité.`}
                {draft.endsAt ? ` S'arrête toute seule le ${formatDayMonth(draft.endsAt)} au soir.` : " Sans date de fin, elle dure jusqu'à ce que vous l'arrêtiez."}{" "}
                Un article qui a déjà son propre prix promo garde le plus bas des deux prix.
              </p>
            </div>
          </div>
        </section>

        <section className="sa-card ps-card">
          <div className="ps-head">
            <h3>
              <Megaphone size={17} /> Bannière défilante
            </h3>
            <span className={`ps-status ${bannerStatus.tone}`}>{bannerStatus.label}</span>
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
                onChange={(e) => set({ bannerText: e.target.value }, 900)}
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

      <p className={`ps-autosave ${saveState}`} role="status">
        {saveState === "saving" ? "Enregistrement…" : saveState === "saved" ? "✓ Enregistré" : "Vos changements s'enregistrent tout seuls."}
      </p>

      <style dangerouslySetInnerHTML={{ __html: SHOP_SALE_STYLES }} />
    </div>
  );
}

const SHOP_SALE_STYLES = `
  .ps-root { display: grid; gap: 16px; }
  /* Les deux cartes partagent les mêmes lignes : titre, texte, interrupteur et réglages tombent à la même hauteur. */
  .ps-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: auto auto auto 1fr; column-gap: 16px; align-items: stretch; }
  .ps-card { grid-row: span 4; grid-template-rows: subgrid; row-gap: 14px; }
  .ps-head { display: grid; justify-items: start; gap: 8px; }
  .ps-head h3 { display: inline-flex; align-items: center; gap: 8px; }
  .ps-status { display: inline-flex; align-items: center; gap: 6px; padding: 4px 11px; border-radius: 9999px; font-size: 0.74rem; font-weight: 800; background: #F3EBDF; color: #6B5844; }
  .ps-status::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: 0.6; }
  .ps-status.on { background: #3A2A21; color: #FFFBF4; }
  .ps-status.on::before { background: #7CD08B; opacity: 1; }
  .ps-status.ended { background: #FBEAEA; color: #A12B2B; }
  .ps-status.warn { background: #FFF2DC; color: #8A5A1F; }
  .ps-target { display: grid; gap: 10px; }
  .ps-label { font-size: 0.76rem; font-weight: 700; color: var(--text-secondary); }
  .ps-scopes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .ps-scope { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 8px 10px; border: 1px solid #EFE6D9; border-radius: 14px; background: #FFFFFF; color: #3A2A21; font: inherit; font-size: 0.84rem; font-weight: 700; line-height: 1.2; text-align: center; cursor: pointer; transition: border-color 0.15s ease, background 0.15s ease; }
  .ps-scope:hover { border-color: #D9CBB8; }
  .ps-scope.active { border-color: #3A2A21; background: #FBF6EC; }
  .ps-cats { display: flex; flex-wrap: wrap; gap: 8px; }
  .ps-chip-count { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 9999px; background: #F3EBDF; color: #6B5844; display: inline-flex; align-items: center; justify-content: center; font-size: 0.72rem; }
  .sa-chip.active .ps-chip-count { background: #FFFBF4; color: #3A2A21; }
  .ps-picker { display: grid; gap: 8px; }
  .ps-picker-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
  .ps-search { position: relative; flex: 1; min-width: 180px; display: block; color: #8C7D75; }
  .ps-search svg { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); pointer-events: none; }
  .ps-search .input-clean { width: 100%; height: 42px; box-sizing: border-box; padding-left: 38px; }
  .ps-list { display: grid; max-height: 320px; overflow-y: auto; border: 1px solid #EFE6D9; border-radius: 14px; background: #FFFFFF; }
  .ps-list-empty { padding: 16px; text-align: center; }
  .ps-item { display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 10px 14px; border-bottom: 1px solid #F3EBDF; cursor: pointer; transition: background 0.12s ease; }
  .ps-item:last-child { border-bottom: 0; }
  .ps-item:hover { background: #FBF8F3; }
  .ps-item.on { background: #FBF6EC; }
  .ps-item input { width: 18px; height: 18px; margin: 0; accent-color: #3A2A21; cursor: pointer; }
  .ps-thumb { width: 40px; height: 40px; border-radius: 10px; overflow: hidden; background: #F3EBDF; color: #8C7D75; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; text-transform: uppercase; }
  .ps-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .ps-item-text { display: grid; gap: 2px; min-width: 0; }
  .ps-item-text strong { font-size: 0.88rem; color: #1B1411; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ps-item-text small { font-size: 0.74rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ps-item .ps-prices { flex-direction: column; align-items: flex-end; gap: 0; }
  .ps-item .ps-prices strong { font-size: 0.88rem; }
  .ps-item .ps-prices .ps-normal { color: #5C4F48; font-weight: 600; }
  .ps-settings { display: grid; gap: 12px; transition: opacity 0.15s ease; }
  .ps-settings.muted { opacity: 0.55; }
  .ps-fields { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); gap: 10px; align-items: start; }
  .ps-fields .sa-field { align-content: start; }
  .ps-fields .input-clean { height: 48px; box-sizing: border-box; }
  .ps-percent { position: relative; display: block; }
  .ps-percent .input-clean { width: 100%; padding-right: 34px; font-size: 1.05rem; font-weight: 800; font-variant-numeric: tabular-nums; }
  .ps-percent b { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); color: #8C7D75; font-weight: 800; pointer-events: none; }
  .ps-percent .input-clean[aria-invalid="true"] { border-color: #E3A6A6; }
  /* Boutons en grille régulière : mêmes largeurs, rangées complètes. */
  .ps-settings .ps-chips { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; overflow: visible; padding: 0; }
  .ps-settings .ps-chips .sa-chip { width: 100%; justify-content: center; }
  .ps-settings .ps-suggestions { grid-template-columns: minmax(0, 1fr); }
  .ps-settings .ps-suggestions .sa-chip { justify-content: flex-start; white-space: normal; text-align: left; height: auto; min-height: 40px; padding-top: 8px; padding-bottom: 8px; line-height: 1.3; }
  .ps-example { display: grid; gap: 8px; padding: 14px; border-radius: 14px; background: #FAF5F0; }
  .ps-example p { margin: 0; }
  .ps-example > p:first-child { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px 12px; }
  .ps-prices { display: inline-flex; align-items: baseline; gap: 8px; font-variant-numeric: tabular-nums; }
  .ps-prices s { color: #8C7D75; font-size: 0.84rem; }
  .ps-prices strong { color: #1B1411; font-size: 1rem; }
  .ps-field-note { font-size: 0.76rem; font-weight: 600; color: #A12B2B; }
  .ps-autosave { margin: 0; text-align: center; font-size: 0.8rem; font-weight: 600; color: var(--text-muted); transition: color 0.2s ease; }
  .ps-autosave.saved { color: #2F7A45; }
  .ps-count { margin-left: 6px; font-style: normal; font-weight: 600; color: #A99A90; }
  .ps-preview { display: grid; gap: 6px; }
  .ps-preview .sb-bar { border-radius: 12px; }
  @media (max-width: 1000px) {
    .ps-grid { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; row-gap: 16px; }
    .ps-card { grid-row: auto; grid-template-rows: none; }
  }
  @media (max-width: 520px) {
    .ps-fields { grid-template-columns: minmax(0, 1fr); }
    .ps-scope { flex-direction: column; gap: 4px; font-size: 0.78rem; }
    .ps-item { gap: 10px; padding: 10px 12px; }
        }
`;
