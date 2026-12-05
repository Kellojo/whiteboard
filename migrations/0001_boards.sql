CREATE TABLE boards (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	created_by TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	-- Excalidraw elements (JSON array), including deleted tombstones so late
	-- collaborators reconcile deletions correctly.
	elements TEXT NOT NULL DEFAULT '[]',
	background TEXT NOT NULL DEFAULT '#ffffff',
	element_count INTEGER NOT NULL DEFAULT 0,
	thumbnail BLOB,
	thumbnail_type TEXT
);

CREATE INDEX boards_updated_at ON boards (updated_at DESC);

-- Binary files (images) referenced by image elements via fileId.
CREATE TABLE board_files (
	board_id TEXT NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
	id TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	data BLOB NOT NULL,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (board_id, id)
);
