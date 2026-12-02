-- Moyens de paiement gérés par la direction : liste libre (Wave, Orange Money, MTN, banque…),
-- chacun avec son logo, visible des clients côté transit et côté boutique.
--
-- Les trois comptes existants (Wave, Orange Money, compte Maroc) sont repris tels quels depuis
-- business_settings, avec leurs logos d'origine (builtin_logo).

CREATE TABLE IF NOT EXISTS payment_methods (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    -- MOBILE : numéro Mobile Money (bouton « Ouvrir l'app »). BANK : RIB / IBAN. OTHER : autre.
    kind TEXT NOT NULL DEFAULT 'MOBILE' CHECK (kind IN ('MOBILE', 'BANK', 'OTHER')),
    account_number TEXT NOT NULL DEFAULT '',
    account_holder TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    -- Logo fourni avec le site (wave, orange, bank) tant qu'aucune image n'est envoyée.
    builtin_logo TEXT,
    logo_mime TEXT,
    logo_data TEXT,
    logo_version TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_payment_methods_order ON payment_methods (sort_order, created_at);

INSERT OR IGNORE INTO payment_methods
    (id, name, kind, account_number, account_holder, note, link, builtin_logo, is_active, sort_order)
VALUES
    (
        'pm-wave', 'Wave', 'MOBILE',
        COALESCE((SELECT TRIM(value) FROM business_settings WHERE key = 'payment_wave_ci'), ''),
        COALESCE((SELECT TRIM(value) FROM business_settings WHERE key = 'payment_wave_name'), ''),
        'Côte d''Ivoire & UEMOA, sans frais',
        COALESCE((SELECT TRIM(value) FROM business_settings WHERE key = 'payment_wave_merchant'), ''),
        'wave', 1, 1
    ),
    (
        'pm-orange', 'Orange Money', 'MOBILE',
        COALESCE((SELECT TRIM(value) FROM business_settings WHERE key = 'payment_orange_money_ci'), ''),
        COALESCE((SELECT TRIM(value) FROM business_settings WHERE key = 'payment_orange_name'), ''),
        'Transfert direct',
        '',
        'orange', 1, 2
    ),
    (
        'pm-maroc',
        COALESCE(NULLIF((SELECT TRIM(value) FROM business_settings WHERE key = 'payment_morocco_bank'), ''), 'Compte Maroc'),
        'BANK',
        COALESCE((SELECT TRIM(value) FROM business_settings WHERE key = 'payment_morocco_rib'), ''),
        COALESCE((SELECT TRIM(value) FROM business_settings WHERE key = 'payment_morocco_holder'), ''),
        'Virement bancaire au Maroc',
        '',
        'bank', 1, 3
    );

-- Les pages client se mettent à jour dès qu'un moyen de paiement change.
CREATE TRIGGER IF NOT EXISTS trg_sync_payment_methods_insert AFTER INSERT ON payment_methods
BEGIN
    UPDATE sync_versions SET version = version + 1 WHERE scope = 'settings';
END;

CREATE TRIGGER IF NOT EXISTS trg_sync_payment_methods_update AFTER UPDATE ON payment_methods
BEGIN
    UPDATE sync_versions SET version = version + 1 WHERE scope = 'settings';
END;

CREATE TRIGGER IF NOT EXISTS trg_sync_payment_methods_delete AFTER DELETE ON payment_methods
BEGIN
    UPDATE sync_versions SET version = version + 1 WHERE scope = 'settings';
END;
