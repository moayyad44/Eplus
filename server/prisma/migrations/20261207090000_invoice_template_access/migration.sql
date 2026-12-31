ALTER TABLE "invoice_templates" ADD COLUMN "allowedRoleKeys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "invoice_templates" ADD COLUMN "allowedUserIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
