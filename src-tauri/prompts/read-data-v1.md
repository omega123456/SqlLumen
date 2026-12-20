Read up to 100 rows using inspected names. Approval may be required.
Pass sources, projections and limit as separate required top-level arguments. Pass filters separately too. Use JSON arrays, never strings containing JSON.
Every column reference, including filters and projections, must be an object like {"source":0,"name":"id"}. source is the zero-based index in sources. Never use a bare column name.
Count non-null keys; joins repeat rows. Yesterday using current_context:
{"sources":[{"database":"shop","table":"orders"}],"projections":[{"column":{"source":0,"name":"id"},"aggregate":"count"}],"filters":[{"column":{"source":0,"name":"created_at"},"comparison":"ge","literal":{"type":"text","value":"2026-12-13"}},{"column":{"source":0,"name":"created_at"},"comparison":"lt","literal":{"type":"text","value":"2026-12-14"}}],"limit":1}
Rows are objects keyed by column (count_id for a count). Whole-table count per value:
{"sources":[{"database":"shop","table":"orders"}],"projections":[{"column":{"source":0,"name":"status"}},{"column":{"source":0,"name":"id"},"aggregate":"count"}],"groupBy":[{"source":0,"name":"status"}],"limit":100}
