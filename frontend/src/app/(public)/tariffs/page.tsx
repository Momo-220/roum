"use client";

import { usePublicCatalog } from "@/shared/usePublicCatalog";
import { siteText } from "@/shared/siteContent";
import { getSupportPhoneDigits } from "@/shared";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Plane,
  Ship,
  Download,
  Printer,
  ArrowRight,
  Package,
} from "lucide-react";
import { CircularFlag } from "@/components/CircularFlag";
import { GaugeControl } from "@/components/GaugeControl";
import { WhatsAppButton } from "@/components/WhatsAppButton";
import { ScrollReveal } from "@/components/ScrollReveal";
import type { OfficialTariff } from "@/shared";
import {
  formatTariffPrice,
  isSeaTariff,
  isUnitTariff,
  isVolumeTariff,
  listDestinations,
  listOrigins,
  originShortLabel,
  routeTariffs,
  sameCountry,
  tariffDelay,
  tariffName,
  tariffRate,
  tariffTotal,
  tariffUnit,
} from "@/shared/tariffCatalog";
import {
  RoumReceiptData,
  downloadOfficialReceiptPdf,
  printOfficialReceipt,
  buildClientReceiptWhatsAppUrl,
} from "@/utils/receiptPdf";

export default function TariffsPage() {
  const { tariffs, tariffsLoaded, settings } = usePublicCatalog();

  // Départs, destinations et formules viennent uniquement des tarifs saisis dans l'admin.
  const origins = useMemo(() => listOrigins(tariffs), [tariffs]);
  const [origin, setOrigin] = useState("Chine");
  const [destination, setDestination] = useState("Côte d'Ivoire");
  const [tariffId, setTariffId] = useState("");
  const [weight, setWeight] = useState(5);
  const [cbm, setCbm] = useState(0.5);
  const [docCount, setDocCount] = useState(1);

  const destinations = useMemo(() => listDestinations(tariffs, origin), [tariffs, origin]);
  const formulas = useMemo(() => routeTariffs(tariffs, origin, destination), [tariffs, origin, destination]);
  const selected = formulas.find((t) => t.id === tariffId) || formulas[0] || null;

  // Un départ, une destination ou une formule retirés par l'admin laissent la place au premier encore proposé.
  useEffect(() => {
    if (tariffsLoaded && origins.length > 0 && !origins.some((o) => sameCountry(o, origin))) setOrigin(origins[0]!);
  }, [tariffsLoaded, origins, origin]);

  useEffect(() => {
    if (tariffsLoaded && destinations.length > 0 && !destinations.some((d) => sameCountry(d, destination))) {
      setDestination(destinations[0]!);
    }
  }, [tariffsLoaded, destinations, destination]);

  useEffect(() => {
    if (formulas.length > 0 && !formulas.some((t) => t.id === tariffId)) setTariffId(formulas[0]!.id);
  }, [formulas, tariffId]);

  const handleOriginChange = (newOrigin: string) => {
    setOrigin(newOrigin);
    const next = listDestinations(tariffs, newOrigin);
    if (next.length > 0 && !next.some((d) => sameCountry(d, destination))) setDestination(next[0]!);
  };

  const quantityKind: "volume" | "units" | "weight" = !selected
    ? "weight"
    : isVolumeTariff(selected)
    ? "volume"
    : isUnitTariff(selected)
    ? "units"
    : "weight";
  const quantity = quantityKind === "volume" ? cbm : quantityKind === "units" ? docCount : weight;
  const quantityUnit = quantityKind === "volume" ? "m³" : quantityKind === "units" ? "unité(s)" : "kg";

  const estimate = selected
    ? {
        amountFcfa: tariffTotal(selected, quantity),
        duration: tariffDelay(selected) || "Délai confirmé par l'agence",
        label: tariffName(selected),
        rateFormatted: formatTariffPrice(selected),
        mode: (isSeaTariff(selected) ? "SEA" : "AIR") as "SEA" | "AIR",
      }
    : {
        amountFcfa: 0,
        duration: "",
        label: "",
        rateFormatted: "",
        mode: "AIR" as const,
      };

  const getQuoteReceiptData = (): RoumReceiptData => {
    const qtyDesc = quantityKind === "volume" ? `${cbm} m³ (CBM)` : quantityKind === "units" ? `${docCount} unité(s)` : `${weight} kg`;

    return {
      receiptTitle: "DEVIS OFFICIEL DE TRANSIT & DÉDOUANEMENT",
      reference: `DEVIS-${new Date().toISOString().slice(0, 16).replace(/\D/g, "")}`,
      date: new Date().toLocaleDateString("fr-FR", {
        day: "2-digit",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
      clientName: "",
      clientPhone: "",
      origin,
      destination,
      optionType: "devis_tarif",
      transportMode: `${estimate.label} (${estimate.rateFormatted}) — Délai : ${estimate.duration}`,
      weightOrVolume: qtyDesc,
      shippingFeeFcfa: estimate.amountFcfa,
      grandTotalFcfa: estimate.amountFcfa,
      paymentMethodLabel: "Paiement selon les moyens indiqués par ROUM TRANSIT (douane comprise)",
      supportPhone: settings.whatsapp_official_number,
    };
  };

  // Le formulaire d'envoi reprend ce que le client vient de régler sur la jauge.
  const getSendParcelLink = () => {
    const params = new URLSearchParams({ depart: origin, arrivee: destination, mode: estimate.mode });
    if (quantityKind === "volume") params.set("volume", String(cbm));
    else if (quantityKind === "weight") params.set("poids", String(weight));
    return `/services/envoi?${params.toString()}`;
  };

  const getWaLink = () => {
    const receiptData = getQuoteReceiptData();
    return buildClientReceiptWhatsAppUrl(receiptData, getSupportPhoneDigits(settings));
  };

  // Grille tarifaire : tous les trajets du départ choisi, regroupés par destination.
  const catalogGroups = tariffs
    .filter((t) => sameCountry(t.origin_country, origin))
    .reduce<Array<{ route: string; items: OfficialTariff[] }>>((groups, tariff) => {
      const route = `${originShortLabel(tariff.origin_country)} → ${tariff.destination_country}`;
      const group = groups.find((entry) => entry.route === route);
      if (group) group.items.push(tariff);
      else groups.push({ route, items: [tariff] });
      return groups;
    }, []);

  return (
    <div className="tz-root">
      <div className="tz-container">
        <ScrollReveal>
          <header className="tz-header">
            <span className="tz-eyebrow">{siteText(settings, "tariffs_kicker")}</span>
            <h1 className="tz-title">{siteText(settings, "tariffs_title")}</h1>
            <p className="tz-lead">{siteText(settings, "tariffs_text")}</p>
          </header>

          <div className="tz-layout">
            <section className="tz-config" aria-label="Calculateur de tarif">
              <div className="tz-step">
                <h2 className="tz-step-title">D&apos;où part votre colis&nbsp;?</h2>
                <div className="tz-tabs">
                  {origins.map((country) => (
                    <button
                      key={country}
                      type="button"
                      onClick={() => handleOriginChange(country)}
                      className={`tz-tab ${sameCountry(origin, country) ? "active" : ""}`}
                    >
                      <CircularFlag countryName={country} size={18} />
                      <span>{originShortLabel(country)}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="tz-step">
                <h2 className="tz-step-title">Où va-t-il&nbsp;?</h2>
                <div className="tz-tabs">
                  {destinations.map((dst) => (
                    <button
                      key={dst}
                      type="button"
                      onClick={() => setDestination(dst)}
                      className={`tz-tab ${sameCountry(destination, dst) ? "active" : ""}`}
                    >
                      <CircularFlag countryName={dst} size={18} />
                      <span>{dst}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="tz-step">
                <h2 className="tz-step-title">Quelle formule&nbsp;?</h2>
                <div className="tz-formulas" role="radiogroup" aria-label="Formule d'expédition">
                  {formulas.length === 0 && (
                    <p className="tz-empty">Aucun tarif en ligne pour ce trajet : écrivez-nous sur WhatsApp pour un prix.</p>
                  )}
                  {formulas.map((t) => {
                    const isSelected = selected?.id === t.id;
                    const IconComp = isSeaTariff(t) ? Ship : isUnitTariff(t) ? Package : Plane;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => setTariffId(t.id)}
                        className={`tz-formula ${isSelected ? "active" : ""}`}
                      >
                        <IconComp size={19} strokeWidth={1.9} className="tz-formula-icon" />
                        <span className="tz-formula-text">
                          <span className="tz-formula-name">{tariffName(t)}</span>
                          <span className="tz-formula-delay">{tariffDelay(t)}</span>
                        </span>
                        <span className="tz-formula-price">{formatTariffPrice(t)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="tz-step">
                {quantityKind === "volume" ? (
                  <GaugeControl
                    label="Volume estimé"
                    value={cbm}
                    min={0.1}
                    max={20}
                    step={0.1}
                    unit="m³"
                    ticks={[1, 5, 10, 15, 20]}
                    onChange={setCbm}
                  />
                ) : quantityKind === "units" ? (
                  <GaugeControl
                    label="Nombre d'unités"
                    value={docCount}
                    min={1}
                    max={50}
                    step={1}
                    unit="unité(s)"
                    ticks={[1, 10, 20, 30, 40, 50]}
                    onChange={setDocCount}
                  />
                ) : (
                  <GaugeControl
                    label="Poids estimé"
                    value={weight}
                    min={1}
                    max={200}
                    step={1}
                    unit="kg"
                    ticks={[1, 50, 100, 150, 200]}
                    onChange={setWeight}
                  />
                )}
              </div>

              <p className="tz-inline-total">
                <span>Estimation pour {quantity} {quantityUnit}</span>
                <strong className="tabular-nums">{Math.round(estimate.amountFcfa).toLocaleString("fr-FR")} FCFA</strong>
              </p>
            </section>

            <aside className="tz-ticket" aria-label="Estimation">
              <span className="tz-ticket-label">Votre estimation</span>
              <div className="tz-ticket-price tabular-nums">
                {Math.round(estimate.amountFcfa).toLocaleString("fr-FR")}
                <span>FCFA</span>
              </div>
              <p className="tz-ticket-note">Douane incluse, aucun frais caché.</p>

              <dl className="tz-ticket-facts">
                <div>
                  <dt>Trajet</dt>
                  <dd>
                    <CircularFlag countryName={origin} size={15} />
                    {origin.includes("Dubaï") ? "Dubaï" : origin}
                    <ArrowRight size={13} />
                    <CircularFlag countryName={destination} size={15} />
                    {destination}
                  </dd>
                </div>
                <div>
                  <dt>Tarif</dt>
                  <dd className="tabular-nums">{estimate.rateFormatted}</dd>
                </div>
                <div>
                  <dt>Délai</dt>
                  <dd>{estimate.duration}</dd>
                </div>
              </dl>

              <Link href={getSendParcelLink()} className="tz-send">
                <Package size={18} />
                <span>Envoyer un colis</span>
              </Link>

              <WhatsAppButton href={getWaLink()} label="Recevoir ce devis" block />

              <div className="tz-ticket-links">
                <button type="button" onClick={() => downloadOfficialReceiptPdf(getQuoteReceiptData())}>
                  <Download size={15} />
                  <span>PDF</span>
                </button>
                <button type="button" onClick={() => printOfficialReceipt(getQuoteReceiptData())}>
                  <Printer size={15} />
                  <span>Imprimer</span>
                </button>
                <Link href="/services/commande">
                  <span>Commander</span>
                  <ArrowRight size={15} />
                </Link>
              </div>
            </aside>
          </div>

          <section className="tz-catalog">
            <div className="tz-catalog-head">
              <h2>Grille tarifaire</h2>
              <p>Tous nos prix incluent le dédouanement.</p>
            </div>

            <div className="tz-tabs tz-catalog-tabs">
              {origins.map((country) => (
                <button
                  key={country}
                  type="button"
                  onClick={() => handleOriginChange(country)}
                  className={`tz-tab ${sameCountry(origin, country) ? "active" : ""}`}
                >
                  <CircularFlag countryName={country} size={18} />
                  <span>{originShortLabel(country)}</span>
                </button>
              ))}
            </div>

            {catalogGroups.map((group) => (
              <div key={group.route} className="tz-group">
                <h3 className="tz-group-title">{group.route}</h3>
                <ul className="tz-rates">
                  {group.items.map((t) => (
                    <li key={t.id} className="tz-rate">
                      {isSeaTariff(t) ? <Ship size={17} strokeWidth={1.9} /> : <Plane size={17} strokeWidth={1.9} />}
                      <span className="tz-rate-name">
                        {tariffName(t)}
                        {tariffDelay(t) && <small>{tariffDelay(t)}</small>}
                      </span>
                      <span className="tz-rate-price tabular-nums">
                        {tariffRate(t).toLocaleString("fr-FR")} {t.currency || "FCFA"}
                        <small>/ {tariffUnit(t)}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </ScrollReveal>
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
        .tz-root {
          --tz-ink: #3A2A21;
          --tz-muted: #7D6E64;
          --tz-faint: #A99A90;
          --tz-line: #EADFD3;
          --tz-accent: #6B5844;
          --tz-accent-deep: #3A2A21;
          --tz-tint: #F3EBDF;
          --tz-sand: #EFE6D9;
          color: var(--tz-ink);
          padding: 44px 20px 40px;
          box-sizing: border-box;
          overflow-x: hidden;
        }

        .tz-container {
          max-width: 1080px;
          margin: 0 auto;
        }

        .tz-empty {
          margin: 0;
          padding: 14px 16px;
          border-radius: 14px;
          background: var(--tz-tint);
          color: var(--tz-muted);
          font-size: 0.92rem;
        }

        .tz-header {
          max-width: 620px;
          margin-bottom: 44px;
        }

        .tz-eyebrow {
          display: block;
          margin-bottom: 10px;
          color: var(--tz-accent);
          font-size: 0.86rem;
          font-weight: 700;
        }

        .client-portal .tz-title {
          margin: 0 0 12px;
          color: var(--tz-ink);
          font-family: var(--c-font-display);
          font-size: clamp(2rem, 5vw, 3.1rem);
          font-weight: 800;
          letter-spacing: -0.035em;
          line-height: 1.08;
        }

        .tz-lead {
          margin: 0;
          color: var(--tz-muted);
          font-size: 1.05rem;
          line-height: 1.5;
        }

        .tz-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
          gap: 64px;
          align-items: start;
        }

        .tz-config {
          display: flex;
          flex-direction: column;
          gap: 34px;
          min-width: 0;
        }

        .tz-step {
          min-width: 0;
        }

        .client-portal .tz-step-title {
          margin: 0 0 12px;
          color: var(--tz-ink);
          font-family: var(--c-font-sans);
          font-size: 0.95rem;
          font-weight: 700;
          letter-spacing: 0;
        }

        .tz-tabs {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .tz-tab {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          min-height: 42px;
          padding: 0 14px 0 10px;
          border: 0;
          border-radius: 9999px;
          background: transparent;
          color: var(--tz-muted);
          font-size: 0.93rem;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.18s ease, color 0.18s ease;
        }

        .tz-tab:hover {
          background: var(--tz-sand);
        }

        .tz-tab.active {
          background: #EADDCB;
          color: var(--tz-ink);
          font-weight: 700;
        }

        .tz-formulas {
          display: flex;
          flex-direction: column;
        }

        .tz-formula {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr) auto;
          align-items: center;
          gap: 14px;
          width: 100%;
          padding: 14px 12px;
          border: 0;
          border-bottom: 1px solid var(--tz-line);
          background: transparent;
          color: var(--tz-ink);
          text-align: left;
          cursor: pointer;
          transition: background 0.18s ease;
        }

        .tz-formula:last-child {
          border-bottom: 0;
        }

        .tz-formula:hover {
          background: rgba(245, 234, 223, 0.5);
        }

        .tz-formula.active {
          border-bottom-color: transparent;
          border-radius: 9999px;
          background: var(--tz-tint);
        }

        .tz-formula-icon {
          color: var(--tz-faint);
        }

        .tz-formula.active .tz-formula-icon,
        .tz-formula.active .tz-formula-price {
          color: var(--tz-accent);
        }

        .tz-formula-text {
          display: flex;
          flex-direction: column;
          gap: 1px;
          min-width: 0;
        }

        .tz-formula-name {
          font-size: 0.97rem;
          font-weight: 700;
        }

        .tz-formula-delay {
          color: var(--tz-muted);
          font-size: 0.83rem;
        }

        .tz-formula-price {
          color: var(--tz-ink);
          font-size: 0.93rem;
          font-weight: 700;
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
        }

        .tz-inline-total {
          display: none;
        }

        .tz-ticket {
          position: sticky;
          top: 28px;
          padding: 30px;
          border-radius: 28px;
          border: 1px solid #EFE6D9;
          background: linear-gradient(165deg, #FFFDF9 0%, #FBF3E8 100%);
          box-shadow: 0 22px 44px -30px rgba(58, 42, 33, 0.45);
          color: var(--tz-ink);
          min-width: 0;
        }

        .tz-ticket-label {
          color: var(--tz-accent);
          font-size: 0.9rem;
          font-weight: 700;
        }

        .tz-ticket-price {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          gap: 2px 8px;
          margin-top: 6px;
          color: var(--tz-ink);
          font-family: var(--c-font-display);
          font-size: clamp(2.5rem, 5vw, 3.4rem);
          font-weight: 800;
          letter-spacing: -0.04em;
          line-height: 1.02;
        }

        .tz-ticket-price span {
          color: var(--tz-accent);
          font-size: 1.1rem;
          letter-spacing: 0;
        }

        .tz-ticket-note {
          margin: 8px 0 22px;
          color: var(--tz-muted);
          font-size: 0.9rem;
        }

        .tz-ticket-facts {
          margin: 0 0 22px;
        }

        .tz-ticket-facts > div {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          gap: 14px;
          padding: 11px 0;
          border-top: 1px solid rgba(58, 42, 33, 0.1);
        }

        .tz-ticket-facts dt {
          flex-shrink: 0;
          color: var(--tz-muted);
          font-size: 0.87rem;
        }

        .tz-ticket-facts dd {
          display: inline-flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: flex-end;
          gap: 5px;
          margin: 0;
          color: var(--tz-ink);
          font-size: 0.9rem;
          font-weight: 700;
          text-align: right;
        }


        .tz-ticket-links {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 10px;
        }

        .tz-ticket-links button,
        .tz-ticket-links a {
          flex: 1 1 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          min-height: 44px;
          padding: 0 14px;
          border: 0;
          border-radius: 9999px;
          background: #F3EBDF;
          color: var(--tz-ink);
          font-size: 0.88rem;
          font-weight: 700;
          white-space: nowrap;
          text-decoration: none;
          cursor: pointer;
          transition: background 0.15s ease;
        }

        .tz-ticket-links button:hover,
        .tz-ticket-links a:hover {
          background: #EADDCB;
        }

        .tz-send {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          min-height: 52px;
          margin-bottom: 10px;
          padding: 0 20px;
          border-radius: 9999px;
          background: #EADDCB;
          color: var(--tz-ink);
          font-size: 0.97rem;
          font-weight: 800;
          text-decoration: none;
          transition: background 0.15s ease, transform 0.15s ease;
        }

        .tz-send:hover {
          background: #E0D1BB;
        }

        .tz-send:active {
          transform: scale(0.98);
        }

        .tz-catalog {
          max-width: 760px;
          margin: 84px auto 0;
        }

        .tz-catalog-head {
          margin-bottom: 18px;
        }

        .client-portal .tz-catalog-head h2 {
          margin: 0 0 4px;
          color: var(--tz-ink);
          font-family: var(--c-font-display);
          font-size: clamp(1.6rem, 4vw, 2.1rem);
          font-weight: 800;
          letter-spacing: -0.03em;
        }

        .tz-catalog-head p {
          margin: 0;
          color: var(--tz-muted);
        }

        .tz-catalog-tabs {
          margin-bottom: 26px;
        }

        .tz-group {
          margin-bottom: 30px;
        }

        .client-portal .tz-group-title {
          margin: 0 0 4px;
          color: var(--tz-accent-deep);
          font-family: var(--c-font-sans);
          font-size: 0.9rem;
          font-weight: 700;
          letter-spacing: 0;
        }

        .tz-rates {
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .tz-rate {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr) auto;
          align-items: center;
          gap: 14px;
          padding: 14px 0;
          border-bottom: 1px solid var(--tz-line);
          color: var(--tz-faint);
        }

        .tz-rate:last-child {
          border-bottom: 0;
        }

        .tz-rate-name {
          color: var(--tz-ink);
          font-size: 0.97rem;
          font-weight: 600;
        }

        .tz-rate-name small {
          display: block;
          margin-top: 1px;
          color: var(--tz-muted);
          font-size: 0.82rem;
          font-weight: 400;
        }

        .tz-rate-price {
          color: var(--tz-ink);
          font-size: 1rem;
          font-weight: 800;
          text-align: right;
          white-space: nowrap;
        }

        .tz-rate-price small {
          margin-left: 3px;
          color: var(--tz-muted);
          font-size: 0.8rem;
          font-weight: 500;
        }

        @media (max-width: 900px) {
          .tz-root {
            padding-top: 30px;
          }

          .tz-header {
            margin-bottom: 30px;
          }

          .tz-layout {
            grid-template-columns: minmax(0, 1fr);
            gap: 26px;
          }

          .tz-ticket {
            position: static;
            padding: 24px 20px;
            border-radius: 24px;
          }

          .tz-inline-total {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 12px;
            margin: -14px 0 0;
            color: var(--tz-muted);
            font-size: 0.9rem;
          }

          .tz-inline-total strong {
            color: var(--tz-accent);
            font-size: 1.05rem;
            white-space: nowrap;
          }

          .tz-catalog {
            margin-top: 60px;
          }
        }

        @media (max-width: 520px) {
          .tz-formula {
            grid-template-columns: auto minmax(0, 1fr);
            row-gap: 3px;
          }

          .tz-formula-price {
            grid-column: 2;
          }

          .tz-rate {
            gap: 10px;
          }
        }
      `,
        }}
      />
    </div>
  );
}
