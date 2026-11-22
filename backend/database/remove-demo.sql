-- Remove unchanged rows from the former bundled demo seed.
-- Legacy Thai titles may have been imported as question marks on Windows.
-- Run against the intended database after reviewing the final counts.
BEGIN;

CREATE TEMP TABLE demo_users ON COMMIT DROP AS
SELECT id FROM users
WHERE (id, email) IN (
    ('U1', 'admin@parktalk.co'), ('U2', 'pm@parktalk.co'),
    ('U3', 'lead@parktalk.co'), ('U4', 'dev1@parktalk.co'),
    ('U5', 'dev2@parktalk.co'), ('U6', 'qa@parktalk.co')
)
AND password_hash = '$2b$10$EpRnTzVlqHNP0.fUbXUwSOyuiXe/QLSUG6x8ecgy5pLBIgkNyfvqC';

CREATE TEMP TABLE demo_projects ON COMMIT DROP AS
SELECT id FROM projects
WHERE (id, key, name) IN (
    ('P1', 'PT', 'ParkTalk Web Application'), ('P2', 'MB', 'ParkTalk Mobile App')
)
AND owner_id = 'U2' AND EXISTS (SELECT FROM demo_users WHERE id = 'U2')
AND created_at = updated_at;

CREATE TEMP TABLE demo_tasks ON COMMIT DROP AS
SELECT t.id FROM tasks t
JOIN (VALUES
    ('PT-1', 'P1', 'B1', 'ออกแบบหน้าจอลงชื่อเข้าใช้ (เวอร์ชันใหม่)', '????????????????????????? (????????????)'),
    ('PT-2', 'P1', 'B2', 'พัฒนา API รายงานการใช้งาน', '????? API ???????????????'),
    ('PT-4', 'P1', 'B1', 'พัฒนาหน้าจัดการผู้ใช้', '?????????????????????'),
    ('PT-6', 'P1', 'B2', 'ตรวจโค้ด: โมดูลแจ้งเตือน', '????????: ??????????????'),
    ('PT-12', 'P1', 'B1', 'แก้ไขปัญหา login ค้าง', '?????????? login ????')
) AS seed(id, project_id, board_id, title, legacy_title)
ON (t.id, t.project_id, t.board_id) = (seed.id, seed.project_id, seed.board_id)
WHERE t.title IN (seed.title, seed.legacy_title)
AND t.project_id IN (SELECT id FROM demo_projects)
AND t.created_at = t.updated_at
AND NOT EXISTS (SELECT FROM task_comments WHERE task_id = t.id)
AND NOT EXISTS (SELECT FROM task_checklists WHERE task_id = t.id)
AND NOT EXISTS (SELECT FROM task_attachments WHERE task_id = t.id)
AND NOT EXISTS (SELECT FROM task_activities WHERE task_id = t.id)
AND NOT EXISTS (SELECT FROM task_collaborators WHERE task_id = t.id)
AND NOT EXISTS (SELECT FROM audit_logs WHERE entity = 'task' AND entity_id = t.id);

WITH removed AS (
    DELETE FROM tasks WHERE id IN (SELECT id FROM demo_tasks) RETURNING id
)
SELECT count(*) AS removed_demo_tasks FROM removed;

WITH removed AS (
    DELETE FROM projects p
    WHERE p.id IN (SELECT id FROM demo_projects)
    AND NOT EXISTS (SELECT FROM tasks WHERE project_id = p.id)
    AND NOT EXISTS (SELECT FROM user_project_favorites WHERE project_id = p.id)
    AND NOT EXISTS (
        SELECT FROM boards b WHERE b.project_id = p.id
        AND ((b.id, b.name) NOT IN (
            ('B1', 'Frontend'), ('B2', 'Backend'), ('B3', 'QA & DevOps'), ('B4', 'Mobile Team')
        ) OR COALESCE(b.permissions, '{}'::jsonb) <> '{}'::jsonb)
    )
    AND NOT EXISTS (
        SELECT FROM project_members m WHERE m.project_id = p.id
        AND (m.project_id, m.user_id, m.project_role) NOT IN (
            ('P1', 'U2', 'manager'), ('P1', 'U3', 'leader'), ('P1', 'U4', 'member'),
            ('P1', 'U5', 'member'), ('P1', 'U6', 'member'), ('P2', 'U2', 'manager'), ('P2', 'U4', 'member')
        )
    )
    AND NOT EXISTS (SELECT FROM audit_logs WHERE entity = 'project' AND entity_id = p.id)
    RETURNING id
)
SELECT count(*) AS removed_demo_projects FROM removed;

WITH removed AS (
    DELETE FROM users u
    WHERE u.id IN (SELECT id FROM demo_users)
    AND NOT EXISTS (SELECT FROM projects WHERE owner_id = u.id)
    AND NOT EXISTS (SELECT FROM project_members WHERE user_id = u.id)
    AND NOT EXISTS (SELECT FROM user_project_favorites WHERE user_id = u.id)
    AND NOT EXISTS (SELECT FROM tasks WHERE u.id IN (created_by, assignee_id, reviewer_id))
    AND NOT EXISTS (SELECT FROM task_collaborators WHERE user_id = u.id)
    AND NOT EXISTS (SELECT FROM task_comments WHERE user_id = u.id)
    AND NOT EXISTS (SELECT FROM task_attachments WHERE added_by = u.id)
    AND NOT EXISTS (SELECT FROM task_activities WHERE user_id = u.id)
    AND NOT EXISTS (SELECT FROM notifications WHERE user_id = u.id)
    AND NOT EXISTS (SELECT FROM email_messages WHERE to_user_id = u.id)
    AND NOT EXISTS (SELECT FROM audit_logs WHERE user_id = u.id OR (entity = 'user' AND entity_id = u.id))
    RETURNING id
)
SELECT count(*) AS removed_demo_users FROM removed;

-- Preserve accounts referenced by retained data while revoking their access.
UPDATE users SET active = false
WHERE active AND id IN (SELECT id FROM demo_users);

COMMIT;
