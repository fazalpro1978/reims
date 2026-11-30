-- OPTIONAL — run deliberately. Deletes the three PropertyFinder-synced listings (they cannot be undone).
-- Review first:
SELECT ref_no, title, status, source_url FROM public.properties
WHERE ref_no IN ('PRP-202606-0004', 'PRP-202606-0005', 'PRP-202606-0007') AND source = 'propertyfinder';

-- Then delete:
DELETE FROM public.properties
WHERE ref_no IN ('PRP-202606-0004', 'PRP-202606-0005', 'PRP-202606-0007') AND source = 'propertyfinder';
-- NOTE: the "Sync PF" button skips listings it already holds. After this delete, clicking it can bring them back.
