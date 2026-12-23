### Features
- AI assistant rebuilt as a connection-scoped agent that calls tools, with support for MCP servers, including private-network servers and automatic OAuth token renewal
- Custom instructions and reusable skills for the assistant
- Saved memories are typed notes, reviewed automatically after each turn
- Context usage meter, with compaction markers in the chat
- Configurable step limit per answer, grouped tool steps, and row counts and query duration shown for each step
- Answers that hit the model's output limit are marked as cut off, with a Continue action
- The assistant can query stored tool results instead of fetching them again
- Access mode picker in the assistant composer, and AI settings split into dedicated sub-pages
- Assistant activity shown in a flyout above the status bar

### Fixes
- Hook notices appear in step order within each round
- Clearer read error messages for malformed arguments
- Memory recall recovers after orphaned tables from dropped vector tables are cleaned up on startup
- A read that times out can be retried once under a longer limit

### Improvements
- Read timeouts are configured in minutes, with a separate cap on the longest read a user can approve
- Credentials on macOS are stored as individual Keychain items, migrated automatically
- Chat stays pinned to the newest output more reliably while answers stream
- Remote MCP tools are reached through one stable tool, so tool lists no longer change mid-session
- Stored-result previews are removed from chat tool details
- Default agent round limit is 25

See release assets for platform installers.
