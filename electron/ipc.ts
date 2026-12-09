import { app, clipboard, dialog, ipcMain, shell } from 'electron';
import { REPO } from '../shared/constants';
import { checkForUpdate, downloadUpdate, openUpdate, revealUpdate } from './update/updater';
import fs from 'node:fs';
import { bootEmulator, createEmulator, listEmulators, stopEmulator } from './platform/emulators';
import { downloadPlatformTools } from './platform/android/adb-download';
import { caCertPath, loadOrCreateCA } from './security/ca';
import { getMocks, updateSettings } from './storage/store';
import { clearTraffic } from './capture/traffic';
import { replay } from './capture/replay';
import { connect, deleteMockRule, disconnect, getAdb, initAdb, checkCert, installCert, setScope, listDevices, progress, replaceMocks, saveMockRule, setConditions, snapshot, toolsDir } from './capture/controller';
import { clearConsole, startConsole, stopConsole } from './console/logs';
import { mcpInfo, startMcp, stopMcp } from './mcp/host';
import { mainWindow } from './window';
import type { MockRule, NetworkConditions, ReplayRequest } from '../shared/types';

// One place that lists everything the window may ask the main process to do.
export const registerIpc = (): void => {
  const win = () => mainWindow() ?? undefined;
  const save = (options: Electron.SaveDialogOptions) => (win() ? dialog.showSaveDialog(win()!, options) : dialog.showSaveDialog(options));
  const open = (options: Electron.OpenDialogOptions) => (win() ? dialog.showOpenDialog(win()!, options) : dialog.showOpenDialog(options));

  // version and updates
  ipcMain.handle('appVersion', () => app.getVersion());
  ipcMain.handle('openLink', async (_e, url: string) => {
    // Only this project's own pages may be opened from the interface.
    if (typeof url !== 'string' || !url.startsWith(`https://github.com/${REPO}/`)) return false;
    await shell.openExternal(url);
    return true;
  });
  ipcMain.handle('checkUpdate', checkForUpdate);
  ipcMain.handle('downloadUpdate', downloadUpdate);
  ipcMain.handle('openUpdate', openUpdate);
  ipcMain.handle('revealUpdate', revealUpdate);
  ipcMain.handle('setCheckUpdates', (_e, enabled: boolean) => updateSettings({ checkUpdates: enabled === true }));

  // devices and capture
  ipcMain.handle('snapshot', () => snapshot(mcpInfo()));
  ipcMain.handle('devices', listDevices);
  ipcMain.handle('connect', (_e, serial: string) => connect(serial));
  ipcMain.handle('disconnect', disconnect);
  ipcMain.handle('checkCA', (_e, serial: string) => checkCert(String(serial)));
  ipcMain.handle('installCA', (_e, serial: string) => installCert(serial));
  ipcMain.handle('consoleStart', async (_e, serial: string) => {
    const dev = (await listDevices()).find((d) => d.serial === String(serial));
    if (!dev) return { ok: false, error: 'That device is not available.', lines: [] };
    return startConsole(getAdb(), dev.serial, dev.platform === 'ios' ? 'ios' : 'android');
  });
  ipcMain.handle('consoleStop', stopConsole);
  ipcMain.handle('consoleClear', clearConsole);
  ipcMain.handle('setScope', (_e, mode: 'all' | 'selected', hosts: string[]) => setScope(mode, Array.isArray(hosts) ? hosts : []));
  ipcMain.handle('setConditions', (_e, c: NetworkConditions) => setConditions(c));
  ipcMain.handle('clearTraffic', clearTraffic);
  ipcMain.handle('replay', (_e, req: ReplayRequest) => replay(req));

  // emulators
  ipcMain.handle('listEmulators', () => listEmulators(getAdb()));
  ipcMain.handle('bootEmulator', (_e, p: 'android' | 'ios', id: string) => bootEmulator(getAdb(), p, id));
  ipcMain.handle('stopEmulator', (_e, p: 'android' | 'ios', id: string) => stopEmulator(getAdb(), p, id));
  ipcMain.handle('createEmulator', (_e, req) => createEmulator(getAdb(), req, (step, detail, state = 'running') => progress({ step, detail, state })));

  // android tools
  ipcMain.handle('setAdbPath', async (_e, p: string) => {
    updateSettings({ adbPath: p });
    initAdb();
    return snapshot(mcpInfo());
  });
  ipcMain.handle('downloadAdb', async () => {
    const r = await downloadPlatformTools(toolsDir(), progress);
    if (r.ok) {
      initAdb();
      if (!getAdb().bin) return { ok: false, error: 'Unpacked, but adb was not found' };
      progress({ step: 'Android tools are ready', state: 'done' });
    }
    return r;
  });

  // mocks
  ipcMain.handle('saveMock', (_e, rule: MockRule) => saveMockRule(rule));
  ipcMain.handle('deleteMock', (_e, id: string) => deleteMockRule(id));
  ipcMain.handle('exportMocks', async () => {
    const r = await save({ defaultPath: 'gatekeeper-mocks.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    fs.writeFileSync(r.filePath, JSON.stringify(getMocks(), null, 2));
    return { ok: true, path: r.filePath };
  });
  ipcMain.handle('importMocks', async () => {
    const r = await open({ properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    try {
      const parsed = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')) as MockRule[];
      if (!Array.isArray(parsed)) throw new Error('File is not a list of mocks');
      const incoming = parsed.filter((m) => m && m.id && m.pattern !== undefined);
      return { ok: true, mocks: replaceMocks([...incoming, ...getMocks().filter((m) => !incoming.some((p) => p.id === m.id))]) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  // files and clipboard
  ipcMain.handle('exportCA', async () => {
    await loadOrCreateCA();
    const r = await save({ defaultPath: 'GateKeeper-CA.crt' });
    if (r.canceled || !r.filePath) return { ok: false };
    fs.copyFileSync(caCertPath(), r.filePath);
    return { ok: true, path: r.filePath };
  });
  ipcMain.handle('saveText', async (_e, defaultName: string, content: string) => {
    const r = await save({ defaultPath: defaultName });
    if (r.canceled || !r.filePath) return { ok: false };
    fs.writeFileSync(r.filePath, content);
    return { ok: true, path: r.filePath };
  });
  ipcMain.handle('openText', async () => {
    const r = await open({ properties: ['openFile'], filters: [{ name: 'HAR / JSON', extensions: ['har', 'json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    return { ok: true, content: fs.readFileSync(r.filePaths[0], 'utf8'), path: r.filePaths[0] };
  });
  ipcMain.handle('copy', (_e, text: string) => clipboard.writeText(text));

  // MCP
  ipcMain.handle('setMcpEnabled', async (_e, enabled: boolean) => {
    updateSettings({ mcpEnabled: enabled });
    if (enabled) await startMcp();
    else await stopMcp();
    return mcpInfo();
  });
};
