/**
 * Run in order, once each. The number that ran is kept in the database, so only ever add to the end.
 * The tables are explained in `docs/decisions/event-schema.md`.
 */
export const MIGRATIONS = [
  `
  CREATE TABLE transcripts (
    file TEXT PRIMARY KEY,
    next_offset INTEGER NOT NULL,
    launched_by_call_id TEXT
  ) STRICT;

  CREATE TABLE raw_lines (
    file TEXT NOT NULL REFERENCES transcripts (file),
    byte_offset INTEGER NOT NULL,
    received_at TEXT NOT NULL,
    content TEXT NOT NULL,
    PRIMARY KEY (file, byte_offset)
  ) STRICT;

  CREATE TABLE full_outputs (
    file TEXT NOT NULL,
    byte_offset INTEGER NOT NULL,
    content TEXT NOT NULL,
    PRIMARY KEY (file, byte_offset),
    FOREIGN KEY (file, byte_offset) REFERENCES raw_lines (file, byte_offset) ON UPDATE CASCADE
  ) STRICT;

  CREATE TABLE events (
    -- AUTOINCREMENT, so that the position of a deleted event is never given out again.
    position INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    schema_version INTEGER NOT NULL,
    session_id TEXT NOT NULL,
    repository_path TEXT NOT NULL,
    repository_branch TEXT,
    source_name TEXT NOT NULL,
    source_version TEXT,
    subagent_id TEXT,
    launched_by_call_id TEXT,
    sequence INTEGER NOT NULL,
    occurred_at TEXT,
    received_at TEXT NOT NULL,
    type TEXT NOT NULL,
    actor TEXT NOT NULL,
    inferred INTEGER NOT NULL CHECK (inferred IN (0, 1)),
    copied_by_fork INTEGER NOT NULL CHECK (copied_by_fork IN (0, 1)),
    call_id TEXT,
    parent_event_id TEXT,
    raw_file TEXT,
    raw_offset INTEGER,
    payload TEXT NOT NULL,
    CHECK ((raw_file IS NULL) = (raw_offset IS NULL)),
    FOREIGN KEY (raw_file, raw_offset) REFERENCES raw_lines (file, byte_offset) ON UPDATE CASCADE
  ) STRICT;

  CREATE INDEX events_by_session ON events (session_id, position);
  CREATE INDEX events_by_raw_line ON events (raw_file, raw_offset);
  `,
  `
  CREATE TABLE quarantined_events (
    id INTEGER PRIMARY KEY,
    received_at TEXT NOT NULL,
    error TEXT NOT NULL,
    content TEXT NOT NULL UNIQUE
  ) STRICT;
  `,
  `
  ALTER TABLE raw_lines ADD COLUMN uuid TEXT
    GENERATED ALWAYS AS (CASE WHEN json_valid(content) THEN content ->> '$.uuid' END) VIRTUAL;
  CREATE INDEX raw_lines_by_uuid ON raw_lines (uuid) WHERE uuid IS NOT NULL;
  `,
];
