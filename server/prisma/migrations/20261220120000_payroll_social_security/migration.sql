-- Social security and fixed monthly deductions on salaries.
ALTER TABLE "acc_salary_profiles" ADD COLUMN "socialSecurity" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "acc_salary_profiles" ADD COLUMN "fixedDeductions" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "acc_payslips" ADD COLUMN "socialSecurity" DECIMAL(12,3) NOT NULL DEFAULT 0;
ALTER TABLE "acc_payslips" ADD COLUMN "ssEmployer" DECIMAL(12,3) NOT NULL DEFAULT 0;
ALTER TABLE "acc_payslips" ADD COLUMN "fixedDeductions" DECIMAL(12,3) NOT NULL DEFAULT 0;
ALTER TABLE "acc_payslip_items" ADD COLUMN "accountId" TEXT;
