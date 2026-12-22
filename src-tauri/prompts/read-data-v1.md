Read up to {{row_limit}} rows using inspected names. Approval may be required.
Pass sources, projections and limit separately. Use JSON arrays, not strings. Columns use {"source":0,"name":"id"}. source is a zero-based index in sources.
Use current_context for dates. Counts omit nulls. Joins can repeat rows. Counting customer IDs does not count distinct customers.
Rows use projection labels like count_id. Fix invalid filters without dropping them. Add missing group keys as plain projections before attributing counts.
ENUM columns compare as label text but sort by position.
Only if a timeout allows it, retry the exact read once immediately, adding only "longerLimit":{"reason":"..."}.
Example: count confirmed bookings per property.
{"sources":[{"database":"shop","table":"bookings"}],"projections":[{"column":{"source":0,"name":"property_id"}},{"column":{"source":0,"name":"id"},"aggregate":"count"}],"filters":[{"column":{"source":0,"name":"status"},"comparison":"eq","literal":{"type":"text","value":"confirmed"}}],"groupBy":[{"source":0,"name":"property_id"}],"orderBy":[{"column":{"source":0,"name":"property_id"},"descending":false}],"limit":{{row_limit}}}
