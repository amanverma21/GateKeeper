import { BrowserWindow, app, shell } from 'electron';
import path from 'node:path';

let win: BrowserWindow | null = null;

export const mainWindow = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null);

/** Send an event to the interface, if it is open. */
export const send = (channel: string, payload: unknown): void => {
  mainWindow()?.webContents.send(channel, payload);
};

export const focusWindow = (): void => {
  const w = mainWindow();
  if (!w) return;
  if (w.isMinimized()) w.restore();
  w.focus();
};

const isWebUrl = (url: string): boolean => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

export const createWindow = (): void => {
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
      sandbox: true,
      webSecurity: true,
    },
  });

  // Captured traffic can contain links. Only ever hand plain web links to the browser, and never navigate this window away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  const devUrl = app.isPackaged ? undefined : process.env.GATEKEEPER_DEV_URL;
  const guard = (e: Electron.Event, url: string) => {
    if (!url.startsWith('file://') && !(devUrl && url.startsWith(devUrl))) e.preventDefault();
  };
  win.webContents.on('will-navigate', guard);
  win.webContents.on('will-redirect', guard);
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  // The dev server URL is only honoured when running from source.
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'));
};
