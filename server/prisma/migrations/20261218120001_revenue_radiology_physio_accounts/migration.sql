-- Link the new categories to the clinic's own revenue accounts when exactly one active revenue sub-account carries
-- that name (e.g. «إيرادات الأشعة», «إيراد العلاج الطبيعي»). Otherwise nothing changes: the category uses «إيرادات أخرى»
-- until an account is chosen in the accounting settings.
DO $$
DECLARE
  cfg jsonb;
  rad text;
  phy text;
BEGIN
  SELECT value INTO cfg FROM clinic_settings WHERE key = 'accounting';
  IF cfg IS NULL THEN RETURN; END IF;
  SELECT min(id) INTO rad FROM acc_accounts WHERE type = 'REVENUE' AND NOT "isGroup" AND "isActive" AND (name LIKE '%أشعة%' OR name LIKE '%اشعة%' OR name LIKE '%أشعه%' OR name LIKE '%اشعه%') HAVING count(*) = 1;
  SELECT min(id) INTO phy FROM acc_accounts WHERE type = 'REVENUE' AND NOT "isGroup" AND "isActive" AND name LIKE '%علاج%طبيعي%' HAVING count(*) = 1;
  IF rad IS NOT NULL AND NOT (coalesce(cfg->'revenueAccounts', '{}'::jsonb) ? 'RADIOLOGY') THEN
    cfg := jsonb_set(cfg, '{revenueAccounts}', coalesce(cfg->'revenueAccounts', '{}'::jsonb) || jsonb_build_object('RADIOLOGY', rad));
  END IF;
  IF phy IS NOT NULL AND NOT (coalesce(cfg->'revenueAccounts', '{}'::jsonb) ? 'PHYSIOTHERAPY') THEN
    cfg := jsonb_set(cfg, '{revenueAccounts}', coalesce(cfg->'revenueAccounts', '{}'::jsonb) || jsonb_build_object('PHYSIOTHERAPY', phy));
  END IF;
  UPDATE clinic_settings SET value = cfg, "updatedAt" = now() WHERE key = 'accounting';
END $$;
