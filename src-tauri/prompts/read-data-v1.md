Read up to {{row_limit}} rows using inspected names. Approval may be required.
Pass sources, projections and limit separately. Use JSON arrays, not strings. Column references use {"source":0,"name":"id"}. source is a zero-based index in sources.
Use current_context for dates. Counts omit nulls. Joins can repeat rows. Counting customer IDs does not count distinct customers.
Rows use projection labels like count_id. Fix invalid filters without dropping them. Add missing group keys as plain projections before attributing counts.
If the timeout result permits a retry, repeat the same read with longerLimit: {"reason":"..."}. Never use longerLimit otherwise.
Example: count confirmed bookings per property in ascending ID order.
{"sources":[{"database":"shop","table":"bookings"}],"projections":[{"column":{"source":0,"name":"property_id"}},{"column":{"source":0,"name":"id"},"aggregate":"count"}],"filters":[{"column":{"source":0,"name":"status"},"comparison":"eq","literal":{"type":"text","value":"confirmed"}}],"groupBy":[{"source":0,"name":"property_id"}],"orderBy":[{"column":{"source":0,"name":"property_id"},"descending":false}],"limit":{{row_limit}}}
