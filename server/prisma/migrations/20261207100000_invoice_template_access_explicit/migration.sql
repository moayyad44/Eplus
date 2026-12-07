-- A template is now allowed only to the roles and users ticked on it (none ticked = nobody but the admin).
-- Existing templates keep working: they are given every role that can create invoices.
UPDATE "invoice_templates" t
SET "allowedRoleKeys" = COALESCE((
  SELECT array_agg(DISTINCT r."key" ORDER BY r."key") FROM "roles" r
  JOIN "role_permissions" rp ON rp."roleId" = r."id"
  WHERE rp."permissionKey" = 'invoices.create' AND r."key" <> 'admin'
), ARRAY[]::TEXT[])
WHERE cardinality(t."allowedRoleKeys") = 0 AND cardinality(t."allowedUserIds") = 0;
