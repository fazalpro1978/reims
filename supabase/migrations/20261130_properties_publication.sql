-- Publication gate: a listing is ACTIVE only with proof of publication (a link on PF, QL or Other).

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS published_pf_url    TEXT,
  ADD COLUMN IF NOT EXISTS published_ql_url    TEXT,
  ADD COLUMN IF NOT EXISTS published_other_url TEXT,
  ADD COLUMN IF NOT EXISTS published_at        TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS published_by        TEXT;

-- Backfill: PropertyFinder-synced listings already carry their public link in source_url.
-- Only genuine Qatar listing pages qualify (https, propertyfinder.qa / .com.qa, with a path).
UPDATE public.properties
SET published_pf_url = source_url,
    published_at     = COALESCE(published_at, synced_at, created_at),
    published_by     = COALESCE(published_by, 'PropertyFinder sync')
WHERE source = 'propertyfinder'
  AND published_pf_url IS NULL
  AND source_url ~* '^https://([a-z0-9-]+\.)*propertyfinder\.(qa|com\.qa)/.+';

-- Defence in depth: no row may be saved as 'active' without a link.
-- NOT VALID = existing rows are not checked, but any insert/update of a row is. A legacy active row
-- with no valid link must therefore be fixed (add a link or set Inactive) the next time it is edited.
ALTER TABLE public.properties DROP CONSTRAINT IF EXISTS properties_active_requires_publication;
ALTER TABLE public.properties
  ADD CONSTRAINT properties_active_requires_publication
  CHECK (status <> 'active' OR published_pf_url IS NOT NULL OR published_ql_url IS NOT NULL OR published_other_url IS NOT NULL)
  NOT VALID;
