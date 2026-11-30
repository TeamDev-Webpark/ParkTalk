-- Run with psql from a maintenance database such as postgres.
-- Override the database name with -v db_name=AnotherDatabase.
\set ON_ERROR_STOP on
\encoding UTF8
\if :{?db_name}
\else
    \set db_name ParkTalkDATA
\endif

SELECT format('CREATE DATABASE %I ENCODING %L TEMPLATE template0', :'db_name', 'UTF8')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'db_name')
\gexec

\connect :db_name
\encoding UTF8
BEGIN;
\ir schema.sql
COMMIT;

SELECT current_database() AS database_name,
       to_regclass('public.tasks') AS tasks_table,
       to_regclass('public.board_lists') AS board_lists_table,
       to_regclass('public.project_list_colors') AS project_list_colors_table,
       to_regclass('public.task_attachment_files') AS attachment_files_table,
       to_regclass('public.task_covers') AS covers_table,
       EXISTS (SELECT FROM public.system_settings WHERE id = 1) AS settings_ready;
