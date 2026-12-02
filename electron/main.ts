import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { Adb, findAdb } from './adb';
import { caCertPath, installCAOnDevice, loadOrCreateCA } from './ca';
import { ProxyService } from './proxy';
import { McpServer } from './mcp';
import { MacProxy, Simctl } from './ios';
import { bootEmulator, createEmulator, listEmulators, stopEmulator } from './emulators';
import { getMocks, getSettings, removeMock, setMocks, updateSettings, upsertMock } from './store';
import { randomUUID } from 'node:crypto';
import type { DeviceInfo, McpInfo, MockRule, NetworkConditions, ProxyStatus, ReplayRequest, Snapshot, StepProgress, TrafficEntry } from '../shared/types';

let win: BrowserWindow | null = null;
let adb = new Adb('');
let proxy: ProxyService | null = null;
const simctl = new Simctl();
const macProxy = new MacProxy();
let connectedPlatform: 'android' | 'ios' = 'android';

let connectedSerial: string | undefined;
let proxyAddress: string | undefined;
let httpsTrusted: boolean | null = null;
let tlsErrors = 0;
let conditions: NetworkConditions = { preset: 'online', latencyMs: 0, failRate: 0 };

const send = (channel: string, payload: unknown) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
};

const status = (): ProxyStatus => ({
  running: !!proxy?.running,
  port: proxy?.port ?? getSettings().port,
  connectedSerial,
  proxyAddress,
  httpsTrusted,
  tlsErrors,
  conditions,
});

const pushStatus = () => send('status', status());
const progress = (p: StepProgress) => send('progress', p);

// Coalesce traffic updates so a chatty app does not flood the UI.
const pending = new Map<string, TrafficEntry>();
let flushTimer: NodeJS.Timeout | null = null;
// Everything captured is also kept here so the MCP server (and a reloaded window) can read it.
const MAX_HISTORY = 3000;
const history = new Map<string, TrafficEntry>();
const listeners = new Set<(e: TrafficEntry) => void>();
const record = (e: TrafficEntry) => {
  history.set(e.id, e);
  if (history.size > MAX_HISTORY) history.delete(history.keys().next().value as string);
  for (const l of listeners) l(e);
};
const queueTraffic = (e: TrafficEntry) => {
  record(e);
  pending.set(e.id, e);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    for (const entry of pending.values()) send('traffic', entry);
    pending.clear();
  }, 80);
};

const toolsDir = () => path.join(app.getPath('userData'), 'android-tools');

const initAdb = () => {
  adb = new Adb(findAdb(getSettings().adbPath, toolsDir()));
};

let reversedPort: number | undefined;
const STALE = /^(10\.0\.2\.2|127\.0\.0\.1):(887[7-9]|888[0-6])$/;
const checkedForStale = new Set<string>();

// A crash or force-quit can leave a device pointing at a proxy that no longer exists (no internet).
const cleanStaleProxies = async (devices: DeviceInfo[]) => {
  for (const d of devices) {
    if (d.state !== 'device' || checkedForStale.has(d.serial) || d.serial === connectedSerial) continue;
    checkedForStale.add(d.serial);
    try {
      const p = await adb.getProxy(d.serial);
      if (STALE.test(p)) {
        await adb.clearProxy(d.serial);
        progress({ step: `Cleaned up a leftover proxy on ${d.model}`, detail: 'It was left behind by an earlier session.', state: 'info' });
      }
    } catch {
      // device busy or gone: try again next time it appears
      checkedForStale.delete(d.serial);
    }
  }
};

const listDevices = async (): Promise<DeviceInfo[]> => {
  let android: DeviceInfo[] = [];
  if (adb.bin) {
    try {
      android = (await adb.devices()).map((d) => ({ ...d, platform: 'android' as const }));
      void cleanStaleProxies(android);
    } catch {
      android = [];
    }
  }
  return [...android, ...(await simctl.devices())];
};

// A crash can leave the Mac pointing at a proxy that is gone, which breaks its internet. Put the old values back.
const restoreMacProxy = async () => {
  const backup = getSettings().iosProxyBackup;
  if (!backup) return;
  await macProxy.restore(backup);
  updateSettings({ iosProxyBackup: undefined });
};

let mcp: McpServer | null = null;
let mcpError: string | undefined;
const mcpInfo = (): McpInfo => {
  const s = getSettings();
  const port = mcp?.running ? mcp.port : s.mcpPort;
  return { enabled: s.mcpEnabled, running: !!mcp?.running, port, url: `http://127.0.0.1:${port}/mcp`, error: mcpError };
};

const saveMockRule = (rule: MockRule): MockRule[] => {
  const mocks = upsertMock(rule);
  proxy?.setMocks(mocks);
  send('mocks', [...mocks]);
  return mocks;
};
const deleteMockRule = (id: string): MockRule[] => {
  const mocks = removeMock(id);
  proxy?.setMocks(mocks);
  send('mocks', [...mocks]);
  return mocks;
};
const clearHistory = () => {
  history.clear();
  pending.clear();
};

const startMcp = async (): Promise<void> => {
  if (mcp?.running) return;
  mcpError = undefined;
  mcp = new McpServer({
    version: app.getVersion(),
    status,
    listDevices,
    adb: () => adb,
    connect,
    disconnect,
    installCA: (serial) => installCert(serial),
    ios: () => simctl,
    listEmulators: () => listEmulators(adb),
    bootEmulator: (p, id) => bootEmulator(adb, p, id),
    createEmulator: (req) => createEmulatorWithProgress(req),
    platformOf: async (serial) => (await listDevices()).find((d) => d.serial === serial)?.platform ?? 'android',
    traffic: () => [...history.values()],
    clearTraffic: () => {
      clearHistory();
      send('cleared', null);
    },
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    mocks: getMocks,
    saveMock: saveMockRule,
    deleteMock: deleteMockRule,
    setConditions: (c) => {
      conditions = c;
      proxy?.setConditions(c);
      pushStatus();
    },
    replay: (r) => doReplay(r),
    caPath: async () => {
      await loadOrCreateCA();
      return caCertPath();
    },
  });
  const base = getSettings().mcpPort;
  for (let i = 0; i < 10; i++) {
    try {
      await mcp.start(base + i);
      return;
    } catch (e) {
      if (!/EADDRINUSE/.test(String(e)) || i === 9) {
        mcpError = e instanceof Error ? e.message : String(e);
        mcp = null;
        return;
      }
    }
  }
};

const snapshot = async (): Promise<Snapshot> => ({
  mcp: mcpInfo(),
  iosIssue: simctl.issue || undefined,
  adbFound: !!adb.bin,
  adbPath: adb.bin,
  devices: await listDevices(),
  status: status(),
  settings: getSettings(),
  mocks: getMocks(),
});

const startProxy = async (): Promise<void> => {
  if (proxy?.running) return;
  const ca = await loadOrCreateCA();
  proxy = new ProxyService(ca, {
    onTraffic: queueTraffic,
    onHttpsDecrypted: () => {
      if (httpsTrusted !== true) {
        httpsTrusted = true;
        if (connectedSerial) {
          const s = getSettings();
          if (!s.caInstalledOn.includes(connectedSerial)) {
            updateSettings({ caInstalledOn: [...s.caInstalledOn, connectedSerial] });
          }
        }
        pushStatus();
      }
    },
    onTlsError: () => {
      tlsErrors += 1;
      if (httpsTrusted === null) httpsTrusted = false;
      pushStatus();
    },
  });
  proxy.setMocks(getMocks());
  proxy.setConditions(conditions);
  let port = getSettings().port;
  for (let i = 0; i < 10; i++) {
    try {
      await proxy.start(port + i);
      return;
    } catch (e) {
      if (!/EADDRINUSE/.test(String(e)) || i === 9) throw e;
    }
  }
};

// Make a device trust the GateKeeper certificate. Android is driven through Settings, the iOS Simulator through simctl.
const installCert = async (serial: string, device?: DeviceInfo): Promise<{ ok: boolean; error?: string }> => {
  await loadOrCreateCA();
  const dev = device ?? (await listDevices()).find((d) => d.serial === serial);
  let r: { ok: boolean; error?: string };
  if (dev?.platform === 'ios') {
    try {
      progress({ step: 'Trusting the certificate in the simulator', state: 'running' });
      await simctl.trustCA(serial, caCertPath());
      progress({ step: 'Trusting the certificate in the simulator', state: 'done' });
      r = { ok: true };
    } catch (e) {
      r = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  } else {
    r = await installCAOnDevice(adb, serial, progress, dev?.isEmulator !== false);
  }
  if (r.ok) updateSettings({ caInstalledOn: [...new Set([...getSettings().caInstalledOn, serial])] });
  return r;
};

const connect = async (serial: string): Promise<{ ok: boolean; error?: string }> => {
  try {
    if (connectedSerial && connectedSerial !== serial) await disconnect();
    const device = (await listDevices()).find((d) => d.serial === serial);
    const ios = device?.platform === 'ios';
    if (!ios && !adb.bin) throw new Error('adb not found. Set its path in Setup.');
    httpsTrusted = null;
    tlsErrors = 0;

    progress({ step: 'Starting the capture proxy', state: 'running' });
    await startProxy();
    progress({ step: 'Starting the capture proxy', state: 'done' });

    if (ios) {
      if (!getSettings().caInstalledOn.includes(serial)) {
        const r = await installCert(serial, device);
        if (!r.ok) throw new Error(r.error ?? 'Could not trust the certificate in the simulator');
      }
      progress({ step: 'Pointing this Mac at GateKeeper', detail: 'The iOS Simulator follows the Mac network proxy. It is restored when you stop.', state: 'running' });
      // Save the old values to disk before changing anything, so a crash can still be undone.
      if (!getSettings().iosProxyBackup) updateSettings({ iosProxyBackup: await macProxy.snapshot() });
      try {
        await macProxy.point(getSettings().iosProxyBackup!, proxy!.port);
      } catch (e) {
        await restoreMacProxy().catch(() => undefined);
        throw e;
      }
      proxyAddress = `127.0.0.1:${proxy!.port}`;
      connectedPlatform = 'ios';
      connectedSerial = serial;
      progress({ step: 'Connected. Use the app in the simulator and watch the traffic.', state: 'done' });
      pushStatus();
      return { ok: true };
    }

    const isEmulator = device?.isEmulator !== false;
    if (isEmulator) {
      proxyAddress = `10.0.2.2:${proxy!.port}`;
    } else {
      // Real phones reach this computer through the USB/Wi-Fi debug link, no LAN setup or firewall prompt needed.
      await adb.reverse(serial, proxy!.port);
      reversedPort = proxy!.port;
      proxyAddress = `127.0.0.1:${proxy!.port}`;
    }

    if (!getSettings().caInstalledOn.includes(serial)) {
      await installCert(serial, device);
    }

    progress({ step: 'Pointing the device at GateKeeper', state: 'running' });
    await adb.setProxy(serial, proxyAddress);
    connectedPlatform = 'android';
    connectedSerial = serial;
    progress({ step: 'Connected. Use the app and watch the traffic.', state: 'done' });
    pushStatus();
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    progress({ step: 'Could not connect', detail: error, state: 'error' });
    pushStatus();
    return { ok: false, error };
  }
};

const disconnect = async (): Promise<{ ok: boolean; error?: string }> => {
  let error: string | undefined;
  const serial = connectedSerial;
  connectedSerial = undefined;
  proxyAddress = undefined;
  if (serial && connectedPlatform === 'ios') {
    try {
      await restoreMacProxy();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  } else if (serial) {
    try {
      await adb.clearProxy(serial);
      if (reversedPort) await adb.removeReverse(serial, reversedPort);
      reversedPort = undefined;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  await proxy?.stop();
  proxy = null;
  httpsTrusted = null;
  tlsErrors = 0;
  progress({ step: error ? 'Disconnected, but restoring the proxy failed' : 'Disconnected. Device is back to normal.', detail: error, state: error ? 'error' : 'done' });
  pushStatus();
  return { ok: !error, error };
};

const createEmulatorWithProgress = (req: Parameters<typeof createEmulator>[1]) =>
  createEmulator(adb, req, (step, detail, state = 'running') => progress({ step, detail, state }));

const registerIpc = () => {
  ipcMain.handle('snapshot', snapshot);
  ipcMain.handle('devices', listDevices);
  ipcMain.handle('connect', (_e, serial: string) => connect(serial));
  ipcMain.handle('disconnect', disconnect);
  ipcMain.handle('installCA', (_e, serial: string) => installCert(serial));
  ipcMain.handle('listEmulators', () => listEmulators(adb));
  ipcMain.handle('bootEmulator', (_e, p: 'android' | 'ios', id: string) => bootEmulator(adb, p, id));
  ipcMain.handle('stopEmulator', (_e, p: 'android' | 'ios', id: string) => stopEmulator(adb, p, id));
  ipcMain.handle('createEmulator', (_e, req) => createEmulatorWithProgress(req));
  ipcMain.handle('setAdbPath', async (_e, p: string) => {
    updateSettings({ adbPath: p });
    initAdb();
    return snapshot();
  });
  ipcMain.handle('clearTraffic', clearHistory);
  ipcMain.handle('saveMock', (_e, rule: MockRule) => saveMockRule(rule));
  ipcMain.handle('deleteMock', (_e, id: string) => deleteMockRule(id));
  ipcMain.handle('setMcpEnabled', async (_e, enabled: boolean) => {
    updateSettings({ mcpEnabled: enabled });
    if (enabled) await startMcp();
    else {
      await mcp?.stop();
      mcp = null;
      mcpError = undefined;
    }
    return mcpInfo();
  });
  ipcMain.handle('exportMocks', async () => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: 'gatekeeper-mocks.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    fs.writeFileSync(r.filePath, JSON.stringify(getMocks(), null, 2));
    return { ok: true, path: r.filePath };
  });
  ipcMain.handle('importMocks', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    try {
      const parsed = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')) as MockRule[];
      if (!Array.isArray(parsed)) throw new Error('File is not a list of mocks');
      const merged = [...parsed.filter((m) => m && m.id && m.pattern !== undefined), ...getMocks().filter((m) => !parsed.some((p) => p.id === m.id))];
      setMocks(merged);
      proxy?.setMocks(merged);
      return { ok: true, mocks: merged };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
  ipcMain.handle('exportCA', async () => {
    await loadOrCreateCA();
    const r = await dialog.showSaveDialog(win!, { defaultPath: 'GateKeeper-CA.crt' });
    if (r.canceled || !r.filePath) return { ok: false };
    fs.copyFileSync(caCertPath(), r.filePath);
    return { ok: true, path: r.filePath };
  });
  ipcMain.handle('copy', (_e, text: string) => clipboard.writeText(text));
  ipcMain.handle('openText', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'HAR / JSON', extensions: ['har', 'json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    return { ok: true, content: fs.readFileSync(r.filePaths[0], 'utf8'), path: r.filePaths[0] };
  });
  ipcMain.handle('downloadAdb', async () => {
    const os = process.platform;
    const slug = os === 'darwin' ? 'darwin' : os === 'win32' ? 'windows' : 'linux';
    const url = `https://dl.google.com/android/repository/platform-tools-latest-${slug}.zip`;
    const step = 'Downloading Android platform-tools from Google';
    try {
      progress({ step, detail: 'About 12 MB, one time.', state: 'running' });
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.mkdirSync(toolsDir(), { recursive: true });
      const zip = path.join(toolsDir(), 'platform-tools.zip');
      fs.writeFileSync(zip, buf);
      progress({ step, state: 'done' });
      progress({ step: 'Unpacking', state: 'running' });
      await new Promise<void>((resolve, reject) => {
        const cmd = os === 'win32' ? 'tar' : 'unzip';
        const args = os === 'win32' ? ['-xf', zip, '-C', toolsDir()] : ['-q', '-o', zip, '-d', toolsDir()];
        execFile(cmd, args, (err) => (err ? reject(err) : resolve()));
      });
      fs.rmSync(zip, { force: true });
      initAdb();
      if (!adb.bin) throw new Error('Unpacked, but adb was not found');
      progress({ step: 'Unpacking', state: 'done' });
      progress({ step: 'Android tools are ready', state: 'done' });
      return { ok: true };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      progress({ step: 'Could not download Android tools', detail: `${error}. You can also install Android Studio, or set the adb path in Settings.`, state: 'error' });
      return { ok: false, error };
    }
  });
  ipcMain.handle('setConditions', (_e, c: NetworkConditions) => {
    conditions = c;
    proxy?.setConditions(c);
    pushStatus();
  });
  ipcMain.handle('saveText', async (_e, defaultName: string, content: string) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: defaultName });
    if (r.canceled || !r.filePath) return { ok: false };
    fs.writeFileSync(r.filePath, content);
    return { ok: true, path: r.filePath };
  });
  ipcMain.handle('replay', (_e, req: ReplayRequest) => doReplay(req));
};

const doReplay = async (req: ReplayRequest): Promise<{ ok: boolean; error?: string; id?: string }> => {
    const id = `replay-${randomUUID()}`;
    const started = Date.now();
    let u: URL;
    try {
      u = new URL(req.url);
    } catch {
      return { ok: false, error: 'Invalid URL' };
    }
    const entry: TrafficEntry = {
      id, method: req.method, url: req.url, scheme: u.protocol.replace(':', ''), host: u.host, path: u.pathname + u.search,
      startedAt: started, reqHeaders: req.headers, reqBody: req.body, replayOf: req.replayOf,
    };
    queueTraffic(entry);
    try {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (!/^(host|content-length|connection|accept-encoding)$/i.test(k)) headers[k] = v;
      const hasBody = !['GET', 'HEAD'].includes(req.method.toUpperCase()) && !!req.body;
      const res = await fetch(req.url, { method: req.method, headers, body: hasBody ? req.body : undefined, signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      const resHeaders: Record<string, string> = {};
      res.headers.forEach((v, k) => (resHeaders[k] = v));
      queueTraffic({ ...entry, status: res.status, resHeaders, resBody: text.slice(0, 512 * 1024), resSize: Buffer.byteLength(text), durationMs: Date.now() - started });
      return { ok: true, id };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      queueTraffic({ ...entry, error, durationMs: Date.now() - started });
      return { ok: false, error, id };
    }
};

const createWindow = () => {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    title: 'GateKeeper',
    backgroundColor: '#0f1115',
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 14 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  const dev = process.env.GATEKEEPER_DEV_URL;
  if (dev) void win.loadURL(dev);
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'));
};

let quitting = false;
app.on('before-quit', (e) => {
  if (quitting || !connectedSerial) return;
  // Never leave the emulator pointing at a dead proxy.
  e.preventDefault();
  quitting = true;
  void disconnect().finally(() => app.quit());
});

app.setName('GateKeeper');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

// Ctrl+C in the terminal or a system shutdown: restore the device before exiting.
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void disconnect().finally(() => process.exit(0));
  });
}

// The app used to be called Tapline. Carry over settings, rules and the certificate so devices keep trusting it.
const migrateFromOldName = () => {
  try {
    const next = app.getPath('userData');
    const old = path.join(app.getPath('appData'), 'Tapline');
    if (!fs.existsSync(old) || fs.existsSync(path.join(next, 'gatekeeper.json'))) return;
    fs.cpSync(old, next, { recursive: true });
    const rename = (dir: string, from: string, to: string) => {
      const a = path.join(dir, from);
      if (fs.existsSync(a) && !fs.existsSync(path.join(dir, to))) fs.renameSync(a, path.join(dir, to));
    };
    rename(next, 'tapline.json', 'gatekeeper.json');
    rename(path.join(next, 'ca'), 'tapline-ca.crt', 'gatekeeper-ca.crt');
    rename(path.join(next, 'ca'), 'tapline-ca-key.pem', 'gatekeeper-ca-key.pem');
  } catch (e) {
    console.error('migration from the old app name failed', e);
  }
};

app.whenReady().then(() => {
  migrateFromOldName();
  initAdb();
  void restoreMacProxy().catch(() => undefined);
  registerIpc();
  if (getSettings().mcpEnabled) void startMcp().then(() => send('mcp', mcpInfo()));
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => app.quit());
