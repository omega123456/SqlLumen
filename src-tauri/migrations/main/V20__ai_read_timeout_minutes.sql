INSERT OR IGNORE INTO settings (key, value)
SELECT 'ai.assistant.readTimeoutMinutes',
       printf('"%d"', (MIN(MAX(CAST(trim(value, '"') AS INTEGER), 1), 600) + 59) / 60)
FROM settings
WHERE key = 'ai.assistant.readTimeoutSeconds';

DELETE FROM settings WHERE key = 'ai.assistant.readTimeoutSeconds';
