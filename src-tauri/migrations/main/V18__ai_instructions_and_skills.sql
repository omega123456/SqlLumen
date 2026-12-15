CREATE TABLE ai_instructions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    scope         TEXT NOT NULL CHECK (scope IN ('global', 'group', 'connection')),
    group_id      TEXT REFERENCES connection_groups(id) ON DELETE CASCADE,
    connection_id TEXT REFERENCES connections(id) ON DELETE CASCADE,
    content       TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    CHECK (
        (scope = 'global' AND group_id IS NULL AND connection_id IS NULL)
        OR (scope = 'group' AND group_id IS NOT NULL AND connection_id IS NULL)
        OR (scope = 'connection' AND group_id IS NULL AND connection_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX idx_ai_instructions_owner
    ON ai_instructions (scope, ifnull(group_id, ''), ifnull(connection_id, ''));

CREATE TABLE ai_skills (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    scope         TEXT NOT NULL CHECK (scope IN ('global', 'group', 'connection')),
    group_id      TEXT REFERENCES connection_groups(id) ON DELETE CASCADE,
    connection_id TEXT REFERENCES connections(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    description   TEXT NOT NULL,
    argument_hint TEXT NOT NULL DEFAULT '',
    invocation    TEXT NOT NULL DEFAULT 'both' CHECK (invocation IN ('both', 'user', 'model')),
    body          TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    CHECK (
        (scope = 'global' AND group_id IS NULL AND connection_id IS NULL)
        OR (scope = 'group' AND group_id IS NOT NULL AND connection_id IS NULL)
        OR (scope = 'connection' AND group_id IS NULL AND connection_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX idx_ai_skills_owner_name
    ON ai_skills (scope, ifnull(group_id, ''), ifnull(connection_id, ''), name);
