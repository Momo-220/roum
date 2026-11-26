-- Roum Boutique : articles électroniques (téléphones, ordinateurs…).
-- Uniquement des ajouts de colonnes : les articles existants restent des articles de mode, inchangés.

-- Type d'article : la mode se vend par taille, l'électronique par capacité (128 Go, 8 Go / 256 Go…).
ALTER TABLE shop_products ADD COLUMN kind TEXT NOT NULL DEFAULT 'FASHION' CHECK (kind IN ('FASHION', 'ELECTRONICS'));

-- Caractéristiques techniques : liste JSON [{"label": "Écran", "value": "6,1 pouces"}, …].
ALTER TABLE shop_products ADD COLUMN specs_json TEXT NOT NULL DEFAULT '[]';

-- Prix propre à une version (ex. 256 Go plus cher que 128 Go). NULL : prix de l'article.
ALTER TABLE shop_variants ADD COLUMN price_fcfa INTEGER CHECK (price_fcfa IS NULL OR price_fcfa >= 0);
