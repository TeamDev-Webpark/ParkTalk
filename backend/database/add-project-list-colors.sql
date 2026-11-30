CREATE TABLE IF NOT EXISTS project_list_colors (
    project_id VARCHAR(36) PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    colors JSONB NOT NULL CHECK (jsonb_typeof(colors) = 'object')
);
