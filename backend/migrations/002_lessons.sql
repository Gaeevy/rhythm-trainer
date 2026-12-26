CREATE TABLE lessons (
    id TEXT PRIMARY KEY NOT NULL,
    folder TEXT NOT NULL,
    position INTEGER NOT NULL,
    path TEXT NOT NULL,
    revision TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
);

CREATE UNIQUE INDEX active_lesson_position ON lessons (folder, position) WHERE archived = 0;
