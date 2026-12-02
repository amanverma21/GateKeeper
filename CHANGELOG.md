# Changelog

## 0.1.2
- Code reorganised into `electron/{capture,platform,proxy,security,storage,mcp}`.
- Security: proxy and MCP bound to loopback, MCP bearer token, sandboxed window, navigation guard, HAR export confined to `~/Downloads/GateKeeper`, confirmation before SDK downloads.
- Install scripts verify SHA-256 checksums; releases publish `SHA256SUMS.txt`.
- CI on pull requests.

## 0.1.1
- Emulators panel: list, start, stop and create Android AVDs and iOS simulators.

## 0.1.0
- First release: capture, mocks, network simulation, HAR, MCP server, iOS Simulator support.
