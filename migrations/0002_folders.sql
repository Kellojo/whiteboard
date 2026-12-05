-- One level of folders to group boards. Shared like boards: everyone sees all of them.
CREATE TABLE folders (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	created_by TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

-- Deleting a folder keeps its boards: they move back to the top level.
ALTER TABLE boards ADD COLUMN folder_id TEXT REFERENCES folders (id) ON DELETE SET NULL;

CREATE INDEX boards_folder_id ON boards (folder_id);
