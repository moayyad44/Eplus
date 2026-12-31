-- Two new service categories: radiology and physiotherapy.
ALTER TYPE "ServiceCategory" ADD VALUE IF NOT EXISTS 'RADIOLOGY';
ALTER TYPE "ServiceCategory" ADD VALUE IF NOT EXISTS 'PHYSIOTHERAPY';
