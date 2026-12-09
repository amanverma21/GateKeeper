# Changelog

## 0.2.0
- Console page: live Android logcat and iOS Simulator logs with level filter, "JS only" (React Native), search, follow, copy and save.
- Analytics page: events your SDKs send (Mixpanel, CleverTap, AppsFlyer, PostHog, Amplitude, Segment, Firebase, GA4, Facebook), grouped by provider with a detail view and JSON export. Parsing is best-effort; Firebase binary batches are decoded without a schema.
- Decrypt HTTPS: choose "Selected" hosts to decrypt only those; everything else is tunnelled untouched, so browsers and apps that pin certificates keep working. Includes an SDK hosts preset.
- Traffic: filter by several hosts at once; no row limit.
- Shortcuts are now Cmd/Ctrl+1-6 (Traffic, Console, Analytics, Mocks, Network, Settings).
- Narrow and collapsed sidebar no longer break the layout.

## 0.1.9
- Clearer MCP error when a client connects without the access token (it no longer looks like an OAuth problem), and a README hint.

## 0.1.8
- The version shows in the sidebar and in Settings → About and updates.
- Update check: GateKeeper looks for a newer release on GitHub at start (can be turned off), shows an "Update to x" button, and downloads the installer for your computer to Downloads after checking its SHA-256. You then open it yourself.

## 0.1.7
- Certificate card has a "Check on device" button that looks in Android Settings and updates the status. Starting a capture checks first and skips the install when the certificate is already there.

## 0.1.6
- The sidebar can be resized by dragging its edge (double-click resets). The device name shows in full on hover.
- The Certificate card and start screen now update as soon as the certificate is installed or HTTPS traffic is decrypted, instead of staying on "has not been set up yet".

## 0.1.5
- No limit on the number of captured calls (each body is still capped in size). Press Clear to free memory.
- Certificate install checks for a screen lock first. A phone without one gets a clear message (Android requires a lock to install certificates); an emulator gets a PIN set for it.

## 0.1.4
- macOS: the logo and name sit on their own row below the window buttons instead of crowding them.

## 0.1.3
- Certificate install now says clearly when Android Settings cannot be read (another UI-automation or accessibility tool holds the device) instead of the misleading "could not find Encryption & credentials".

## 0.1.2
- Code reorganised into `electron/{capture,platform,proxy,security,storage,mcp}`.
- Security: proxy and MCP bound to loopback, MCP bearer token, sandboxed window, navigation guard, HAR export confined to `~/Downloads/GateKeeper`, confirmation before SDK downloads.
- Install scripts verify SHA-256 checksums; releases publish `SHA256SUMS.txt`.
- CI on pull requests.

## 0.1.1
- Emulators panel: list, start, stop and create Android AVDs and iOS simulators.

## 0.1.0
- First release: capture, mocks, network simulation, HAR, MCP server, iOS Simulator support.
