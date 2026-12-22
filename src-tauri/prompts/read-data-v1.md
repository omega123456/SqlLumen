Read up to {{row_limit}} rows using inspected names. Approval may be required.
One call builds one SELECT. Call inspect_table first for every table you use.

Send only these arguments: sources, projections, joins, filters, matchAny, groupBy, orderBy, limit, longerLimit. sources, projections and limit are always required. Send JSON arrays, not strings.

A COLUMN is always {"source":0,"name":"id"}. source is the table's position in sources: 0 is the first table, 1 the second. name is an inspected column name, never a table name.

EACH ENTRY LOOKS LIKE THIS:
- sources: {"database":"shop","table":"bookings"}. The database goes here and nowhere else.
- projections: {"column":COLUMN} or {"column":COLUMN,"aggregate":"count"}. Aggregates: count, sum, min, max, average.
- joins: {"left":COLUMN,"right":COLUMN}. One entry for each table after the first. left is the key column in an earlier table, right is the matching key column in the new table.
- filters: {"column":COLUMN,"comparison":"eq","literal":{"type":"integer","value":5}}. Comparisons: eq, ne, lt, le, gt, ge. There is no in, not in, like or between. To exclude two values, send two ne filters. For a date range, send ge and lt. Use type integer or number for numeric columns, and text for text, ENUM and date columns. Filters are combined with AND. Set matchAny to true for OR.
- groupBy: COLUMN. With an aggregate, list every projection that has no aggregate here too.
- orderBy: {"column":COLUMN,"descending":false}. With groupBy, use only groupBy columns. You cannot order by a count.

RULES:
- To show names instead of IDs, join the tables in one call. Do not look IDs up later.
- If a call fails, fix what the error names and send the whole call again. Do not drop filters.
- Counts omit nulls and are not distinct. Joins can repeat rows. ENUM columns sort by position.
- Results use labels like count_id. Never use those labels in a call.
- Use current_context for dates.
- Only if a timeout allows it, immediately retry the exact read once, adding only "longerLimit":{"reason":"..."}.

EXAMPLE. Bookings created in March, without statuses 8 and 9, counted per customer. Copy this shape:
{"sources":[{"database":"shop","table":"bookings"},{"database":"shop","table":"customers"}],"joins":[{"left":{"source":0,"name":"customer_id"},"right":{"source":1,"name":"id"}}],"projections":[{"column":{"source":1,"name":"id"}},{"column":{"source":1,"name":"surname"}},{"column":{"source":0,"name":"id"},"aggregate":"count"}],"filters":[{"column":{"source":0,"name":"created_at"},"comparison":"ge","literal":{"type":"text","value":"2026-03-01"}},{"column":{"source":0,"name":"created_at"},"comparison":"lt","literal":{"type":"text","value":"2026-04-01"}},{"column":{"source":0,"name":"status"},"comparison":"ne","literal":{"type":"integer","value":8}},{"column":{"source":0,"name":"status"},"comparison":"ne","literal":{"type":"integer","value":9}}],"groupBy":[{"source":1,"name":"id"},{"source":1,"name":"surname"}],"orderBy":[{"column":{"source":1,"name":"id"},"descending":false}],"limit":{{row_limit}}}
For one table, leave out joins and use source 0 everywhere.
