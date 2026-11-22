CREATE TABLE IF NOT EXISTS task_attachment_files (
    attachment_id VARCHAR(36) PRIMARY KEY REFERENCES task_attachments(id) ON DELETE CASCADE,
    contents BYTEA NOT NULL CHECK (octet_length(contents) BETWEEN 1 AND 10485760)
);
