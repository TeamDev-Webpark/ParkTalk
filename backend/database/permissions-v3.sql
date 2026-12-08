-- Permissions v3: the ผู้ชม (viewer) project role and private projects.
-- See docs/permissions-improvement-plan.md, section 10.
--
-- Run once on an existing database, after a backup and before starting the
-- backend version that ships this file:
--   psql -X -d ParkTalkDATA -f backend/database/permissions-v3.sql
--
-- What it does
--   1. Adds 'viewer' to the project_role enum (nobody is given it here).
--   2. Adds projects.is_private, false for every existing project, so nothing
--      anyone can see today is hidden by this file.
--
-- Both steps are guarded with IF NOT EXISTS, so running it again changes nothing.

\set ON_ERROR_STOP on
\encoding UTF8

-- ADD VALUE cannot run inside a transaction block on older servers; it stands alone.
ALTER TYPE project_role ADD VALUE IF NOT EXISTS 'viewer';

ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT false;

SELECT enum_range(NULL::project_role) AS project_roles,
       (SELECT count(*) FROM projects WHERE is_private) AS private_projects;
