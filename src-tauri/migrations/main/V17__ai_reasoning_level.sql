-- Migrate ai.enableReasoning to ai.reasoningLevel and drop obsolete AI settings.
-- Values in the settings table are JSON-encoded strings.

INSERT OR IGNORE INTO settings (key, value)
SELECT
    'ai.reasoningLevel',
    CASE
        WHEN value = '"false"' THEN '"none"'
        ELSE '"medium"'
    END
FROM settings
WHERE key = 'ai.enableReasoning';

DELETE FROM settings
WHERE key IN (
    'ai.enableReasoning',
    'ai.maxTokens',
    'ai.preferResponsesApi',
    'ai.retrieval.rerankEnabled',
    'ai.retrieval.feedbackBoost'
);
