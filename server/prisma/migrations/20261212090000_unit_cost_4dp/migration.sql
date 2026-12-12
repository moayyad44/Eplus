-- Unit costs take 4 decimals so a purchase line (quantity × unit cost) comes out right to 3 decimals.
-- Widening only: existing values are kept as they are. Totals stay at 3 decimals.
ALTER TABLE "purchase_order_items" ALTER COLUMN "unitCost" TYPE DECIMAL(14,4);
ALTER TABLE "inventory_transactions" ALTER COLUMN "unitCost" TYPE DECIMAL(14,4);
ALTER TABLE "inventory_items" ALTER COLUMN "purchasePrice" TYPE DECIMAL(14,4);
