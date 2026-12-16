-- Migration 019: Unify connection_memories, group_memories and global_memories
-- into a single structured ai_memories table with SQL-specific types, summaries,
-- updated_at timestamps, and ON DELETE CASCADE foreign keys.

CREATE TABLE ai_memories (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    scope         TEXT NOT NULL CHECK (scope IN ('global', 'group', 'connection')),
    group_id      TEXT REFERENCES connection_groups(id) ON DELETE CASCADE,
    connection_id TEXT REFERENCES connections(id) ON DELETE CASCADE,
    memory_type   TEXT NOT NULL DEFAULT 'domain'
                  CHECK (memory_type IN ('domain', 'schema', 'gotcha', 'preference')),
    summary       TEXT NOT NULL,
    content       TEXT NOT NULL,
    source        TEXT NOT NULL DEFAULT 'manual'
                  CHECK (source IN ('manual', 'assistant')),
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL,
    CHECK (
        (scope = 'global' AND group_id IS NULL AND connection_id IS NULL)
        OR (scope = 'group' AND group_id IS NOT NULL AND connection_id IS NULL)
        OR (scope = 'connection' AND group_id IS NULL AND connection_id IS NOT NULL)
    )
);

INSERT INTO ai_memories
    (scope, group_id, connection_id, memory_type, summary, content, source, created_at, updated_at)
SELECT
    'global',
    NULL,
    NULL,
    'domain',
    CASE
        WHEN instr(trim(replace(content, char(13), '')), char(10)) > 0
        THEN substr(trim(substr(trim(replace(content, char(13), '')), 1, instr(trim(replace(content, char(13), '')), char(10)) - 1)), 1, 120)
        ELSE substr(trim(replace(content, char(13), '')), 1, 120)
    END,
    content,
    CASE WHEN source IN ('manual', 'assistant') THEN source ELSE 'manual' END,
    created_at,
    created_at
FROM global_memories;

INSERT INTO ai_memories
    (scope, group_id, connection_id, memory_type, summary, content, source, created_at, updated_at)
SELECT
    'group',
    group_id,
    NULL,
    'domain',
    CASE
        WHEN instr(trim(replace(content, char(13), '')), char(10)) > 0
        THEN substr(trim(substr(trim(replace(content, char(13), '')), 1, instr(trim(replace(content, char(13), '')), char(10)) - 1)), 1, 120)
        ELSE substr(trim(replace(content, char(13), '')), 1, 120)
    END,
    content,
    CASE WHEN source IN ('manual', 'assistant') THEN source ELSE 'manual' END,
    created_at,
    created_at
FROM group_memories
WHERE group_id IN (SELECT id FROM connection_groups);

INSERT INTO ai_memories
    (scope, group_id, connection_id, memory_type, summary, content, source, created_at, updated_at)
SELECT
    'connection',
    NULL,
    connection_id,
    'domain',
    CASE
        WHEN instr(trim(replace(content, char(13), '')), char(10)) > 0
        THEN substr(trim(substr(trim(replace(content, char(13), '')), 1, instr(trim(replace(content, char(13), '')), char(10)) - 1)), 1, 120)
        ELSE substr(trim(replace(content, char(13), '')), 1, 120)
    END,
    content,
    CASE WHEN source IN ('manual', 'assistant') THEN source ELSE 'manual' END,
    created_at,
    created_at
FROM connection_memories
WHERE connection_id IN (SELECT id FROM connections);

DROP TABLE connection_memories;
DROP TABLE group_memories;
DROP TABLE global_memories;

CREATE INDEX idx_ai_memories_scope_updated ON ai_memories (scope, updated_at DESC);
CREATE INDEX idx_ai_memories_group_id ON ai_memories (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX idx_ai_memories_connection_id ON ai_memories (connection_id) WHERE connection_id IS NOT NULL;
