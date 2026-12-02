# Contributing

Thanks for helping. Bug reports, ideas and pull requests are welcome.

## Set up

```bash
git clone https://github.com/amanverma21/GateKeeper.git
cd GateKeeper
npm install
npm run dev      # hot reload
npm start        # run the built app
npm run typecheck
npm run build
```

Needs Node.js 20 or newer. Android work needs `adb`; iOS work needs macOS with Xcode.

## Layout

```
electron/
  main.ts, window.ts, ipc.ts, preload.ts   app lifecycle, window, IPC bridge
  capture/                                 session controller, traffic store, replay
  platform/android/                        adb, platform-tools download, CA install
  platform/ios/                            simctl, Mac proxy
  platform/emulators.ts                    list, start, stop, create emulators
  proxy/                                   mockttp proxy service
  security/                                certificate authority
  storage/                                 settings and mocks on disk
  mcp/                                     MCP server, tools, host
renderer/                                  React UI (components, hooks, lib)
shared/                                    types and constants used by both sides
scripts/                                   build, dev and install scripts
```

## Pull requests

- Keep changes small and focused. Describe what and why.
- `npm run typecheck` and `npm run build` must pass (CI runs both on macOS and Windows).
- Anything that changes the device or the Mac's network settings must undo itself on stop and after a crash.
- Anything the MCP server can do must stay behind the token, and risky actions need confirmation.
