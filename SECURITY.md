# Security

## Reporting a problem

Please report security issues privately through GitHub: **Security → Report a vulnerability** on this repository. Do not open a public issue. You will get a reply within a few days.

## What GateKeeper does that matters for security

- It runs an HTTPS-intercepting proxy and creates its own certificate authority on first run. The CA key stays in the app's data folder (mode 0600) and is never uploaded. Every install has its own CA.
- The proxy and the MCP server listen on `127.0.0.1` only.
- The MCP server needs a bearer token (shown in Settings), checks the `Host` and `Origin` headers, and asks for confirmation in a native dialog before risky actions such as downloading an Android system image.
- HAR exports from MCP go to `~/Downloads/GateKeeper` and never overwrite existing files.
- On the iOS Simulator it changes the Mac's network proxy and restores it on stop, on quit, and on the next launch after a crash.
- Captured traffic can contain secrets (tokens, passwords). It is kept in memory only, and exported files are plain text. Treat HAR files as sensitive.

## Known limits

- Builds are not code-signed.
- The CA private key is stored as a file, not in the OS keychain.
