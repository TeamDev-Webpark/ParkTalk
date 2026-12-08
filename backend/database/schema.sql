-- ==============================================================================
-- ParkTalk Database Schema (PostgreSQL)
-- Database Name: ParkTalkDATA
-- Compatibility: PostgreSQL 14+ / pgAdmin 4
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. ENUM TYPES
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('super_admin', 'project_manager', 'team_leader', 'developer');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE project_role AS ENUM ('manager', 'leader', 'member', 'viewer');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE task_status AS ENUM (
        'open',
        'todo',
        'in_progress',
        'review',
        'testing',
        'deploy',
        'done',
        'standby',
        'documents'
    );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE task_priority AS ENUM ('critical', 'high', 'medium', 'low');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE time_status AS ENUM ('on_track', 'due_soon', 'overdue', 'none');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE recurrence_type AS ENUM ('none', 'daily', 'weekly', 'monthly');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE notification_type AS ENUM (
        'assigned',
        'reassigned',
        'due_changed',
        'due_soon',
        'overdue',
        'overdue_escalation',
        'review_requested',
        'revision',
        'approved',
        'mention',
        'claimed'
    );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE email_status AS ENUM ('sent', 'queued');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE audit_entity AS ENUM ('task', 'project', 'user', 'settings');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ==============================================================================
-- 3. CORE TABLES
-- ==============================================================================

-- Users
CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role user_role NOT NULL DEFAULT 'developer',
    department VARCHAR(100) NOT NULL DEFAULT 'Development',
    avatar_url TEXT,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Projects
CREATE TABLE IF NOT EXISTS projects (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    key VARCHAR(10) NOT NULL UNIQUE, -- e.g. "PT", "MB"
    name VARCHAR(255) NOT NULL,
    description TEXT DEFAULT '',
    owner_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    start_date DATE,
    end_date DATE,
    archived BOOLEAN NOT NULL DEFAULT false,
    is_private BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS project_list_colors (
    project_id VARCHAR(36) PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    colors JSONB NOT NULL CHECK (jsonb_typeof(colors) = 'object')
);

-- Sub-Boards (Frontend, Backend, QA, etc.)
CREATE TABLE IF NOT EXISTS user_project_favorites (
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id VARCHAR(36) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, project_id)
);

CREATE TABLE IF NOT EXISTS boards (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    project_id VARCHAR(36) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    permissions JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Project Members (Many-to-Many with Project Roles)
CREATE TABLE IF NOT EXISTS project_members (
    project_id VARCHAR(36) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_role project_role NOT NULL DEFAULT 'member',
    joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (project_id, user_id)
);

-- Project Task Counters (for generating sequential task IDs like PT-1, PT-2)
CREATE TABLE IF NOT EXISTS project_task_counters (
    project_id VARCHAR(36) PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    current_val INT NOT NULL DEFAULT 0
);

-- Tasks
CREATE TABLE IF NOT EXISTS tasks (
    id VARCHAR(30) PRIMARY KEY, -- e.g. "PT-1", "PT-12"
    project_id VARCHAR(36) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    board_id VARCHAR(36) NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT DEFAULT '',
    priority task_priority NOT NULL DEFAULT 'medium',
    status task_status NOT NULL DEFAULT 'todo',
    assignee_id VARCHAR(36) REFERENCES users(id) ON DELETE SET NULL,
    reviewer_id VARCHAR(36) REFERENCES users(id) ON DELETE SET NULL,
    open_for_claim BOOLEAN NOT NULL DEFAULT false,
    start_date TIMESTAMPTZ,
    due_date TIMESTAMPTZ NOT NULL,
    recurrence recurrence_type NOT NULL DEFAULT 'none',
    labels TEXT[] NOT NULL DEFAULT '{}',
    list_order INT NOT NULL DEFAULT 0,
    approved_at TIMESTAMPTZ,
    in_revision BOOLEAN NOT NULL DEFAULT false,
    revision_count INT NOT NULL DEFAULT 0,
    created_by VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMPTZ
);

-- Task Collaborators (Many-to-Many)
CREATE TABLE IF NOT EXISTS task_collaborators (
    task_id VARCHAR(30) NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (task_id, user_id)
);

-- Task Checklists
CREATE TABLE IF NOT EXISTS task_checklists (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    task_id VARCHAR(30) NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    text VARCHAR(255) NOT NULL,
    done BOOLEAN NOT NULL DEFAULT false,
    item_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Task Attachments
CREATE TABLE IF NOT EXISTS task_attachments (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    task_id VARCHAR(30) NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    url TEXT NOT NULL,
    added_by VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    added_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Uploaded attachment contents
CREATE TABLE IF NOT EXISTS task_attachment_files (
    attachment_id VARCHAR(36) PRIMARY KEY REFERENCES task_attachments(id) ON DELETE CASCADE,
    contents BYTEA NOT NULL CHECK (octet_length(contents) BETWEEN 1 AND 10485760)
);

-- Task Card Covers
CREATE TABLE IF NOT EXISTS board_lists (
    id VARCHAR(36) PRIMARY KEY,
    board_id VARCHAR(36) NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX IF NOT EXISTS board_lists_name_unique ON board_lists (board_id, lower(name));

CREATE TABLE IF NOT EXISTS task_board_lists (
    task_id VARCHAR(30) PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    list_id VARCHAR(36) NOT NULL REFERENCES board_lists(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS task_covers (
    task_id VARCHAR(30) PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    attachment_id VARCHAR(36) NOT NULL REFERENCES task_attachments(id) ON DELETE CASCADE
);

-- Task Comments
CREATE TABLE IF NOT EXISTS task_comments (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    task_id VARCHAR(30) NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Task Activity Log (Timeline per task)
CREATE TABLE IF NOT EXISTS task_activities (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    task_id VARCHAR(30) NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id VARCHAR(36) REFERENCES users(id) ON DELETE SET NULL,
    text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- In-App Notifications
CREATE TABLE IF NOT EXISTS notifications (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type notification_type NOT NULL,
    title VARCHAR(255) NOT NULL,
    body TEXT NOT NULL,
    task_id VARCHAR(30) REFERENCES tasks(id) ON DELETE SET NULL,
    is_read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Email Outbox (Simulated or Real Email Queue)
CREATE TABLE IF NOT EXISTS email_messages (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    to_email VARCHAR(255) NOT NULL,
    to_user_id VARCHAR(36) REFERENCES users(id) ON DELETE SET NULL,
    subject VARCHAR(255) NOT NULL,
    body TEXT NOT NULL,
    status email_status NOT NULL DEFAULT 'queued',
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- System Audit Log
CREATE TABLE IF NOT EXISTS audit_logs (
    id VARCHAR(36) PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id VARCHAR(36) REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL,
    entity audit_entity NOT NULL,
    entity_id VARCHAR(50) NOT NULL,
    detail TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- System Settings
CREATE TABLE IF NOT EXISTS system_settings (
    id INT PRIMARY KEY DEFAULT 1,
    company_name VARCHAR(150) NOT NULL DEFAULT 'ParkTalk Co., Ltd.',
    email_domain VARCHAR(100) NOT NULL DEFAULT 'parktalk.co',
    reminder_hours INT[] NOT NULL DEFAULT '{24, 48}',
    overdue_repeat_hours INT NOT NULL DEFAULT 24,
    escalate_after_hours INT NOT NULL DEFAULT 48,
    email_enabled BOOLEAN NOT NULL DEFAULT true,
    working_hours_only BOOLEAN NOT NULL DEFAULT false,
    work_start VARCHAR(5) NOT NULL DEFAULT '09:00',
    work_end VARCHAR(5) NOT NULL DEFAULT '18:00',
    permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT single_row CHECK (id = 1)
);

-- Notification / Email Deduplication Keys
CREATE TABLE IF NOT EXISTS sent_dedup_keys (
    dedup_key VARCHAR(150) PRIMARY KEY,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ==============================================================================
-- 4. INDEXES FOR HIGH PERFORMANCE
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_board ON tasks(board_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tasks_reviewer ON tasks(reviewer_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_labels ON tasks USING GIN(labels);
CREATE INDEX IF NOT EXISTS idx_checklists_task ON task_checklists(task_id);
CREATE INDEX IF NOT EXISTS idx_comments_task ON task_comments(task_id);
CREATE INDEX IF NOT EXISTS idx_activities_task ON task_activities(task_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

-- ==============================================================================
-- 5. TRIGGER FUNCTIONS (AUTOMATIC UPDATED_AT & TASK ID GENERATOR)
-- ==============================================================================

-- Auto update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_projects_updated_at ON projects;
CREATE TRIGGER trg_projects_updated_at
    BEFORE UPDATE ON projects
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS trg_tasks_updated_at ON tasks;
CREATE TRIGGER trg_tasks_updated_at
    BEFORE UPDATE ON tasks
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Function to allocate next task ID (e.g. PT-1, PT-2)
CREATE OR REPLACE FUNCTION get_next_task_id(p_project_id VARCHAR(36))
RETURNS VARCHAR(30) AS $$
DECLARE
    v_prefix VARCHAR(10);
    v_next_val INT;
BEGIN
    SELECT key INTO v_prefix FROM projects WHERE id = p_project_id;
    IF v_prefix IS NULL THEN
        RAISE EXCEPTION 'Project not found with id %', p_project_id;
    END IF;

    INSERT INTO project_task_counters (project_id, current_val)
    VALUES (p_project_id, 1)
    ON CONFLICT (project_id)
    DO UPDATE SET current_val = project_task_counters.current_val + 1
    RETURNING current_val INTO v_next_val;

    RETURN v_prefix || '-' || v_next_val;
END;
$$ LANGUAGE plpgsql;

-- ==============================================================================
-- 6. DEFAULT SYSTEM SETTINGS
-- ==============================================================================

-- System Settings
INSERT INTO system_settings (
    id, company_name, email_domain, reminder_hours, overdue_repeat_hours, escalate_after_hours,
    email_enabled, working_hours_only, work_start, work_end, permissions
) VALUES (
    1,
    'ParkTalk Co., Ltd.',
    'parktalk.co',
    ARRAY[24, 48],
    24,
    48,
    false,
    false,
    '09:00',
    '18:00',
    '{
        "super_admin": {"manageUsers": true, "createProject": true, "createTask": true, "editOthersTask": true, "assignTask": true, "selfAssign": true, "updateOwnTask": true, "changeDueDate": true, "reviewClose": true, "viewAllProjects": true, "viewAuditLog": true, "leadProjects": true},
        "project_manager": {"manageUsers": false, "createProject": true, "createTask": true, "editOthersTask": true, "assignTask": true, "selfAssign": true, "updateOwnTask": true, "changeDueDate": true, "reviewClose": true, "viewAllProjects": true, "viewAuditLog": false, "leadProjects": true},
        "team_leader": {"manageUsers": false, "createProject": false, "createTask": true, "editOthersTask": true, "assignTask": true, "selfAssign": true, "updateOwnTask": true, "changeDueDate": true, "reviewClose": true, "viewAllProjects": false, "viewAuditLog": false, "leadProjects": false},
        "developer": {"manageUsers": false, "createProject": false, "createTask": true, "editOthersTask": false, "assignTask": false, "selfAssign": true, "updateOwnTask": true, "changeDueDate": false, "reviewClose": false, "viewAllProjects": false, "viewAuditLog": false, "leadProjects": false}
    }'::jsonb
)
ON CONFLICT (id) DO NOTHING;

