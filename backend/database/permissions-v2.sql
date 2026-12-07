-- Permissions v2: project actions follow the project role, not the account role.
-- See docs/permissions-improvement-plan.md, sections 3 and 6.
--
-- Run once on an existing database, after a backup and before starting the
-- backend version that ships this file:
--   psql -X -d ParkTalkDATA -f backend/database/permissions-v2.sql
--
-- What it does
--   1. Reports who is affected (read the output before it commits).
--   2. Team Leaders who are plain members of a project could create boards and
--      invite members there under the old rules. They become หัวหน้าทีม (leader)
--      in those projects so nobody silently loses what they could do (D3).
--      The project's managers get a notification; each change is in the Audit Log.
--   3. Removes createBoard / inviteMember from the system matrix (they are now
--      project-role actions) and adds viewAuditLog / leadProjects.
--
-- Step 2 only runs while the old createBoard / inviteMember keys are still in
-- the saved matrix, so running the file a second time changes nothing.

\set ON_ERROR_STOP on
\encoding UTF8
BEGIN;

-- 1a. Team Leaders who will become หัวหน้าทีม
SELECT p.key AS project, u.name AS team_leader, u.email
FROM project_members pm
JOIN users u ON u.id = pm.user_id
JOIN projects p ON p.id = pm.project_id
JOIN system_settings s ON s.id = 1
WHERE u.role = 'team_leader' AND pm.project_role = 'member'
  AND (COALESCE((s.permissions -> 'team_leader' ->> 'createBoard')::boolean, false)
    OR COALESCE((s.permissions -> 'team_leader' ->> 'inviteMember')::boolean, false))
ORDER BY p.key, u.name;

-- 1b. Managers whose account may not lead projects under the new defaults.
--     They keep their seat (no change here); new appointments follow the rule.
SELECT p.key AS project, u.name, u.role
FROM project_members pm
JOIN users u ON u.id = pm.user_id
JOIN projects p ON p.id = pm.project_id
WHERE pm.project_role = 'manager' AND u.role IN ('team_leader', 'developer')
ORDER BY p.key, u.name;

-- 2. Promote, notify and record
CREATE TEMP TABLE promoted ON COMMIT DROP AS
SELECT pm.project_id, pm.user_id, u.name AS user_name, p.name AS project_name
FROM project_members pm
JOIN users u ON u.id = pm.user_id
JOIN projects p ON p.id = pm.project_id
JOIN system_settings s ON s.id = 1
WHERE u.role = 'team_leader' AND pm.project_role = 'member'
  AND (COALESCE((s.permissions -> 'team_leader' ->> 'createBoard')::boolean, false)
    OR COALESCE((s.permissions -> 'team_leader' ->> 'inviteMember')::boolean, false));

UPDATE project_members pm
SET project_role = 'leader'
FROM promoted x
WHERE pm.project_id = x.project_id AND pm.user_id = x.user_id;

INSERT INTO audit_logs (user_id, action, entity, entity_id, detail)
SELECT NULL, 'member_role', 'project', x.project_id,
       x.user_name || ': member → leader (ย้ายระบบสิทธิ์ v2 — Team Leader เคยสร้าง Board/เชิญสมาชิกในโครงการนี้ได้)'
FROM promoted x;

INSERT INTO notifications (user_id, type, title, body)
SELECT m.user_id, 'reassigned', 'บทบาทใน ' || x.project_name || ' เปลี่ยน',
       x.user_name || ' เป็นหัวหน้าทีมแล้ว เพื่อให้ยังสร้าง Board และเชิญสมาชิกได้เหมือนเดิม — ปรับได้ที่หน้าสมาชิกโครงการ'
FROM promoted x
JOIN project_members m ON m.project_id = x.project_id AND m.project_role = 'manager';

-- 3. Reshape the system matrix (only while it still has the old shape)
CREATE TEMP TABLE old_matrix ON COMMIT DROP AS
SELECT permissions FROM system_settings
WHERE id = 1 AND (permissions::text LIKE '%"createBoard"%' OR permissions::text LIKE '%"inviteMember"%'
               OR permissions::text NOT LIKE '%"leadProjects"%');

UPDATE system_settings
SET permissions = (
    SELECT COALESCE(jsonb_object_agg(role,
        (actions - 'createBoard' - 'inviteMember')
        || jsonb_build_object(
            'viewAuditLog', COALESCE((actions ->> 'viewAuditLog')::boolean, role = 'super_admin'),
            'leadProjects', COALESCE((actions ->> 'leadProjects')::boolean, role IN ('super_admin', 'project_manager')))
    ), '{}'::jsonb)
    FROM jsonb_each(permissions) AS r(role, actions)
),
    updated_at = CURRENT_TIMESTAMP
WHERE id = 1 AND EXISTS (SELECT FROM old_matrix);

INSERT INTO audit_logs (user_id, action, entity, entity_id, detail)
SELECT NULL, 'permission', 'settings', 'permissions',
       'ย้ายระบบสิทธิ์ v2: สร้าง Board / เชิญสมาชิก ย้ายไปตามบทบาทในโครงการ; เพิ่ม "ดูประวัติการเปลี่ยนแปลง" และ "เป็นผู้ดูแลโครงการได้"; ปรับบทบาท Team Leader ' ||
       (SELECT count(*) FROM promoted) || ' รายการ'
WHERE EXISTS (SELECT FROM old_matrix);

SELECT (SELECT count(*) FROM promoted) AS promoted_team_leaders,
       (SELECT permissions FROM system_settings WHERE id = 1) AS permissions;

COMMIT;
