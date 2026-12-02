import { app, dialog } from 'electron';
import path from 'node:path';
import { caCertPath, loadOrCreateCA } from '../security/ca';
import { getMocks, getSettings } from '../storage/store';
import { bootEmulator, createEmulator, listEmulators } from '../platform/emulators';
import { allTraffic, clearTraffic, onTraffic } from '../capture/traffic';
import { replay } from '../capture/replay';
import { connect, deleteMockRule, disconnect, getAdb, installCert, listDevices, progress, saveMockRule, setConditions, simctl, status } from '../capture/controller';
import { mainWindow, send } from '../window';
import { McpServer } from './server';
import type { McpInfo } from '../../shared/types';

let server: McpServer | null = null;
let lastError: string | undefined;

export const mcpInfo = (): McpInfo => {
  const s = getSettings();
  const port = server?.running ? server.port : s.mcpPort;
  return { enabled: s.mcpEnabled, running: !!server?.running, port, url: `http://127.0.0.1:${port}/mcp`, token: s.mcpToken ?? '', error: lastError };
};

const createEmulatorWithProgress = (req: Parameters<typeof createEmulator>[1]) =>
  createEmulator(getAdb(), req, (step, detail, state = 'running') => progress({ step, detail, state }));

const confirm = async (message: string, detail: string): Promise<boolean> => {
  const win = mainWindow();
  const options = { type: 'question' as const, buttons: ['Allow', 'Cancel'], defaultId: 1, cancelId: 1, message, detail };
  const r = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  return r.response === 0;
};

export const startMcp = async (): Promise<void> => {
  if (server?.running) return;
  lastError = undefined;
  const candidate = new McpServer(
    {
      version: app.getVersion(),
      confirm,
      exportDir: () => path.join(app.getPath('downloads'), 'GateKeeper'),
      status,
      listDevices,
      adb: getAdb,
      ios: () => simctl,
      connect,
      disconnect,
      installCA: (serial) => installCert(serial),
      listEmulators: () => listEmulators(getAdb()),
      bootEmulator: (p, id) => bootEmulator(getAdb(), p, id),
      createEmulator: createEmulatorWithProgress,
      platformOf: async (serial) => (await listDevices()).find((d) => d.serial === serial)?.platform ?? 'android',
      traffic: allTraffic,
      clearTraffic: () => {
        clearTraffic();
        send('cleared', null);
      },
      subscribe: onTraffic,
      mocks: getMocks,
      saveMock: saveMockRule,
      deleteMock: deleteMockRule,
      setConditions,
      replay,
      caPath: async () => {
        await loadOrCreateCA();
        return caCertPath();
      },
    },
    getSettings().mcpToken ?? '',
  );
  const base = getSettings().mcpPort;
  for (let i = 0; i < 10; i++) {
    try {
      await candidate.start(base + i);
      server = candidate;
      return;
    } catch (e) {
      if (!/EADDRINUSE/.test(String(e)) || i === 9) {
        lastError = e instanceof Error ? e.message : String(e);
        return;
      }
    }
  }
};

export const stopMcp = async (): Promise<void> => {
  await server?.stop();
  server = null;
  lastError = undefined;
};
