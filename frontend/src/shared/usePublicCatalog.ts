"use client";

import { createContext, createElement, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiRequest } from "./api";
import {
  DEFAULT_COMPANY_SETTINGS,
  DEFAULT_OFFICIAL_TARIFFS,
  cachePublicCatalog,
  getLiveCompanySettings,
  getLiveTariffs,
  mapApiTariff,
  type OfficialTariff,
} from "./services-data";
import { useLiveSync, type SyncStatus } from "./useLiveSync";
import { cachePaymentMethods, getCachedPaymentMethods, type PaymentMethod } from "./paymentMethods";

interface PublicCatalog {
  tariffs: OfficialTariff[];
  /** Vrai dès que les tarifs du serveur sont arrivés (avant, on affiche la dernière copie connue). */
  tariffsLoaded: boolean;
  settings: Record<string, string>;
  /** Moyens de paiement actifs, saisis par la direction : les mêmes côté transit et boutique. */
  paymentMethods: PaymentMethod[];
  syncStatus: SyncStatus;
  /** Augmente à chaque changement du catalogue de Roum Boutique : la boutique recharge alors ses articles. */
  shopVersion: number;
}

const PublicCatalogContext = createContext<PublicCatalog | null>(null);

/**
 * Tarifs et coordonnées officielles, alignés en continu sur la base de données.
 * Placé dans la mise en page publique : une seule surveillance, partagée par toutes les pages client.
 * La copie du navigateur ne sert qu'à afficher quelque chose le temps de la première réponse du serveur.
 */
export function PublicCatalogProvider({ children }: { children: ReactNode }) {
  const [tariffs, setTariffs] = useState<OfficialTariff[]>(DEFAULT_OFFICIAL_TARIFFS);
  const [settings, setSettings] = useState<Record<string, string>>(DEFAULT_COMPANY_SETTINGS);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [shopVersion, setShopVersion] = useState(0);
  const [tariffsLoaded, setTariffsLoaded] = useState(false);

  useEffect(() => {
    setTariffs(getLiveTariffs());
    setSettings(getLiveCompanySettings());
    setPaymentMethods(getCachedPaymentMethods());
  }, []);

  const { status } = useLiveSync({
    endpoint: "/api/v1/public/sync",
    // Une seule surveillance pour tout le site : la boutique y lit aussi les changements de son catalogue.
    scopes: ["tariffs", "settings", "shop_catalog"],
    onChange: async (changed) => {
      try {
        if (changed.includes("tariffs")) {
          const data = await apiRequest<{ tariffs: any[] }>("/api/v1/public/tariffs");
          const mapped = (data.tariffs || []).map(mapApiTariff);
          setTariffs(mapped);
          setTariffsLoaded(true);
          cachePublicCatalog({ tariffs: mapped });
        }
        if (changed.includes("shop_catalog")) setShopVersion((v) => v + 1);
        if (changed.includes("settings")) {
          const data = await apiRequest<{ settings: Record<string, string>; paymentMethods?: PaymentMethod[] }>(
            "/api/v1/public/settings"
          );
          cachePublicCatalog({ settings: data.settings || {} });
          setSettings(getLiveCompanySettings());
          const methods = Array.isArray(data.paymentMethods) ? data.paymentMethods : [];
          cachePaymentMethods(methods);
          setPaymentMethods(methods);
        }
        return true;
      } catch {
        return false;
      }
    },
  });

  const value = useMemo(
    () => ({ tariffs, tariffsLoaded, settings, paymentMethods, syncStatus: status, shopVersion }),
    [tariffs, tariffsLoaded, settings, paymentMethods, status, shopVersion]
  );
  return createElement(PublicCatalogContext.Provider, { value }, children);
}

export function usePublicCatalog(): PublicCatalog {
  const catalog = useContext(PublicCatalogContext);
  if (!catalog) throw new Error("usePublicCatalog doit être utilisé dans PublicCatalogProvider.");
  return catalog;
}
