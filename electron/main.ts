import { app, BrowserWindow } from 'electron';
import { initAdb, disconnect, isConnected, restoreMacProxy } from './capture/controller';
import { registerIpc } from './ipc';
import { stopConsole } from './console/logs';
import { mcpInfo, startMcp } from './mcp/host';
import { getSettings } from './storage/store';
import { createWindow, focusWindow, send } from './window';

app.setName('GateKeeper');

// Only one copy may run: a second one would reset the Mac proxy and ports of the first while it is capturing.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
app.on('second-instance', focusWindow);

// Never leave a device or this Mac pointing at a dead proxy. Quit, Ctrl+C in the terminal and a system shutdown all restore first.
let quitting = false;
app.on('will-quit', stopConsole);
app.on('before-quit', (e) => {
  if (quitting || !isConnected()) return;
  e.preventDefault();
  quitting = true;
  void disconnect().finally(() => app.quit());
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void disconnect().finally(() => process.exit(0));
  });
}

app.whenReady().then(() => {
  initAdb();
  // A crash can leave the Mac proxy pointing at GateKeeper. This is safe now: the lock above means no other copy is capturing.
  void restoreMacProxy().catch((e) => console.error('could not restore the Mac proxy', e));
  registerIpc();
  if (getSettings().mcpEnabled) void startMcp().then(() => send('mcp', mcpInfo()));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());
