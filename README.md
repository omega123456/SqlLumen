# SqlLumen

A fast, lightweight **desktop MySQL and MariaDB client** for **Windows, macOS, and Linux**. SqlLumen pairs an object browser, a Monaco-based SQL editor, and a tabbed workspace with large-result handling, background data transfers, and an optional AI assistant. It is a native [Tauri](https://tauri.app/) 2 app: **database work runs in Rust**, and the React 19 UI talks to it over typed IPC.

[feature-tour.webm](https://github.com/user-attachments/assets/880d8494-3bfb-4e23-8316-ba2e578af400)

## Contents

- [Installation](#installation)
  - [System requirements](#system-requirements)
  - [Windows](#windows)
  - [macOS](#macos)
  - [Linux](#linux)
  - [Updating](#updating)
  - [Uninstalling](#uninstalling)
- [Features](#features)
- [Settings and diagnostics](#settings-and-diagnostics)
- [Development](#development)
- [Releasing](#releasing)
- [License](#license)

## Installation

Download the latest installer from **[GitHub Releases](https://github.com/omega123456/SqlLumen/releases/latest)**.

### System requirements

| OS          | Supported                                        | Release assets                |
| ----------- | ------------------------------------------------ | ----------------------------- |
| **Windows** | Windows 10 / 11, x64                             | `.exe` (NSIS setup) or `.msi` |
| **macOS**   | Apple Silicon (M-series)                         | `.dmg`                        |
| **Linux**   | x64, Ubuntu / Debian-based desktop distributions | `.deb` or `.AppImage`         |

Intel Macs are not currently built.

### Windows

1. Download the `…-setup.exe` (recommended) or the `.msi` from the [latest release](https://github.com/omega123456/SqlLumen/releases/latest).
2. Run the installer and follow the prompts. The installers are not code-signed, so SmartScreen may warn about an unrecognised publisher. Choose **More info → Run anyway**.
3. Launch **SqlLumen** from the Start menu.

Notes:

- **WebView2** is required. It ships with Windows 10 / 11; if it is missing, the installer fetches it.
- Windows 11 gets a native **Mica** window backdrop; Windows 10 uses a solid background.

### macOS

1. Download the `.dmg` from the [latest release](https://github.com/omega123456/SqlLumen/releases/latest).
2. Open the disk image and drag **SqlLumen** into **Applications**.
3. Clear the quarantine flag. The app is **not Apple-notarized**, so Gatekeeper reports it as "damaged" or refuses to open it otherwise:
   ```bash
   xattr -dr com.apple.quarantine /Applications/SqlLumen.app
   ```
4. Launch SqlLumen from Applications or Spotlight. If Gatekeeper still prompts, right-click the app, choose **Open**, then confirm **Open**.

Use this only for builds you trust. You need to do step 3 only for the first install, or after downloading a new `.dmg` by hand; in-app updates keep the flag cleared.

### Linux

SqlLumen publishes **Linux x64** builds for Ubuntu / Debian-based desktops. Two formats are available:

**`.deb` (Ubuntu / Debian)**

```bash
sudo apt install ./SqlLumen_x.x.x_amd64.deb
```

**AppImage (portable)**

```bash
chmod +x SqlLumen_*.AppImage
./SqlLumen_*.AppImage
```

Install the runtime libraries first if they are missing:

```bash
sudo apt update
sudo apt install -y libwebkit2gtk-4.1-0 libappindicator3-1 libgtk-3-0 libxdo3 libssl3 librsvg2-2
```

Package names can vary slightly between releases. If one is unavailable, install the closest equivalent.

**Saved passwords** use the desktop keyring through the Secret Service API. [GNOME Keyring](https://wiki.gnome.org/Projects/GnomeKeyring) is the recommended provider. If saving or loading a password fails with a keyring-unavailable or locked message:

- Check that a Secret Service provider is running in your desktop session:
  ```bash
  busctl --user list | grep org.freedesktop.secrets
  ```
- If the keyring is locked, unlock it by signing in to your desktop session or by opening your keyring or passwords app. Then retry.
- Headless servers, WSL, and minimal window managers often have no user D-Bus session or Secret Service. Launch SqlLumen from a full desktop session so it can reach the keyring.

SqlLumen never stores database passwords outside the OS credential store. Development builds use a separate credential store entry or service, so they start without saved passwords or MCP credentials. Re-enter saved passwords and MCP tokens or API keys, or sign in to MCP servers again, when you first use a development build with separate storage.

### Updating

SqlLumen checks GitHub Releases for updates. When one is available, a banner appears in the app. Updates are signature-verified before they are installed. You can also check manually in **Settings → Updates**.

- **Windows** — download the update, then restart to finish.
- **macOS** — in-app updates work on supported installs.
- **Linux AppImage** — in-app updates work. After the download finishes, quit and reopen the app to apply it; Linux does not relaunch automatically.
- **Linux `.deb`** — does not use in-app updates. Download the newer `.deb` from [Releases](https://github.com/omega123456/SqlLumen/releases/latest) and install it over the old one.

On macOS, expect a Keychain prompt when SqlLumen first needs a saved credential after an update. If you allow access, SqlLumen copies the credentials into a new Keychain item and reads them back before it deletes the old item. If you deny access, the old item stays in place and SqlLumen tries again the next time it needs a credential. macOS may also ask for permission to delete the old item. SqlLumen leaves older per-connection Keychain items named with UUIDs alone.

After SqlLumen moves the credentials, do not downgrade to `v4.7.1` or earlier. Those versions cannot read the new item. Quit one version before you open another. The move does not cover credentials that another app or person edits or deletes, or changes that result from restoring the Keychain from a backup.

### Uninstalling

- **Windows** — **Settings → Apps → Installed apps → SqlLumen → Uninstall**.
- **macOS** — quit SqlLumen and move `/Applications/SqlLumen.app` to the Trash. To remove settings and caches as well, delete `~/Library/Application Support/app.sqllumen.desktop` and `~/Library/Caches/app.sqllumen.desktop`.
- **Linux** — remove the `.deb` with your package manager (for example `sudo apt remove sqllumen`); delete the AppImage file for the portable build.

## Features

**Connections and navigation**

- **Connections page** — a full-window page lists your saved servers as tiles, grouped, with the four most recently used under **Recent** once more than six are saved. Click a tile (or focus it and press Enter) to connect; a server that is already open switches to its tab. To open another session of the same server, use the stacked-plus icon on its tile or **Open in new session** in its **…** menu. Each tile shows when you last connected, its user, and whether it is read-only or uses TLS. Arrow keys move between tiles and E edits one. The search field filters tiles as you type, and pasting a `mysql://` URL shows what it found with **Save and connect** or **Review all settings** (the password is never shown, and `mysqlx://` URLs are refused with a reason). If a server has no saved password and rejects the login, the tile asks for the password and can save it. With a session open, **+** in the tab bar shows the page over the workspace and Esc returns to it
- **Connection profiles** — a server's settings read as text in four sections (Server, Sign-in, Security, Name and behaviour); Edit opens one section at a time with Discard and Save in a bar at the bottom, and Test connection checks the settings on screen. Security offers five SSL modes: Disabled, Preferred (encrypt when the server supports it), Required, Verify CA, and Verify identity (also checks the certificate matches the host). A client certificate and key must be set together. Each profile can have a tab colour so you always know which server you are in
- **Object browser** — browse databases, tables, views, routines, triggers, events, and favourites from one tree. While you scroll a large database, the active database stays pinned at the top
- **Command palette** — search the active connection's schema, jump to recent objects, and filter by database or object type. On a table data view, the palette can search that table's columns
- **Workspace tabs** — query, table-data, schema, and designer tabs with inline rename, context-menu actions, and drag-and-drop reordering. Tab groups switch in a rail beside the tab strip
- **Session snapshots** — capture the open connections and tabs on demand, restore an earlier session, and let SqlLumen save snapshots on close, daily, or weekly (daily and weekly snapshots roll over at local midnight and on local Monday)

**Query editor**

- **Monaco SQL editor** — syntax highlighting, completion-oriented tooling, formatting, and find and replace
- **Schema-aware autocomplete** — databases, tables, columns, routines, and built-in functions, ranked for the clause you are in. Table aliases, CTE names and aliases, and derived-table aliases complete their columns after a `.`
- **Semantic highlighting** — the editor parses each statement and colours databases, tables, table aliases, columns, column aliases and function calls by their role, not just by word shape. Scripts longer than 200,000 characters keep the plain keyword colouring
- **Other occurrences of the word at the caret** — with the caret on a word, or that word selected, the same word elsewhere in the script turns semibold. The word under the caret itself is left as it is, so it never looks selected
- **Unknown table and column warnings** — while a connection's schema is loaded, a misspelled table (`FROM ordrs`) or database qualifier, or an unknown column of a qualified name (`u.emial`), gets a yellow squiggle with an "Unknown table" or "Unknown column" hover. Unqualified tables resolve against the latest `USE`, then the connection's active database, then the database selected in the object browser. Unqualified columns, CTEs, derived tables, tables the script creates, and the system schemas (`mysql`, `sys`, `information_schema`, `performance_schema`) are never flagged, and nothing is flagged without a connection or before the schema has loaded
- **Multi-statement execution** — run the statement at the cursor, or every statement in the editor
- **Execute all and copy result path** — for SQL handed over by a coding agent. Pick it from the arrow beside **Execute all**, or press Ctrl+Alt+Enter (⌘⌥↩ on macOS). SqlLumen creates a run folder under the OS temp folder (`sqllumen/agent-runs/<time>/`) and copies the path of its `run.md` to the clipboard as the run starts, ready to paste back to the agent. Every statement runs as usual and the grid shows each result up to the row ceiling, while every row, including those past the ceiling, is written to one CSV file per result set in query order, without the grid's sort and filter. The status bar shows the run's progress from any tab, with Cancel when you are on another tab; other tabs on the same connection wait until a long run finishes. A toast reports whether the run completed, was cancelled, stopped at an error or couldn't write a file. `run.md` records the same outcome and lists each statement's SQL with its row count, affected rows or error, the statements that did not run, and links to the CSVs. Cancelling keeps the rows written so far and marks that result as incomplete. In the CSVs, NULL is written as `\N` and binary values as `0x` hex. A truncated result from such a run offers **Copy run file path** instead of a full export. Run folders are readable only by your user and are deleted when SqlLumen starts once they are more than 7 days old. **Copy last run file path** in the same menu copies the latest path again
- **Shared session per connection** — all query windows of a connection share one MySQL session, so `SET @x`, `USE`, temporary tables, and transactions carry over between runs and windows
- **AI diff and review** — review suggested SQL as a diff against the original unchanged editor selection before you apply it; Copy remains available even after the editor changes

**AI assistant**

- **Connection-scoped chats** — each open connection owns in-memory chats shared across every workspace tab (query, table data, schema, designer, and object editor). Switching tabs, switching connections, or closing the right pane does not cancel active work; closing a connection ends its chats. A narrow window opens the pane as a drawer without losing the selected chat or draft
- **Composer** — one card holds any attached editor selection or chosen command/skill chip, a text box that starts two lines tall and grows to eight, the database access mode, the thinking effort (disabled while an answer runs), an instructions popover button when any custom instructions apply, the context meter, and a round Send button that turns into Stop while the assistant answers. Enter sends; Shift+Enter adds a line; `/` opens commands and skills
- **Custom instructions** — standing instructions scoped to **Global**, a connection **Group**, or a **Connection** (up to 8,000 characters per scope), appended to the system prompt in Global → Group → Connection order so narrower scopes take precedence when two conflict. Managed in **Settings → AI → Instructions** with a **What the assistant receives** preview; edits apply on the next message and leave an **Instructions updated** marker in the chat. When at least one scope has instructions, a footer button in the composer shows the active scope count and opens a quick summary popover with shortcuts to edit instructions or manage skills
- **Skills and the `/` menu** — reusable skills with a name, description, body (up to 20,000 characters), optional argument hint, and invocation setting (**You or the assistant**, **Only you**, or **Only the assistant**), scoped Global, Group, or Connection so narrower scopes override broader ones of the same name. Typing `/` opens a searchable menu grouped into **Commands** (such as `/remember`) and **Skills** for the active connection; Enter or Tab attaches the highlighted item as a chip (Backspace on an empty text box removes it, and Enter sends even with no extra text). The assistant sees model-invocable skills in its `load_skill` tool and loads a skill's full instructions inline when it fits; both user-run and assistant-chosen skills appear in the transcript with a collapsible **Instructions** disclosure and stay pinned in the prompt if older messages are summarised. Managed in **Settings → AI → Skills**
- **Live answers** — the chat follows new text as the assistant writes. Scroll up to pause. Scroll back to the bottom to resume.
- **Context usage** — the composer shows a ring and **Context N%** before Send. 100% is the point where SqlLumen summarises older messages (the context window minus the space kept for the reply), not the full window, so it moves when you change the window size or the thinking effort. The value is the size of the last request and updates after each model round. It is the model's own count when the endpoint reports one (SqlLumen asks for it with `stream_options.include_usage`, and stops asking if the endpoint rejects the field); otherwise it is an estimate, marked **≈**, scaled by the model's last reported count when there is one. The same number decides when summarising starts. Hover for one line, or click for the breakdown: last input, where summarising starts, the space reserved for the reply, the window size and whether the count is reported or estimated. The ring turns amber from 80%, the panel then offers **New chat**, and it turns red only if a chat could not be shortened to fit. In a narrow composer only the ring is shown
- **Summaries in the chat** — while older messages are being summarised, the chat shows **Summarising earlier messages…**. A marker then records what happened: **Earlier messages summarised** or **Shortened without a summary**, with the message count before and after, and whether the model had rejected the request as too long. The newest summary marker has **View summary**, which shows the summary the assistant now works from
- **Database clock** — each message you send captures the database session's date, time, `@@session.time_zone` (`SYSTEM` means the server's own zone), observed UTC offset and the start of today and yesterday through one metadata-only query on the background pool. It never uses your computer's clock and reads no table rows. The model sees this snapshot as a `current_context` tool result after your message, and it stays frozen for that message; the next message captures a fresh one. If the clock cannot be read, the snapshot says so. A read is invalidated if the session time zone changed since you sent the message; send the question again
- **Memory and discovery** — saved memories (typed as `domain`, `schema`, `gotcha`, or `preference`, each with a one-line summary and detailed note) are surfaced through two layers: a bounded Saved Memories Index in the system prompt (so the assistant always knows what exists across global, group, and connection scopes) and fast per-turn semantic recall when an embedding model is configured (shown as a collapsible recalled-memories line in the chat timeline and deduplicated per chat). The assistant can also inspect details on demand (`read_memory`, `search_memories`) and save, edit, or delete **connection-scoped** memories itself (`save_memory`, `edit_memory`, `delete_memory`; group and global memories stay read-only to the assistant). After answering a turn that investigated the database or followed up in a chat, the assistant may automatically review the exchange to capture verified discoveries or user corrections as connection memories: **Reviewing memories…** appears while this check runs, any saved or updated memory appears in the chat with a collapsible **Show** / **Hide** details card (if nothing is worth saving, the indicator disappears), and pressing **Stop** during the review skips it while keeping the answer. Saving and editing work even without an embedding model configured, with embeddings updated on a best-effort basis. `search_schema` matches a literal name part, `search_schema_semantic` (when an embedding model is configured) takes a natural-language description, and `inspect_table` lists columns, keys and foreign keys. Long result lists return a first page with a cursor for the next page; pages are kept privately in the chat's temporary storage and are never re-queried
- **Read request errors** — if the assistant sends a string instead of an array, misformats a filter or projection column, or omits a required argument, SqlLumen identifies the field and explains the expected format. The malformed request runs no SQL.
- **Read evidence** — below each answer, a label summarises that message's database reads: no read, no successful read, or the number of successful, limited (more rows matched than the requested limit, or the size limit was reached) and unsuccessful reads. A read that returns exactly its requested number of rows, such as a single count, is complete. If several rounds add no new evidence, the assistant is told to answer from what it has; a read counts as new evidence only when it is complete. A successful read shows that data was read, not that the answer is correct; SQL explanations need no read
- **Model compatibility** — works with OpenAI-compatible Chat Completions endpoints using a chat model that supports **native tool calling**. Plain model text is never executed as a tool call. Direct schema search and metadata inspection require no embeddings; configuring an embedding model is optional and enables semantic schema search alongside scoped `/remember` memories
- **Database safety and read approvals** — schema inspection is always available when the assistant is enabled, without sampling rows. In **Settings → AI → Assistant**, **Database access** defaults to **No database reads**. Choose **Ask before each read** or **Read without asking** to allow reads and configure the timeout (5–600 seconds). In each chat, the access control in the composer picks one of three modes: **Reads off** (no queries), **Ask first** (each SELECT waits for approval) or **Auto-read** (SELECT runs without asking, shown in red). New chats start from the settings defaults, and the mode can be changed while an answer is running. Only structured, nonlocking read-only queries constructed by SqlLumen over ordinary InnoDB base tables (`READ COMMITTED` or `REPEATABLE READ`) may run on isolated background checkouts (never the editor's shared session). Writes, DDL, explicit locks, locking reads, raw SQL, and agent transaction control are always blocked. When approval is required, SqlLumen displays the exact SQL, ordered typed bound values, target, and limits (100 rows, 64 KiB UTF-8 result ceiling, configurable deadline defaulting to 60 s) and waits for **Approve once** per execution. Each query stays beside its tool call as its status changes from approval to completion. Only the current model response or wait indicator shows a cursor. The **Assistant activity** entry in the status bar shows what needs approval, what is running, and what is queued. Click it to open a flyout above the status bar. **Needs you** lists approvals oldest first, with a three-line SQL preview and **Approve once** / **Reject**. **In progress** lists reads across all connections, longest-running first. Each read shows its elapsed time, the time left before it times out, a progress bar that turns amber near the deadline, and Stop, Cancel or Try again. The chevron on a row shows the full SQL, its bound values and **Copy SQL**, and a chat title opens that chat. Clicking outside the flyout, pressing Escape, clicking the status-bar entry again or tabbing out of it closes the flyout. Closing it never approves, rejects or stops anything
- **Remote external tools (MCP)** — connects to remote Streamable HTTP MCP servers over HTTPS using browser OAuth (PKCE), bearer tokens, or API keys (no local MCP processes or inbound MCP server). Servers and their sign-in servers may be on public or private networks (for example behind a VPN), but never on localhost or link-local addresses. Browser sign-in follows the authorization server the MCP server advertises, even on another host (for example Keycloak or Entra ID), and remembers it: if the server later names a different one, SqlLumen signs you out instead of following it. In **Tools (MCP)**, use **Add server** or **Edit…** to configure a server. Changing the endpoint or sign-in settings disables the server and signs you out. Under **Sign-in options** you can enter a pre-registered **Client ID** for sign-in servers that refuse automatic registration, and an **Authorization server** URL to pin the sign-in server instead of discovering it. Signing in is separate from enabling a server. Enabled, signed-in servers reconnect when SqlLumen starts, and their sign-in is renewed before it expires, so their tools stay available without clicking **Refresh tools**; the assistant is told which servers are connected. Enabling a server trusts it globally across all connections without per-call prompts, and newly added tools start enabled unless you disable them (disabled choices persist across refreshes and restarts). Remote services receive only authorized tool arguments, never a SqlLumen database handle, but enabling one can disclose chat text, schema details, or query results to that external service
- **Credential privacy, temporary storage, and logging** — MCP credentials and OAuth tokens stay exclusively in the OS credential store (Windows Credential Manager, macOS Keychain, Linux Secret Service) and never appear in settings, snapshots, prompts, or assistant diagnostics. Large tool responses (over 8 KiB) are kept in owner-restricted temporary folders under `<OS temp>/sqllumen/assistant/` (capped at 16 MiB per response and 64 MiB per chat), removed when a chat is deleted or a connection closes, and cleaned up on startup via exclusive OS leases on Windows, macOS, and Linux. On macOS and Linux, SqlLumen changes an existing `<OS temp>/sqllumen/` folder from `0755` to `0700` only if you own it. SqlLumen refuses symbolic links and folders that other users can write to. SqlLumen's independent MySQL query log records assistant database queries (managed under **Settings → Logging**); temporary file cleanup does **not** delete query logs or data already sent to an AI provider or remote MCP server

**Results at scale**

- **Windowed results** — the first 1,000 rows arrive with the result, and the rest load as you scroll, so large result sets stay responsive
- **Row ceiling** — a configurable maximum (default 100,000 rows) keeps memory use bounded. Truncated results are marked clearly in the status bar and the result tab. A table-data page holds at most this many rows: when a full page reaches it, a row you insert is still saved, but a warning says it isn't shown until you go to another page or raise the limit
- **Full export** — export a truncated result by re-running its SQL in the original database
- **Grid, form and text views** — table data and query results share one data view, so both offer grid, form and text view. Switching to form or text view and back keeps the grid's scroll position and checked rows. Text view keeps its column header pinned while you scroll, shows line breaks inside a value as `¶` and tabs as `»` so every row stays on one aligned line, and opens instantly when you come back to it unless the sort or filter changed. It scrolls smoothly through all 5,000 rows, however wide they are. Monospaced text across the app (grid cells, text view, SQL previews) uses JetBrains Mono without ligatures, so sequences like `!=` and `->` show exactly as typed. Table data pages are windowed like query results, and on table data too the status bar shows progress while checked rows are copied or deleted. When a cached table page expires, it reloads on its own, after any unsaved edit is saved or discarded. When rows or a sort or filter fail to load, table data shows the same Retry band as query results, and the status bar's Cancel stops a long copy on table data too
- **Inline editing** — edit table-data cells and grid rows directly, with the shared data grid used across table data and query results. Tab and Shift+Tab move to the next or previous column; pressing them while a cell editor is open saves the value first. Generated (virtual or stored) columns are read-only: their header shows **ƒx** and the form view labels them **(Generated)**
- **Clone row** — duplicate the clicked row, or the one checked row, into a new unsaved row. Every value is copied, including BLOB bytes up to 10 MB, except auto-increment, generated and binary key columns, which are left for the database or for you to fill in. Add row and Clone row also work when the only key is a NOT NULL unique key, and the grid scrolls to the new row

**Data transfer**

- **Copy to Another Host** — copy selected tables, routines, triggers, and events from one database to a different saved host, with progress tracking and cancel support
- **SQL dump and import** — export a database to SQL and import SQL files, running in the background
- **Export** — results and table data to CSV, JSON, XLSX, and SQL. Table-data SQL exports are written in UTC and set the time zone at the top of the file, so TIMESTAMP values import unchanged on any server
- **BLOB viewing and editing** — inspect and edit binary values in place. The Text and Hex tabs open at once and fill in progressively behind a loading indicator; Text previews the first 64 KB and Hex the first 16 KB of a larger value, so save to file to see all of it

**Schema and design**

- **Table designer** — create and alter tables: columns, indexes, and foreign keys in one editor
- **Object editor** — edit and save routine, trigger, event, and view definitions, and drop objects
- **Schema info** — inspect columns, indexes, and relations for any table or view, with **Alter table** and **View data** actions
- **Process list** — watch the server's running processes

**Look and feel**

- **Light, dark, or system theme** — follows the OS by default, with a Fluent-style interface and the SQL editor on a darker well
- **Native desktop app** — a smaller footprint than typical Electron apps, built on Tauri

## Settings and diagnostics

Open Settings from the app. It is split into:

- **General** — application behaviour, theme, zoom, and workspace and session restore
- **Editor** — editor behaviour and formatting
- **Results** — the auto-`LIMIT` row limit, the maximum rows kept per result, and table-data display options
- **Logging** — the in-app log viewer, log level, and CSV export for diagnostics. Assistant diagnostics record only structured metadata per tool call and turn (an opaque turn id, round, tool kind or `remote`, status, elapsed time, result and byte counts, completeness, new-evidence count, hook reason code and how the turn ended). They never contain prompts, SQL, bound values, database or table names, memories, result text, raw errors, file paths, credentials or remote payloads. The MySQL query log and provider logs are separate. Everything in a chat (including the database clock snapshot and tool results) is sent to the configured AI provider
- **AI** — **Assistant** shows setup status and controls access and reasoning for new chats. **Connection & models** lets you choose a chat model, adjust model parameters and configure optional embeddings even while AI is off. Search tuning uses fixed defaults. **Reset this page** affects only the current page; **Save** applies pending changes across pages. Changes to **Tools (MCP)**, **Memories**, **Instructions**, and **Skills** apply immediately, including the default `/remember` scope. Edit any memory's type, summary, or details, drag it, or choose **Move to…** to change its scope; assistant memory changes refresh the list live.
- **Updates** — release checks, downloads, and the restart flow

## Development

Contributors and people who want to build from source need:

- [Node.js](https://nodejs.org/) LTS and [pnpm](https://pnpm.io/) (`corepack enable`)
- [Rust](https://www.rust-lang.org/tools/install) stable
- The [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS

```bash
git clone https://github.com/omega123456/SqlLumen.git
cd SqlLumen
pnpm install
pnpm tauri dev      # run the app with hot reload
pnpm tauri build    # build installable bundles for your OS
```

| Command                     | Purpose                                           |
| --------------------------- | ------------------------------------------------- |
| `pnpm tauri dev`            | Run the full app (Rust and frontend)              |
| `pnpm dev`                  | Frontend only, on port 1420                       |
| `pnpm tauri build`          | Build installable bundles for your OS             |
| `pnpm test:all`             | Vitest, Rust, and Playwright suites with coverage, run by tdeck (`tdeck.yml`) |
| `pnpm lint` / `pnpm clippy` | Lint the frontend and the Rust backend            |
| `pnpm typecheck`            | TypeScript and `cargo check`                      |

For the full test suite, install the extra tools: `cargo install cargo-nextest cargo-llvm-cov`, `rustup component add llvm-tools-preview`, and `pnpm exec playwright install chromium`.

[CLAUDE.md](CLAUDE.md) covers architecture, IPC conventions, styling rules, and the test workflow for contributors.

## Releasing

The [release workflow](.github/workflows/release.yml) builds and publishes a GitHub Release with the Windows, macOS, and Linux assets above. It runs when a `v*` tag is pushed or when triggered manually from the Actions tab.

Run **`pnpm release:tauri-version`** to bump the version, write release notes, build, and then commit, tag, and push. The release notes live in [`.github/tauri-release-body.md`](.github/tauri-release-body.md).

## License

[MIT](LICENSE)
