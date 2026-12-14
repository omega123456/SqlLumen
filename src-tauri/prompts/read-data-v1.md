Run one bounded read-only SELECT built from exact names you inspected. The user may need to approve it. Returns up to 100 rows.
count counts non-null values of its column: count a non-null key to count records. A join repeats rows, so count the key of the table you mean.
For a day, use ge on its start and lt on the next day's start from current_context.
Example, records created yesterday:
{"sources":[{"database":"shop","table":"bookings"}],"projections":[{"column":{"source":0,"name":"id"},"aggregate":"count"}],"filters":[{"column":{"source":0,"name":"created_at"},"comparison":"ge","literal":{"type":"text","value":"2026-12-13 00:00:00"}},{"column":{"source":0,"name":"created_at"},"comparison":"lt","literal":{"type":"text","value":"2026-12-14 00:00:00"}}],"limit":1}
