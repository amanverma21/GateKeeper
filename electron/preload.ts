import { contextBridge, ipcRenderer } from 'electron';
import type { GateKeeperApi } from '../shared/types';

const on = <T,>(channel: string, cb: (v: T) => void) => {
  const handler = (_: unknown, v: T) => cb(v);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

const api: GateKeeperApi = {
  platform: process.platform,
  appVersion: () => ipcRenderer.invoke('appVersion'),
  checkUpdate: () => ipcRenderer.invoke('checkUpdate'),
  downloadUpdate: () => ipcRenderer.invoke('downloadUpdate'),
  openLink: (u) => ipcRenderer.invoke('openLink', u),
  openUpdate: () => ipcRenderer.invoke('openUpdate'),
  revealUpdate: () => ipcRenderer.invoke('revealUpdate'),
  setCheckUpdates: (e) => ipcRenderer.invoke('setCheckUpdates', e),
  onUpdateDownload: (cb) => on('updateDownload', cb),
  snapshot: () => ipcRenderer.invoke('snapshot'),
  refreshDevices: () => ipcRenderer.invoke('devices'),
  connect: (serial) => ipcRenderer.invoke('connect', serial),
  disconnect: () => ipcRenderer.invoke('disconnect'),
  consoleStart: (s) => ipcRenderer.invoke('consoleStart', s),
  consoleStop: () => ipcRenderer.invoke('consoleStop'),
  consoleClear: () => ipcRenderer.invoke('consoleClear'),
  onConsole: (cb) => on('console', cb),
  onConsoleState: (cb) => on('consoleState', cb),
  setScope: (m, h) => ipcRenderer.invoke('setScope', m, h),
  checkCA: (serial) => ipcRenderer.invoke('checkCA', serial),
  installCA: (serial) => ipcRenderer.invoke('installCA', serial),
  setAdbPath: (p) => ipcRenderer.invoke('setAdbPath', p),
  clearTraffic: () => ipcRenderer.invoke('clearTraffic'),
  saveMock: (r) => ipcRenderer.invoke('saveMock', r),
  deleteMock: (id) => ipcRenderer.invoke('deleteMock', id),
  exportMocks: () => ipcRenderer.invoke('exportMocks'),
  importMocks: () => ipcRenderer.invoke('importMocks'),
  exportCA: () => ipcRenderer.invoke('exportCA'),
  copy: (t) => ipcRenderer.invoke('copy', t),
  downloadAdb: () => ipcRenderer.invoke('downloadAdb'),
  openText: () => ipcRenderer.invoke('openText'),
  setConditions: (c) => ipcRenderer.invoke('setConditions', c),
  replay: (r) => ipcRenderer.invoke('replay', r),
  saveText: (n, c) => ipcRenderer.invoke('saveText', n, c),
  setMcpEnabled: (e) => ipcRenderer.invoke('setMcpEnabled', e),
  listEmulators: () => ipcRenderer.invoke('listEmulators'),
  bootEmulator: (p, id) => ipcRenderer.invoke('bootEmulator', p, id),
  stopEmulator: (p, id) => ipcRenderer.invoke('stopEmulator', p, id),
  createEmulator: (r) => ipcRenderer.invoke('createEmulator', r),
  onMocks: (cb) => on('mocks', cb),
  onCleared: (cb) => on('cleared', cb),
  onMcp: (cb) => on('mcp', cb),
  onTraffic: (cb) => on('traffic', cb),
  onStatus: (cb) => on('status', cb),
  onProgress: (cb) => on('progress', cb),
};

contextBridge.exposeInMainWorld('gatekeeper', api);
