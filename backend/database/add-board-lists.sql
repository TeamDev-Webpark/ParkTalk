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
