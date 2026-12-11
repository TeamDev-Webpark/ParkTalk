-- Apply to an existing workspace database with psql.
\set ON_ERROR_STOP on
BEGIN;

ALTER TABLE public.system_settings ALTER COLUMN company_name SET DEFAULT 'Devhub';

UPDATE public.system_settings
SET company_name = 'Devhub', updated_at = CURRENT_TIMESTAMP
WHERE id = 1 AND company_name IN ('ParkTalk', 'ParkTalk Co., Ltd.');

COMMIT;
