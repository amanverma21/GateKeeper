# GateKeeper

See, search, change and mock every API call from an **Android emulator, Android phone or iOS Simulator**.
No URL changes, no app changes. One click on, one click off. Runs on macOS and Windows.

- Live traffic with JSON preview, headers, timing and decoded tokens
- Mock any response, redirect calls to your local server, change headers, drop connections
- Slow 3G, flaky and offline network simulation
- Edit and resend any call, copy as cURL, import and export HAR
- Built-in **MCP server**, so Claude (or any MCP client) can read traffic, create mocks and drive the device

## Install

### From the command line

macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/amanverma21/GateKeeper/master/scripts/install/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/amanverma21/GateKeeper/master/scripts/install/install.ps1 | iex
```

Both download the latest release for your computer, check its SHA-256 checksum, install it and open it. The macOS script picks Apple silicon or Intel for you and removes the "unidentified developer" prompt. To install a specific version, set `GATEKEEPER_VERSION=v0.1.0` first.

### From source

```bash
git clone https://github.com/amanverma21/GateKeeper.git
cd GateKeeper
npm install
npm start
```

Needs Node.js 20 or newer.

### By hand

Download a file from the [Releases](https://github.com/amanverma21/GateKeeper/releases) page.

| System | File | First launch |
| --- | --- | --- |
| macOS, Apple chip (M1 to M4) | `GateKeeper-<version>-mac-arm64.dmg` | Drag to Applications. The app is not signed, so use **right-click → Open** the first time |
| macOS, Intel | `GateKeeper-<version>-mac-x64.dmg` | same |
| Windows | `GateKeeper-<version>-win-x64-setup.exe` (installer) or `-portable.exe` | SmartScreen: **More info → Run anyway** |

## Use it

1. Start an Android emulator, plug in an Android phone with USB debugging on, or boot an iOS Simulator.
2. Open GateKeeper, pick the device and press **Start capturing**.
3. Use your app. Calls appear in **Traffic**.
4. Press **Stop & restore** (or quit GateKeeper) to put the device's network settings back.
   If GateKeeper ever crashes, the next launch cleans up by itself.

The first time per device, GateKeeper installs its HTTPS certificate for you.

### Android

Needs `adb`. GateKeeper finds it in Android Studio or your `PATH`, or downloads Google's platform-tools (about 12 MB) with one click.

- Emulators use the emulator's built-in route to your computer. Phones connect through `adb reverse`, so they stay on USB or wireless debugging and need no Wi-Fi setup.
- The certificate is installed by driving Android Settings. Android requires a screen lock for this. An emulator with none gets the PIN `1234` (keep it: removing the lock also removes the certificate). A real phone is never changed: GateKeeper tells you to set a lock first.
- Captured calls are kept until you press Clear; there is no entry limit.
- Android only trusts user certificates in **debuggable** builds. Release builds and apps that pin certificates refuse the connection.
- The automatic certificate install reads English Settings labels. In another language GateKeeper shows the manual steps.

### iOS Simulator (macOS only)

Needs Xcode with its license accepted (`sudo xcodebuild -license accept`).

GateKeeper trusts its certificate inside the simulator (`xcrun simctl keychain`) and points the Mac's network proxy at itself, because the simulator follows the Mac's proxy. **Stop** restores your previous proxy settings. They are saved to disk first, so a crash is undone on the next launch.

While capturing, other apps on the Mac (browsers) also go through GateKeeper and may show certificate warnings. Stop capturing to go back to normal.

## Start or create an emulator

Press **Emulators** in the top bar to open the side panel. It lists your Android virtual devices and iOS simulators, each with a **Start** button (and **Stop** while running). A started device shows up in the device picker by itself.

No emulator yet? **New** creates one for you:

- **iOS:** pick a device model and GateKeeper creates the simulator with the newest iOS runtime that supports it.
- **Android:** pick a device model. If no system image is installed, GateKeeper asks before downloading one (about 1.5 GB, once) and accepts Google's SDK license on your click.

Needs Android Studio's SDK for Android (with the command-line tools for creating) and Xcode for iOS.

## Mocks

Open **Mocks**, or press **Mock response** on any captured call. A mock can:

- reply with your own status, headers, body and delay
- send matching calls to another server, for example your local backend
- set, change or remove request headers
- drop the connection

Match by URL text, exact URL or regex, and by method. The body editor has JSON highlighting, validation, folding, search and a Format button.

## Use it from an AI assistant (MCP)

GateKeeper runs a local MCP server, on by default at `127.0.0.1:8890`. It never listens on the network, refuses requests from web pages, and needs a bearer token. Settings → **AI assistant (MCP)** shows a copy-ready command with your token:

```bash
claude mcp add --transport http gatekeeper http://127.0.0.1:8890/mcp --header "Authorization: Bearer <token>"
```

GateKeeper must be open for the tools to work. If your client says "Dynamic Client Registration rejected", it was added without the token: remove it and add it again with the full command above (the `--header` part is required).

| Area | Tools |
| --- | --- |
| Capture | `get_status`, `list_devices`, `list_emulators`, `boot_emulator`, `create_emulator`, `start_capture`, `stop_capture`, `install_certificate`, `get_certificate` |
| Traffic | `list_traffic`, `get_request`, `wait_for_request`, `clear_traffic`, `get_curl`, `export_har` |
| Requests | `replay_request`, `send_request` |
| Mocks | `list_mocks`, `create_mock`, `create_mock_from_traffic`, `update_mock`, `toggle_mock`, `delete_mock` |
| Network | `set_network_conditions` |
| Device | `launch_app`, `stop_app`, `clear_app_data`, `list_packages`, `open_url`, `screenshot`, `read_screen`, `tap`, `type_text`, `press_key` |

On the iOS Simulator, `tap`, `type_text`, `press_key`, `read_screen` and `clear_app_data` are not available. Everything else works.

Try: "start capture on the emulator, open the app and show me the failing calls", or "mock `/v1/orders` to return a 500".

## Keyboard

`Cmd/Ctrl+K` command palette · `Cmd/Ctrl+Enter` start or stop · `Cmd/Ctrl+F` search · `Cmd/Ctrl+1-6` pages · `?` all shortcuts.

## Build the installers

```bash
npm install
npm run dist:mac      # macOS dmg + zip (arm64 and x64)
npm run dist:win      # Windows installer + portable (best run on Windows)
```

Files land in `release/`.

### Publish a release

Push a version tag and GitHub Actions builds the macOS and Windows installers and attaches them to a new release. The install scripts above read that release.

```bash
git tag v0.1.0
git push origin v0.1.0
```

## How it works

GateKeeper runs an HTTPS-intercepting proxy ([mockttp](https://github.com/httptoolkit/mockttp)) inside an Electron app. It creates its own certificate authority on first run and keeps it in the app's data folder. That key never leaves your computer, so every person gets their own.

Stack: Electron, TypeScript, React, Vite, CodeMirror 6.

## Project layout

```
electron/   main process
  capture/    session controller, traffic store, replay
  platform/   android (adb), ios (simctl, Mac proxy), emulators
  proxy/      mockttp proxy
  security/   certificate authority
  storage/    settings and mocks
  mcp/        MCP server and tools
renderer/   the React interface (components, hooks, lib)
shared/     types and constants used by both
scripts/    build, dev and install scripts
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to work on it.

## Updates

GateKeeper checks GitHub for a newer release when it starts and shows **Update to x** in the sidebar. Settings → **About and updates** downloads the installer to your Downloads folder, verifies its SHA-256, and leaves you to open it (the app is unsigned, so it cannot replace itself). Turn the check off in the same place; it only contacts github.com.

## Security

- The proxy and MCP server listen on `127.0.0.1` only. MCP needs a token and checks the `Host` and `Origin` headers.
- Your certificate authority key is created on your machine and never leaves it.
- HAR exports from MCP go to `~/Downloads/GateKeeper` and never overwrite files. SDK downloads ask for confirmation.
- Captured traffic can contain secrets; treat exports as sensitive. Report problems per [SECURITY.md](SECURITY.md).

## Limits

- The apps are not code-signed, hence the first-launch prompts above.
- Real iPhones are not supported, only the iOS Simulator.
- Linux is not supported: no builds are published and it is untested.

## License

[MIT](LICENSE)
