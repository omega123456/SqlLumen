# SqlLumen

SqlLumen is a desktop client for MySQL and MariaDB. It runs on Windows, macOS and Linux.

[feature-tour.webm](https://github.com/user-attachments/assets/880d8494-3bfb-4e23-8316-ba2e578af400)

## Features

- Save your servers as connection profiles, with SSL/TLS and a tab color for each server.
- Browse databases, tables, views, routines, triggers and events in one tree.
- Write SQL in an editor with schema-aware autocomplete, formatting and warnings for unknown tables and columns.
- Open large results without delay. Rows load as you scroll.
- Edit table data in a grid, a form or a text view.
- Create and change tables, indexes and foreign keys in the table designer.
- Export results to CSV, JSON, XLSX or SQL. Dump and import whole databases, or copy them to another server.
- Ask an optional AI assistant about your schema and data. It works with any OpenAI-compatible endpoint. You decide whether it can read data.
- Use a light theme, a dark theme, or follow your operating system.

## Installation

Download the installer for your operating system from the [latest release](https://github.com/omega123456/SqlLumen/releases/latest).

| Operating system | Supported versions           | File to download       |
| ---------------- | ---------------------------- | ---------------------- |
| Windows          | Windows 10 and 11, x64       | `-setup.exe` or `.msi` |
| macOS            | Apple Silicon (M1 and later) | `.dmg`                 |
| Linux            | x64, Ubuntu and Debian-based | `.deb` or `.AppImage`  |

There is no build for Intel Macs.

### Windows

1. Download the `-setup.exe` file. The `.msi` file also works.
2. Run the installer.
3. If SmartScreen shows a warning, click "More info", then "Run anyway". The installer is not code-signed, so Windows does not recognize the publisher.
4. Open SqlLumen from the Start menu.

SqlLumen needs WebView2. Windows 10 and 11 include it. If it is missing, the installer downloads it.

### macOS

1. Download the `.dmg` file.
2. Open the disk image and drag SqlLumen into the Applications folder.
3. Open Terminal and run this command. The app is not notarized by Apple, so macOS reports it as damaged until you remove the quarantine flag.

   ```bash
   xattr -dr com.apple.quarantine /Applications/SqlLumen.app
   ```

4. Open SqlLumen from Applications or Spotlight.

You run step 3 only after you download a `.dmg` file. In-app updates do not need it.

### Linux

Install the runtime libraries first:

```bash
sudo apt update
sudo apt install -y libwebkit2gtk-4.1-0 libappindicator3-1 libgtk-3-0 libxdo3 libssl3 librsvg2-2
```

To install the `.deb` package, run this command in the folder that contains the file:

```bash
sudo apt install ./SqlLumen_*_amd64.deb
```

To use the AppImage instead, make it executable and start it:

```bash
chmod +x SqlLumen_*.AppImage
./SqlLumen_*.AppImage
```

SqlLumen saves passwords in the desktop keyring (GNOME Keyring or another Secret Service provider). If a password does not save, make sure that you started SqlLumen from a full desktop session and that the keyring is unlocked. Headless servers, WSL and minimal window managers often have no keyring.

## Getting started

1. Open SqlLumen. The Connections page opens.
2. Add a server. Enter its host, port, user and password, or paste a `mysql://` URL into the search field.
3. Click "Test connection", then save the profile.
4. Click the server tile to connect.
5. Open a query tab, write SQL and run it. Run the statement at the cursor, or run all statements in the editor.

To set up the AI assistant, open Settings, then AI. Enter your endpoint and choose a chat model. The model must support tool calling.

## Updating

SqlLumen checks GitHub for new releases. When an update is available, a banner appears in the app. You can also check in Settings, then Updates.

| Install type   | How to update                                                                   |
| -------------- | ------------------------------------------------------------------------------- |
| Windows        | Download the update in the app, then restart.                                   |
| macOS          | Download the update in the app, then restart.                                   |
| Linux AppImage | Download the update in the app, then quit and open SqlLumen again.              |
| Linux `.deb`   | Download the new `.deb` from the releases page and install it over the old one. |

On macOS, the first update after `v4.7.1` asks for Keychain access to move your saved passwords. After you allow it, do not go back to `v4.7.1` or earlier, because those versions cannot read the moved passwords.

## Uninstalling

- Windows: open Settings, then Apps, then Installed apps. Select SqlLumen and click "Uninstall".
- macOS: quit SqlLumen and move it from Applications to the Trash. To also remove settings, delete `~/Library/Application Support/app.sqllumen.desktop` and `~/Library/Caches/app.sqllumen.desktop`.
- Linux: run `sudo apt remove sqllumen`, or delete the AppImage file.

## Building from source

You need Node.js LTS, pnpm, Rust stable and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system.

```bash
git clone https://github.com/omega123456/SqlLumen.git
cd SqlLumen
pnpm install
pnpm tauri dev
```

Run `pnpm tauri build` to build an installer. Contributors can read [CLAUDE.md](CLAUDE.md) for the architecture and the test workflow.

## License

[MIT](LICENSE)
